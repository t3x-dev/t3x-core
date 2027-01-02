import { and, eq, inArray } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { requestNotes } from '../schema';

export interface SavedRequestNote {
  actionId: string;
  digest: string;
  /** The exact bytes, or null after a person removed them. */
  note: string | null;
  removal?: { actorId: string; removedAt: string };
}

const columns = {
  actionId: requestNotes.actionId,
  digest: requestNotes.digest,
  note: requestNotes.note,
  removedBy: requestNotes.removedBy,
  removedAt: requestNotes.removedAt,
};

const saved = ({
  removedBy,
  removedAt,
  ...row
}: Omit<SavedRequestNote, 'removal'> & {
  removedBy: string | null;
  removedAt: Date | null;
}): SavedRequestNote => ({
  ...row,
  ...(removedBy && removedAt
    ? { removal: { actorId: removedBy, removedAt: removedAt.toISOString() } }
    : {}),
});

interface WorkspaceKey {
  projectId: string;
  workspaceId: string;
}

/** Keep one note for each edit. A note that is already there stays, and is the one returned. */
export async function keepRequestNotes(
  db: AnyDB,
  { projectId, workspaceId }: WorkspaceKey,
  notes: readonly { actionId: string; digest: string; note: string }[]
): Promise<SavedRequestNote[]> {
  if (!notes.length) return [];
  await db
    .insert(requestNotes)
    .values(notes.map((note) => ({ projectId, workspaceId, ...note })))
    .onConflictDoNothing();
  const rows = await db
    .select(columns)
    .from(requestNotes)
    .where(
      and(
        eq(requestNotes.projectId, projectId),
        eq(requestNotes.workspaceId, workspaceId),
        inArray(
          requestNotes.actionId,
          notes.map(({ actionId }) => actionId)
        )
      )
    );
  return rows.map(saved);
}

/** The kept notes that a commit names. */
export async function findRequestNotes(
  db: AnyDB,
  projectId: string,
  digests: readonly string[]
): Promise<SavedRequestNote[]> {
  if (!digests.length) return [];
  const rows = await db
    .select(columns)
    .from(requestNotes)
    .where(and(eq(requestNotes.projectId, projectId), inArray(requestNotes.digest, [...digests])));
  return rows.map(saved);
}
