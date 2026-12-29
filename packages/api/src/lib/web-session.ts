import { randomBytes } from 'node:crypto';
import {
  type AnyDB,
  createSession,
  type SessionAuthMethod,
  type WebSession,
} from '@t3x-dev/storage';
import { WEB_SESSION_TOKEN_PREFIX } from './request-principal';

export const WEB_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

/**
 * Start a browser Session after a person has proved who they are. Every way to sign in ends here.
 * The token is returned once and only its hash is stored.
 */
export async function issueWebSession(
  db: AnyDB,
  input: { userId: string; authMethod: SessionAuthMethod; userAgent?: string | null; now?: Date }
): Promise<{ token: string; session: WebSession }> {
  const token = `${WEB_SESSION_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
  const createdAt = input.now ?? new Date();
  const session = await createSession(db, {
    rawToken: token,
    userId: input.userId,
    authMethod: input.authMethod,
    userAgent: input.userAgent ?? null,
    createdAt,
    expiresAt: new Date(createdAt.getTime() + WEB_SESSION_TTL_SECONDS * 1000),
  });
  return { token, session };
}
