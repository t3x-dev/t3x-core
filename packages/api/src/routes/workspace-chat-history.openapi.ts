import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { conversations, drafts, workspaceChatThreads } from '@t3x-dev/storage';
import { and, desc, eq } from 'drizzle-orm';
import type { Context } from 'hono';
import { isAuthenticationDisabled } from '../lib/auth-config';
import { getDB } from '../lib/db';
import { errorResponse, zodErrorHook } from '../lib/errors';
import { assertProjectAccess } from '../lib/project-access';
import { workspaceOwnerFromContext } from '../middleware/workspace-access';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';

export const workspaceChatHistoryRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });
const params = z.object({ projectId: z.string().min(1), workspaceId: z.string().min(1) });
const failure = { content: { 'application/json': { schema: ErrorResponseSchema } } };
const read = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/workspaces/{workspaceId}/source-chat/archive',
  tags: ['Workspaces'],
  summary: 'Read conversation membership and archive state for the current Workspace owner',
  request: { params },
  responses: {
    200: {
      description: 'Workspace chats',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(
            z.object({
              conversation_ids: z.array(z.string()),
              archived_ids: z.array(z.string()),
            })
          ),
        },
      },
    },
    403: { description: 'Forbidden', ...failure },
    404: { description: 'Not found', ...failure },
  },
});
const update = createRoute({
  method: 'put',
  path: '/v1/projects/{projectId}/workspaces/{workspaceId}/source-chat/archive',
  tags: ['Workspaces'],
  summary: 'Archive or restore a Workspace chat',
  request: {
    params,
    body: {
      required: true,
      content: {
        'application/json': {
          schema: z
            .object({
              conversation_id: z.string().min(1),
              archived: z.boolean(),
            })
            .strict(),
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Saved archive state',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(
            z.object({
              conversation_id: z.string(),
              archived: z.boolean(),
            })
          ),
        },
      },
    },
    403: { description: 'Forbidden', ...failure },
    404: { description: 'Not found', ...failure },
  },
});

async function workspaceScope(c: Context, projectId: string, workspaceId: string) {
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId);
  if (access instanceof Response) return access;
  const owner = workspaceOwnerFromContext(c);
  if (!owner && !isAuthenticationDisabled())
    return errorResponse(c, 'FORBIDDEN', 'Access denied') as Response;
  c.header('Cache-Control', 'private, no-store');
  return {
    db,
    where: and(
      eq(drafts.projectId, projectId),
      eq(drafts.workspaceId, workspaceId),
      owner ? eq(drafts.ownerPrincipalKind, owner.kind) : undefined,
      owner ? eq(drafts.ownerPrincipalId, owner.id) : undefined
    ),
  };
}

workspaceChatHistoryRoutes.openapi(read, async (c) => {
  const { projectId, workspaceId } = c.req.valid('param');
  const scope = await workspaceScope(c, projectId, workspaceId);
  if (scope instanceof Response) return scope;
  const rows = await scope.db
    .select({ id: workspaceChatThreads.conversationId, archived: workspaceChatThreads.archived })
    .from(drafts)
    .leftJoin(workspaceChatThreads, eq(workspaceChatThreads.draftId, drafts.id))
    .leftJoin(conversations, eq(conversations.conversationId, workspaceChatThreads.conversationId))
    .where(scope.where)
    // This workspace's newest chat can be outside the first page of project chats.
    .orderBy(desc(conversations.createdAt), desc(conversations.conversationId));
  if (!rows.length) return errorResponse(c, 'NOT_FOUND', 'Workspace not found');
  return c.json(
    {
      success: true as const,
      data: {
        conversation_ids: rows.flatMap((row) => (row.id ? [row.id] : [])),
        archived_ids: rows.flatMap((row) => (row.id && row.archived ? [row.id] : [])),
      },
    },
    200
  );
});

workspaceChatHistoryRoutes.openapi(update, async (c) => {
  const { projectId, workspaceId } = c.req.valid('param');
  const body = c.req.valid('json');
  const scope = await workspaceScope(c, projectId, workspaceId);
  if (scope instanceof Response) return scope;
  const saved = await scope.db.transaction(async (tx) => {
    const [workspace] = await tx
      .select({ id: drafts.id, state: drafts.workspaceStateJson })
      .from(drafts)
      .where(scope.where)
      .for('share');
    if (!workspace) return false;
    const condition = and(
      eq(workspaceChatThreads.draftId, workspace.id),
      eq(workspaceChatThreads.conversationId, body.conversation_id)
    );
    const updated = await tx
      .update(workspaceChatThreads)
      .set({ archived: body.archived })
      .where(condition)
      .returning({ id: workspaceChatThreads.conversationId });
    if (updated.length) return true;
    // A chat explicitly attached after migration can be archived before its next message.
    const sources = workspace.state?.sourceBundle;
    if (
      !Array.isArray(sources) ||
      !sources.some((item) => item?.type === 'chat' && item.conversationId === body.conversation_id)
    )
      return false;
    const [conversation] = await tx
      .select({ id: conversations.conversationId })
      .from(conversations)
      .where(
        and(
          eq(conversations.projectId, projectId),
          eq(conversations.conversationId, body.conversation_id)
        )
      )
      .for('key share');
    if (!conversation) return false;
    await tx
      .insert(workspaceChatThreads)
      .values({ draftId: workspace.id, conversationId: conversation.id, archived: body.archived })
      .onConflictDoUpdate({
        target: [workspaceChatThreads.draftId, workspaceChatThreads.conversationId],
        set: { archived: body.archived },
      });
    return true;
  });
  if (!saved) return errorResponse(c, 'NOT_FOUND', 'Workspace chat not found');
  return c.json({ success: true as const, data: body }, 200);
});
