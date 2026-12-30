import { type ConversationReader, findWithheldConversation } from '@t3x-dev/storage';
import type { Context, Next } from 'hono';
import { isAuthenticationDisabled } from '../lib/auth-config';
import { logAuthorizationDenial } from '../lib/authorization-denial-audit';
import { getDB } from '../lib/db';
import { createError } from '../lib/errors';
import { getRequestPrincipal } from '../lib/request-principal';
import type { AppEnv } from '../types';
import { workspaceOwnerFromContext } from './workspace-access';

/** Whose conversations a list may hold. A local T3X without sign-in has one person, so all. */
export function conversationReader(c: Context): ConversationReader | undefined {
  return isAuthenticationDisabled() ? undefined : workspaceOwnerFromContext(c);
}

const CONVERSATION_PATHS = [
  /^\/(?:api\/)?v1\/conversations\/([^/]+)/,
  /^\/(?:api\/)?v1\/projects\/[^/]+\/sources\/conversations\/([^/]+)/,
];
const TURN_PATHS = [
  /^\/(?:api\/)?v1\/turns\/([^/]+)/,
  /^\/(?:api\/)?v1\/projects\/[^/]+\/github-changes\/([^/]+)/,
];
const CONVERSATION_FIELDS = [
  'conversation_id',
  'conversationId',
  'source_conversation_id',
  'source_thread_id',
];
const TURN_FIELDS = ['turn_hash', 'turn_hashes', 'user_turn_hash', 'source_turn_hashes'];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
// Routes trim ids, so an id with a space around it names the same conversation.
const strings = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value]).flatMap((item) =>
    typeof item === 'string' && item.trim() ? [item.trim()] : []
  );

function inPath(patterns: RegExp[], path: string): string[] {
  return patterns.flatMap((pattern) => {
    const value = path.match(pattern)?.[1];
    if (!value) return [];
    try {
      return [decodeURIComponent(value)];
    } catch {
      return [];
    }
  });
}

/** The body is read whatever its declared type, because some routes parse it themselves. */
async function requestBody(c: Context): Promise<Record<string, unknown>> {
  if (['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) return {};
  if (c.req.header('content-type')?.toLowerCase().startsWith('multipart/')) return {};
  try {
    const body: unknown = await c.req.raw.clone().json();
    return isRecord(body) ? body : {};
  } catch {
    return {};
  }
}

/**
 * A conversation belongs to the person who started it. Every request that names one, or one of its
 * turns, stops here for anybody else, with the answer an unknown id gets. The exception is reading
 * one its owner shared, which the route then limits to people with access to the project. The words
 * quoted behind a change are saved with the change, so reviewers always read those.
 */
export async function conversationAccessMiddleware(c: Context<AppEnv>, next: Next) {
  if (isAuthenticationDisabled()) return next();
  const body = await requestBody(c);
  const source = isRecord(body.source) && body.source.type === 'conversation' ? body.source : {};
  const named = {
    conversationIds: [
      ...inPath(CONVERSATION_PATHS, c.req.path),
      ...strings(c.req.queries('conversation_id')),
      ...CONVERSATION_FIELDS.flatMap((field) => strings(body[field])),
      ...strings(source.id),
      ...(body.type === 'conversation' ? strings(body.ref_id) : []),
    ],
    turnHashes: [
      ...inPath(TURN_PATHS, c.req.path),
      ...TURN_FIELDS.flatMap((field) => [...strings(body[field]), ...strings(source[field])]),
      ...(body.type === 'conversation_turn' ? strings(body.ref_id) : []),
    ],
  };
  if (!named.conversationIds.length && !named.turnHashes.length) return next();
  const reading = c.req.method === 'GET';
  const withheld = await findWithheldConversation(await getDB(), workspaceOwnerFromContext(c), {
    ...named,
    reading,
  });
  if (!withheld) return next();
  logAuthorizationDenial({
    principal: getRequestPrincipal(c),
    action: reading ? 'project:read' : 'project:edit',
    resource: {
      kind: 'project_resource',
      id: withheld.conversationId,
      project_id: withheld.projectId,
    },
    reason: 'conversation_owner_mismatch',
  });
  return c.json(createError('NOT_FOUND', 'Conversation not found'), 404);
}
