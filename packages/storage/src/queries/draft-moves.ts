import { and, eq, inArray } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { changeSources, type SavedMove, savedDraftMoves } from '../schema';

interface WorkspaceKey {
  projectId: string;
  workspaceId: string;
}

/** Save what an edit moved, in the same transaction as the edit. */
export async function insertDraftMoves(
  tx: AnyDB,
  { projectId, workspaceId, actionId }: WorkspaceKey & { actionId: string },
  moves: SavedMove[]
): Promise<void> {
  if (moves.length)
    await tx.insert(savedDraftMoves).values({ projectId, workspaceId, actionId, moves });
}

/** The saved moves of a Workspace by edit. Without edits given, all of them. */
export async function listDraftMoves(
  db: AnyDB,
  key: WorkspaceKey,
  actionIds?: readonly string[]
): Promise<Map<string, SavedMove[]>> {
  if (actionIds && !actionIds.length) return new Map();
  const rows = await db
    .select({ actionId: savedDraftMoves.actionId, moves: savedDraftMoves.moves })
    .from(savedDraftMoves)
    .where(
      and(
        eq(savedDraftMoves.projectId, key.projectId),
        eq(savedDraftMoves.workspaceId, key.workspaceId),
        ...(actionIds ? [inArray(savedDraftMoves.actionId, [...actionIds])] : [])
      )
    );
  return new Map(rows.map(({ actionId, moves }) => [actionId, moves]));
}

/** Edits that go to another Workspace keep their sources and moves. The first copy stays as history. */
export async function copyDraftRecords(
  tx: AnyDB,
  { projectId, from, to }: { projectId: string; from: string; to: string }
): Promise<void> {
  const [sources, moves] = await Promise.all([
    tx
      .select()
      .from(changeSources)
      .where(and(eq(changeSources.projectId, projectId), eq(changeSources.workspaceId, from))),
    tx
      .select()
      .from(savedDraftMoves)
      .where(and(eq(savedDraftMoves.projectId, projectId), eq(savedDraftMoves.workspaceId, from))),
  ]);
  if (sources.length)
    await tx.insert(changeSources).values(sources.map((row) => ({ ...row, workspaceId: to })));
  if (moves.length)
    await tx.insert(savedDraftMoves).values(moves.map((row) => ({ ...row, workspaceId: to })));
}
