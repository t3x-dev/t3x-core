import type { Context } from 'hono';
import { getRequestPrincipal } from './request-principal';

/**
 * Whose GitHub connection a request may use. Only a person acting directly has one:
 * agents, services and keys limited to one project never borrow it.
 */
export function githubOwnerId(c: Context): string | undefined {
  const principal = getRequestPrincipal(c);
  if (!principal || principal.actor.kind !== 'human' || principal.credential.projectId) return;
  if (principal.userId) return `user_${principal.userId}`;
  if (principal.credential.kind === 'local_dev') return 'local';
}
