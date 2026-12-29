import { and, eq } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { lastSeenVersions } from '../schema';

export interface LastSeenKey {
  projectId: string;
  personId: string;
  refName: string;
}

export async function getLastSeenVersion(db: AnyDB, key: LastSeenKey) {
  const [row] = await db
    .select({ commitDigest: lastSeenVersions.commitDigest, seenAt: lastSeenVersions.seenAt })
    .from(lastSeenVersions)
    .where(
      and(
        eq(lastSeenVersions.projectId, key.projectId),
        eq(lastSeenVersions.personId, key.personId),
        eq(lastSeenVersions.refName, key.refName)
      )
    )
    .limit(1);
  return row ?? null;
}

export async function setLastSeenVersion(db: AnyDB, key: LastSeenKey, commitDigest: string) {
  const seenAt = new Date();
  await db
    .insert(lastSeenVersions)
    .values({ ...key, commitDigest, seenAt })
    .onConflictDoUpdate({
      target: [lastSeenVersions.projectId, lastSeenVersions.personId, lastSeenVersions.refName],
      set: { commitDigest, seenAt },
    });
}
