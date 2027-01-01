import { commitTitle } from '@/domain/format/formatters';
import { historyRows } from '@/domain/history/historySearch';
import type { ApiCommit } from '@/types/api';
import type { useCommitByHash } from './useCommitByHash';

type LoadCommit = ReturnType<typeof useCommitByHash>['loadCommit'];

/** History names a commit without a message by what it changed. That needs the version before. */
export async function readCommitTitle(commit: ApiCommit, projectId: string, load: LoadCommit) {
  const recorded = commitTitle(commit.message, commit.operation_count, commit.changed_paths);
  if (commit.message?.trim()) return recorded;
  const parent = commit.parents[0];
  const before = parent ? await load(parent, projectId).catch(() => null) : undefined;
  if (before === null) return recorded;
  const rows = historyRows(before ? [commit, before] : [commit]);
  return rows.find((row) => row.commit.hash === commit.hash)?.title ?? recorded;
}
