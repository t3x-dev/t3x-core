import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  conversations,
  drafts,
  getGlobalSetting,
  namespaces,
  projects,
  repositoryAddress,
  repositoryAddressColumns,
  repositoryPathMatchesProject,
  repositoryPaths,
  setGlobalSetting,
  turns,
  workspaceChatThreads,
} from '@t3x-dev/storage';
import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import { getDB } from '../lib/db';
import { errorResponse, zodErrorHook } from '../lib/errors';
import { listAuthorizedProjectActionsForPage } from '../lib/project-access';
import { getRequestPrincipal } from '../lib/request-principal';
import { workspaceOwnerFromContext } from '../middleware/workspace-access';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';

export const accountChatRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });
const failed = { content: { 'application/json': { schema: ErrorResponseSchema } } };
const folder = z.object({
  id: z.string().min(1).max(200),
  name: z.string().trim().min(1).max(200),
  pinned: z.boolean().optional(),
});
const preferences = z.object({
  revision: z.number().int().nonnegative(),
  folders: z.array(folder).max(500),
  placements: z.record(z.string().max(200), z.string().max(200).nullable()),
  removed: z.array(z.string().max(200)).max(5000),
});
type Preferences = z.infer<typeof preferences>;
const empty: Preferences = { revision: 0, folders: [], placements: {}, removed: [] };
const chat = z.object({
  conversation_id: z.string(),
  project_id: z.string(),
  workspace_id: z.string(),
  branch: z.string(),
  project_name: z.string(),
  canonical_path: z.string().nullable(),
  title: z.string(),
  created_at: z.string(),
  archived: z.boolean(),
  folder_id: z.string().optional(),
  folder_name: z.string().optional(),
});
const list = createRoute({
  method: 'get',
  path: '/v1/me/workspace-chats',
  tags: ['Workspaces'],
  summary: 'List the signed-in user’s Workspace chats across readable repositories',
  request: {
    query: z.object({
      offset: z.coerce.number().int().nonnegative().default(0),
      limit: z.coerce.number().int().min(1).max(100).default(40),
    }),
  },
  responses: {
    200: {
      description: 'Personal chat directory',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(
            z.object({
              user_id: z.string(),
              chats: z.array(chat),
              has_more: z.boolean(),
              preferences,
            })
          ),
        },
      },
    },
    403: { description: 'Session required', ...failed },
  },
});
const organize = createRoute({
  method: 'put',
  path: '/v1/me/workspace-chat-folders',
  tags: ['Workspaces'],
  summary: 'Save private chat folder preferences for this session owner',
  request: {
    body: {
      required: true,
      content: {
        'application/json': { schema: preferences.extend({ user_id: z.string() }).strict() },
      },
    },
  },
  responses: {
    200: {
      description: 'Saved preferences',
      content: { 'application/json': { schema: SuccessResponseSchema(preferences) } },
    },
    403: { description: 'Session required', ...failed },
    409: { description: 'Folder list changed', ...failed },
  },
});

function sessionOwner(c: Context) {
  c.header('Cache-Control', 'private, no-store');
  const principal = getRequestPrincipal(c);
  const owner = workspaceOwnerFromContext(c);
  return principal?.credential.kind === 'session' &&
    owner?.kind === 'human' &&
    owner.id === principal.userId
    ? owner.id
    : null;
}
const key = (id: string) => 'workspace-chat-folders:v1:' + id;
function legacyFolder(value: string | null) {
  if (!value) return {};
  try {
    const data = JSON.parse(value);
    if (typeof data?.workspace_folder_id === 'string' && data.workspace_folder_id.length <= 200)
      return {
        folder_id: data.workspace_folder_id,
        folder_name:
          typeof data.workspace_folder_name === 'string'
            ? data.workspace_folder_name.slice(0, 200)
            : undefined,
      };
  } catch {
    /* Legacy metadata is optional. */
  }
  return {};
}

accountChatRoutes.openapi(list, async (c) => {
  const id = sessionOwner(c);
  if (!id) return errorResponse(c, 'FORBIDDEN', 'A signed-in account is required.');
  const db = await getDB();
  const { offset, limit } = c.req.valid('query');
  // Only persisted memberships in this principal's private Workspaces count.
  // An editable project or a client-supplied workspace_id alone grants no membership.
  const mine = and(
    eq(drafts.ownerPrincipalKind, 'human'),
    eq(drafts.ownerPrincipalId, id),
    isNotNull(drafts.workspaceId)
  );
  const [owned, settings] = await Promise.all([
    db.selectDistinct({ id: drafts.projectId }).from(drafts).where(mine),
    getGlobalSetting<Preferences>(db, key(id)),
  ]);
  const actions = owned.length
    ? await listAuthorizedProjectActionsForPage(
        c,
        db,
        owned.map((p) => p.id)
      )
    : new Map<string, string[]>();
  const allowed = owned.filter((p) => actions.get(p.id)?.includes('project:read')).map((p) => p.id);
  // Keep the same two sources of membership as saveWorkspaceChatMessage.
  // A source attached after the migration may not yet have a thread row.
  const membership = sql`lateral (
    select t.conversation_id, t.archived, true as persisted
    from ${workspaceChatThreads} t where t.draft_id = ${drafts.id}
    union all
    select source->>'conversationId', false, false
    from jsonb_array_elements(
      case when jsonb_typeof(${drafts.workspaceStateJson}->'sourceBundle')='array'
      then ${drafts.workspaceStateJson}->'sourceBundle' else '[]'::jsonb end
    ) source where source->>'type'='chat'
  ) as membership`;
  // Prefer the original persisted association over later references, including its archive flag.
  const members = db
    .selectDistinctOn([sql`membership.conversation_id`], {
      id: sql<string>`membership.conversation_id`.as('chat_id'),
      project: drafts.projectId,
      workspace: drafts.workspaceId,
      branch: drafts.targetBranch,
      archived: sql<boolean>`membership.archived`.as('archived'),
    })
    .from(drafts)
    .innerJoin(membership, sql`true`)
    .where(and(mine, inArray(drafts.projectId, allowed)))
    .orderBy(
      sql`membership.conversation_id`,
      sql`membership.persisted desc`,
      drafts.createdAt,
      drafts.id
    )
    .as('members');
  const lastTurn = sql`(select max(t.created_at) from ${turns} t where t.conversation_id = ${conversations.conversationId})`;
  const rows = allowed.length
    ? await db
        .select({
          conversation_id: conversations.conversationId,
          project_id: members.project,
          project_name: projects.name,
          ...repositoryAddressColumns,
          workspace_id: members.workspace,
          branch: members.branch,
          archived: members.archived,
          title: conversations.title,
          created: conversations.createdAt,
          metadata: conversations.metadataJson,
        })
        .from(members)
        .innerJoin(
          conversations,
          and(
            eq(conversations.conversationId, members.id),
            eq(conversations.projectId, members.project)
          )
        )
        .innerJoin(projects, eq(projects.projectId, members.project))
        .leftJoin(namespaces, eq(namespaces.namespaceId, projects.namespaceId))
        .leftJoin(repositoryPaths, repositoryPathMatchesProject)
        .orderBy(
          desc(sql`coalesce(${lastTurn}, ${conversations.createdAt})`),
          conversations.conversationId
        )
        .limit(limit + 1)
        .offset(offset)
    : [];
  const chats = rows
    .slice(0, limit)
    .flatMap(
      ({ metadata, created, title, workspace_id, branch, slug, claimedBy, resolvable, ...row }) =>
        workspace_id && branch
          ? [
              {
                ...row,
                canonical_path: repositoryAddress(
                  { projectId: row.project_id, name: row.project_name },
                  { slug, claimedBy, resolvable }
                ).canonical_path,
                workspace_id,
                branch,
                title: title ?? '',
                created_at: created.toISOString(),
                ...legacyFolder(metadata),
              },
            ]
          : []
    );
  return c.json(
    {
      success: true as const,
      data: { user_id: id, chats, has_more: rows.length > limit, preferences: settings ?? empty },
    },
    200
  );
});

accountChatRoutes.openapi(organize, async (c) => {
  const id = sessionOwner(c);
  const { user_id, ...body } = c.req.valid('json');
  if (!id || user_id !== id) return errorResponse(c, 'FORBIDDEN', 'The signed-in account changed.');
  const db = await getDB();
  const saved = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${key(id)}, 0))`);
    const current = await getGlobalSetting<Preferences>(tx, key(id));
    if ((current?.revision ?? 0) !== body.revision) return null;
    const next = { ...body, revision: body.revision + 1 };
    await setGlobalSetting(tx, key(id), next);
    return next;
  });
  if (!saved) return errorResponse(c, 'CONFLICT', 'Chat folders changed. Refresh and retry.');
  return c.json({ success: true as const, data: saved }, 200);
});
