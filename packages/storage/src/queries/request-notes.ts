import { and, eq, inArray } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { requestNotes } from '../schema';

export interface SavedRequestNote {
  actionId: string;
  digest: string;
  note: string;
}

interface WorkspaceKey {
  projectId: string;
  workspaceId: string;
}

/** Keep one note for each edit. A note that is already there stays, and is the one returned. */
export async function keepRequestNotes(
  db: AnyDB,
  { projectId, workspaceId }: WorkspaceKey,
  notes: readonly SavedRequestNote[]
): Promise<SavedRequestNote[]> {
  if (!notes.length) return [];
  await db
    .insert(requestNotes)
    .values(notes.map((note) => ({ projectId, workspaceId, ...note })))
    .onConflictDoNothing();
  return db
    .select({
      actionId: requestNotes.actionId,
      digest: requestNotes.digest,
      note: requestNotes.note,
    })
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
}

/** The kept notes that a commit names. */
export async function findRequestNotes(
  db: AnyDB,
  projectId: string,
  digests: readonly string[]
): Promise<SavedRequestNote[]> {
  if (!digests.length) return [];
  return db
    .select({
      actionId: requestNotes.actionId,
      digest: requestNotes.digest,
      note: requestNotes.note,
    })
    .from(requestNotes)
    .where(and(eq(requestNotes.projectId, projectId), inArray(requestNotes.digest, [...digests])));
}
