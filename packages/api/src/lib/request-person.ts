import type { Context } from 'hono';
import { getRequestPrincipal } from './request-principal';

/** Only a person has a place where they left off. An app must not move it. */
export function requestPersonId(c: Context): string | null {
  const principal = getRequestPrincipal(c);
  return principal?.subject.kind === 'human' ? principal.actor.id : null;
}
