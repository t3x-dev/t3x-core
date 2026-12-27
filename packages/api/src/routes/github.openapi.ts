/**
 * One person's GitHub connection, and the changes they send from Workspace chat.
 *
 * GET/PUT/DELETE /v1/auth/me/github
 * GET/POST       /v1/projects/:projectId/github-changes/:turnHash
 */
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { WorkspaceRichMessageSchema } from '@t3x-dev/api-client';
import {
  type AnyDB,
  deleteGitHubConnection,
  findTurnByHash,
  type GitHubChangeRecord,
  getGitHubChange,
  getGitHubConnection,
  getGitHubToken,
  saveGitHubConnection,
} from '@t3x-dev/storage';
import { getDB } from '../lib/db';
import { errorResponse, zodErrorHook } from '../lib/errors';
import { runGitHubChange } from '../lib/github-changes';
import { GitHubError } from '../lib/github-error';
import { readGitHubLogin } from '../lib/github-mcp';
import { githubOwnerId } from '../lib/github-owner';
import { assertProjectAccess } from '../lib/project-access';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';

// Longer than every step's timeout together. After this the server must have stopped midway.
const ABANDONED_MS = 5 * 60_000;

const ConnectionSchema = z.object({
  connected: z.boolean(),
  login: z.string().nullable(),
  connected_at: z.string().nullable(),
});
const ChangeSchema = z.object({
  state: z.enum(['ready', 'running', 'done', 'failed', 'unknown']),
  url: z.string().nullable(),
  message: z.string().nullable(),
});
const ChangeParams = z.object({ projectId: z.string().min(1), turnHash: z.string().min(1) });

const failure = (description: string) => ({
  description,
  content: { 'application/json': { schema: ErrorResponseSchema } },
});
const success = <T extends z.ZodType>(description: string, schema: T) => ({
  description,
  content: { 'application/json': { schema: SuccessResponseSchema(schema) } },
});

export const githubRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });
githubRoutes.onError((error, c) => {
  if (error.name === 'CredentialEncryptionError')
    return errorResponse(
      c,
      'SERVICE_UNAVAILABLE',
      'This T3X server cannot store or read a GitHub key. Its administrator must check T3X_CREDENTIAL_ENCRYPTION_KEY.'
    );
  throw error;
});

const signInRequired = 'Sign in with your own account to use GitHub.';

async function connectionView(db: AnyDB, ownerId: string) {
  const connection = await getGitHubConnection(db, ownerId);
  return {
    connected: !!connection,
    login: connection?.login ?? null,
    connected_at: connection?.connectedAt ?? null,
  };
}

const getConnectionRoute = createRoute({
  method: 'get',
  path: '/v1/auth/me/github',
  tags: ['Auth'],
  summary: 'Get your GitHub connection',
  responses: { 200: success('Connection', ConnectionSchema), 401: failure('Not signed in') },
});
githubRoutes.openapi(getConnectionRoute, async (c) => {
  const ownerId = githubOwnerId(c);
  if (!ownerId) return errorResponse(c, 'UNAUTHORIZED', signInRequired);
  c.header('Cache-Control', 'private, no-store');
  return c.json({ success: true as const, data: await connectionView(await getDB(), ownerId) });
});

const putConnectionRoute = createRoute({
  method: 'put',
  path: '/v1/auth/me/github',
  tags: ['Auth'],
  summary: 'Connect GitHub with a personal access token',
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({ token: z.string().trim().min(1).max(500).regex(/^\S+$/) }).strict(),
        },
      },
    },
  },
  responses: {
    200: success('Connected', ConnectionSchema),
    400: failure('GitHub did not accept the key'),
    401: failure('Not signed in'),
  },
});
githubRoutes.openapi(putConnectionRoute, async (c) => {
  const ownerId = githubOwnerId(c);
  if (!ownerId) return errorResponse(c, 'UNAUTHORIZED', signInRequired);
  const { token } = c.req.valid('json');
  let login: string;
  try {
    login = await readGitHubLogin(token);
  } catch (error) {
    if (error instanceof GitHubError) return errorResponse(c, 'INVALID_REQUEST', error.message);
    throw error;
  }
  const db = await getDB();
  await saveGitHubConnection(db, ownerId, { login, token });
  return c.json({ success: true as const, data: await connectionView(db, ownerId) });
});

const deleteConnectionRoute = createRoute({
  method: 'delete',
  path: '/v1/auth/me/github',
  tags: ['Auth'],
  summary: 'Disconnect GitHub and delete the saved token',
  responses: { 200: success('Disconnected', ConnectionSchema), 401: failure('Not signed in') },
});
githubRoutes.openapi(deleteConnectionRoute, async (c) => {
  const ownerId = githubOwnerId(c);
  if (!ownerId) return errorResponse(c, 'UNAUTHORIZED', signInRequired);
  const db = await getDB();
  await deleteGitHubConnection(db, ownerId);
  return c.json({ success: true as const, data: await connectionView(db, ownerId) });
});

/** The change comes from the saved reply, never from the request, so the card shows what runs. */
async function savedChange(db: AnyDB, projectId: string, turnHash: string) {
  const turn = await findTurnByHash(db, turnHash);
  if (!turn || turn.projectId !== projectId || turn.role !== 'assistant') return;
  const rings = JSON.parse(turn.ringsJson ?? 'null');
  const block = WorkspaceRichMessageSchema.safeParse(rings?.workspace_assistant?.richMessage).data
    ?.block;
  return block?.kind === 'github' ? block.change : undefined;
}

function changeView(record: GitHubChangeRecord | null) {
  if (!record) return { state: 'ready' as const, url: null, message: null };
  const abandoned =
    record.state === 'running' && Date.now() - Date.parse(record.startedAt) > ABANDONED_MS;
  return {
    state: abandoned ? ('unknown' as const) : record.state,
    url: record.url ?? null,
    message: abandoned
      ? 'This stopped before GitHub confirmed it. Check GitHub before asking for it again.'
      : (record.message ?? null),
  };
}

const getChangeRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/github-changes/{turnHash}',
  tags: ['Projects'],
  summary: 'Read what happened to a GitHub change prepared in chat',
  request: { params: ChangeParams },
  responses: { 200: success('Status', ChangeSchema), 404: failure('Not found') },
});
githubRoutes.openapi(getChangeRoute, async (c) => {
  const { projectId, turnHash } = c.req.valid('param');
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId, 'project:read');
  if (access instanceof Response) return access;
  if (!(await savedChange(db, projectId, turnHash)))
    return errorResponse(c, 'NOT_FOUND', 'This GitHub change was not found.');
  c.header('Cache-Control', 'private, no-store');
  return c.json({ success: true as const, data: changeView(await getGitHubChange(db, turnHash)) });
});

const sendChangeRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{projectId}/github-changes/{turnHash}',
  tags: ['Projects'],
  summary: 'Send a GitHub change prepared in chat, once, as yourself',
  request: { params: ChangeParams },
  responses: {
    200: success('Status', ChangeSchema),
    400: failure('GitHub is not connected'),
    401: failure('Not signed in'),
    404: failure('Not found'),
  },
});
githubRoutes.openapi(sendChangeRoute, async (c) => {
  const { projectId, turnHash } = c.req.valid('param');
  const ownerId = githubOwnerId(c);
  if (!ownerId) return errorResponse(c, 'UNAUTHORIZED', signInRequired);
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId, 'project:edit');
  if (access instanceof Response) return access;
  const change = await savedChange(db, projectId, turnHash);
  if (!change) return errorResponse(c, 'NOT_FOUND', 'This GitHub change was not found.');
  const token = await getGitHubToken(db, ownerId);
  if (!token)
    return errorResponse(c, 'INVALID_REQUEST', 'Connect GitHub in Settings before sending this.');
  const record =
    (await runGitHubChange(db, { turnHash, token, change })) ??
    (await getGitHubChange(db, turnHash));
  return c.json({ success: true as const, data: changeView(record) });
});
