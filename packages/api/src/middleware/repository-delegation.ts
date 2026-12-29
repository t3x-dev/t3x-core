import type { TransitionScope } from '@t3x-dev/core';
import { appsMayApprove, isAppConnectionKey } from '@t3x-dev/storage';
import type { Context, Next } from 'hono';
import { getDB } from '../lib/db';
import { createError } from '../lib/errors';
import { resolveConnectionRequest } from '../lib/mcp-connections';
import { allowsRepositoryDelegationRequest } from '../lib/repository-delegation-surface';
import {
  getRequestPrincipal,
  requestPrincipalFromApiKey,
  setRequestPrincipal,
} from '../lib/request-principal';
import type { AppEnv } from '../types';

const APPROVAL: readonly TransitionScope[] = [
  'transition:decide:accept',
  'transition:decide:override',
];

/** Both hosted and built-in authentication supply the trusted principal before this gate. */
export async function repositoryDelegationMiddleware(c: Context<AppEnv>, next: Next) {
  const principal = getRequestPrincipal(c);
  if (
    principal?.subject.kind !== 'agent' ||
    !['api_key', 'agent', 'mcp'].includes(principal.credential.kind)
  )
    return next();
  const denied = () =>
    c.json(createError('FORBIDDEN', 'This delegation does not grant this operation'), 403);
  let id = principal.credential.id;
  if (!id) return denied();
  const db = await getDB();
  if (isAppConnectionKey(id)) {
    const request = await resolveConnectionRequest(c, db, id);
    if (!request) return denied();
    c.set('managedRepositoryDelegation', true);
    if (!request.key) {
      const { connection } = request;
      c.set('appConnection', {
        id,
        userId: connection.userId!,
        mode: connection.mode,
        allProjects: connection.allProjects,
      });
      return next();
    }
    // From here on this is an ordinary request by the key of that one project.
    id = request.key.id;
    c.set('apiKey', request.key);
    setRequestPrincipal(c, requestPrincipalFromApiKey(request.key, 'http'));
  }
  // Every approval route asks for one of these scopes, so this is the only place with the rule.
  const current = getRequestPrincipal(c)!;
  const { projectId } = current.credential;
  if (
    current.scopes.some((scope) => APPROVAL.includes(scope)) &&
    !(projectId && (await appsMayApprove(db, projectId)))
  )
    setRequestPrincipal(c, {
      ...current,
      scopes: current.scopes.filter((scope) => !APPROVAL.includes(scope)),
    });
  return (await allowsRepositoryDelegationRequest(c, db, id)) ? next() : denied();
}
