/**
 * What a commit holds never changes, so each part of it is read once while a person moves
 * between pages. Everything is forgotten when the session or its access changes.
 */

import { getSessionReadEpoch, getSessionUserId } from './session';

const MAX_READS = 60;
const reads = new Map<string, Promise<unknown>>();
let owner = '';

export function readCommitted<T>(key: string, read: () => Promise<T>): Promise<T> {
  const current = JSON.stringify([getSessionUserId(), getSessionReadEpoch()]);
  if (current !== owner) {
    reads.clear();
    owner = current;
  }
  const known = reads.get(key) as Promise<T> | undefined;
  // The one used last is the last to go.
  reads.delete(key);
  const result = known ?? read();
  reads.set(key, result);
  if (!known)
    void result.catch(() => {
      if (reads.get(key) === result) reads.delete(key);
    });
  if (reads.size > MAX_READS) reads.delete(reads.keys().next().value!);
  return result;
}

export function forgetCommittedReads(): void {
  reads.clear();
}
