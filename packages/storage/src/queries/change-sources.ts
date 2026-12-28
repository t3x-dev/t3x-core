import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { changeSources } from '../schema';

export interface ChangeSource {
  quote: string;
  url?: string;
  createdAt: string;
  confirmation?: { actorId: string; confirmedAt: string };
}

interface WorkspaceKey {
  projectId: string;
  workspaceId: string;
}

export class ChangeSourceConflictError extends Error {}

function toChangeSource(row: typeof changeSources.$inferSelect): ChangeSource {
  return {
    quote: row.quote,
    ...(row.url ? { url: row.url } : {}),
    createdAt: row.createdAt.toISOString(),
    ...(row.confirmedBy && row.confirmedAt
      ? { confirmation: { actorId: row.confirmedBy, confirmedAt: row.confirmedAt.toISOString() } }
      : {}),
  };
}

export async function listChangeSources(
  db: AnyDB,
  key: WorkspaceKey,
  actionIds: string[]
): Promise<Map<string, ChangeSource>> {
  if (!actionIds.length) return new Map();
  const rows = await db
    .select()
    .from(changeSources)
    .where(
      and(
        eq(changeSources.projectId, key.projectId),
        eq(changeSources.workspaceId, key.workspaceId),
        inArray(changeSources.actionId, actionIds)
      )
    );
  return new Map(rows.map((row) => [row.actionId, toChangeSource(row)]));
}

/** Save the source with its edit, in the same transaction. A saved source never changes. */
export async function insertChangeSource(
  tx: AnyDB,
  key: WorkspaceKey & { actionId: string },
  source: { quote: string; url?: string }
): Promise<void> {
  await tx.insert(changeSources).values({ ...key, quote: source.quote, url: source.url ?? null });
}

/** A retry must repeat the source it was first sent with. */
export async function assertSameChangeSource(
  tx: AnyDB,
  key: WorkspaceKey & { actionId: string },
  source: { quote: string; url?: string } | undefined
): Promise<void> {
  const saved = (await listChangeSources(tx, key, [key.actionId])).get(key.actionId);
  if (saved?.quote !== source?.quote || saved?.url !== source?.url)
    throw new ChangeSourceConflictError(`Edit ${key.actionId} was saved with a different source`);
}

/** The first confirmation stays: confirming again returns it unchanged. */
export async function confirmChangeSource(
  db: AnyDB,
  key: WorkspaceKey & { actionId: string },
  actorId: string
): Promise<ChangeSource | null> {
  await db
    .update(changeSources)
    .set({ confirmedBy: actorId, confirmedAt: new Date() })
    .where(
      and(
        eq(changeSources.projectId, key.projectId),
        eq(changeSources.workspaceId, key.workspaceId),
        eq(changeSources.actionId, key.actionId),
        isNull(changeSources.confirmedAt)
      )
    );
  return (await listChangeSources(db, key, [key.actionId])).get(key.actionId) ?? null;
}
