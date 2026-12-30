import { and, eq, inArray } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { type SavedMove, savedDraftMoves } from '../schema';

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
