/**
 * Utility for converting storage YOpsLogRecord to core YOpsLogEntry.
 *
 * Storage uses camelCase (turnHash, createdAt), core uses snake_case (turn_hash, created_at).
 * The `source` and `yops` fields need type assertions since storage stores them as generic JSON.
 */

import { extractOpsFromEntries, replayYOps, type SemanticContent } from '@t3x-dev/core';
import { type AnyDB, findConversationById } from '@t3x-dev/storage';
import { getRepositorySemanticCommit } from './repository-state-transition';

const EMPTY_CONTENT: SemanticContent = { trees: [], relations: [] };

export async function getParentCommitContent(
  db: AnyDB,
  parentCommitHash: string | null,
  projectId: string
): Promise<SemanticContent> {
  if (!parentCommitHash) return EMPTY_CONTENT;

  const commit = await getRepositorySemanticCommit(db, parentCommitHash, projectId);
  if (!commit) return EMPTY_CONTENT;

  return commit.semanticContent;
}

export async function getConversationInheritedBaseline(
  db: AnyDB,
  conversationId: string
): Promise<SemanticContent> {
  const conv = await findConversationById(db, conversationId);
  if (!conv) return EMPTY_CONTENT;

  return getParentCommitContent(db, conv.parentCommitHash ?? null, conv.projectId);
}

export function replayEntriesOnBaselineFailFast(
  baseline: SemanticContent,
  entries: Array<{ id: string; yops: unknown }>
): SemanticContent {
  let current = baseline;
  for (const entry of entries) {
    const ops = extractOpsFromEntries([{ id: entry.id, yops: entry.yops }]);
    const replay = replayYOps({ baseContent: current, ops });
    if (!replay.ok) {
      throw new Error(
        `Existing yops_log entry ${entry.id} failed replay: ${replay.error?.message ?? 'unknown replay error'}`
      );
    }
    current = replay.content;
  }
  return current;
}
