import type { Context } from 'hono';
import { getRequestPrincipal } from './request-principal';

/** Only a person has a place where they left off. An app must not move it. */
export function requestPersonId(c: Context): string | null {
  const principal = getRequestPrincipal(c);
  return principal?.subject.kind === 'human' ? principal.actor.id : null;
}

/**
 * Whose rights count, and who is written down as the author. An app that a person connected has the
 * rights of that person and signs with its own name. Any other key of a machine writes nothing.
 */
export function requestAuthor(c: Context): { personId: string; actorId: string } | null {
  const principal = getRequestPrincipal(c);
  if (!principal) return null;
  const actorId = principal.actor.id;
  if (principal.subject.kind === 'human') return { personId: actorId, actorId };
  return principal.credential.kind === 'mcp' && principal.delegator
    ? { personId: principal.delegator.id, actorId }
    : null;
}
