import type { AnyDB } from '@t3x-dev/storage';
import type { Context } from 'hono';

/**
 * Host-owned limit on the people whom a namespace shares private repositories with.
 *
 * Core runs every change that can add such a person through this policy. A host opens a
 * transaction, compares the people before and after `mutate`, and throws to undo the change.
 * Self-hosted T3X has no limit.
 */
export interface GuestPolicy {
  execute<T>(
    db: AnyDB,
    input: { namespaceId: string },
    mutate: (db: AnyDB) => Promise<T>
  ): Promise<T>;
}

export class GuestPolicyDeniedError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'GuestPolicyDeniedError';
  }
}

const unlimited: GuestPolicy = Object.freeze({
  execute: <T>(db: AnyDB, _input: { namespaceId: string }, mutate: (db: AnyDB) => Promise<T>) =>
    mutate(db),
});

export function getGuestPolicy(context: Context): GuestPolicy {
  return context.get('guestPolicy') ?? unlimited;
}

export function guestPolicyDenied(context: Context, error: GuestPolicyDeniedError) {
  return context.json(
    { success: false as const, error: { code: error.code, message: error.message } },
    403
  );
}
