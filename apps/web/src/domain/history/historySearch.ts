import type { WorkspaceCommitChanges } from '@t3x-dev/api-client';
import { changeHeadline, storedCrumbs } from '@/domain/changes/changePresentation';
import {
  type StructuredDiffChange,
  structuredChangeIndex,
} from '@/domain/diff/structuredStateDiff';
import { commitByline, commitTitle, shortHash, workspaceMessage } from '@/domain/format/formatters';
import { schemaRecord } from '@/domain/schemas/schemaFieldEditing';
import type { ApiCommit } from '@/types/api';

const day = (n: number) => String(n).padStart(2, '0');

export function historyDay(iso: string) {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  return `${date.getFullYear()}-${day(date.getMonth() + 1)}-${day(date.getDate())}`;
}

export function revisionLabel(commit: Pick<ApiCommit, 'hash' | 'address_number'>) {
  return commit.address_number ? '#' + commit.address_number : shortHash(commit.hash);
}

export function participantName(commit: ApiCommit, actorName?: (id: string) => string | undefined) {
  const actor = commit.committed_by ?? commit.decided_by;
  if (!actor) return commitByline(commit);
  const name = actorName?.(actor.id);
  if (name) return name;
  return actor.kind === 'human' ? actor.id.replace(/^human:/, '') : actor.id;
}

/** Every actor a commit records, for resolving their names together. */
export function commitActorIds(commit?: Pick<ApiCommit, 'committed_by' | 'decided_by'> | null) {
  return [commit?.committed_by?.id, commit?.decided_by?.id];
}

export function historyParticipants(commit: ApiCommit) {
  const { committed_by, decided_by } = commit;
  const participants = [commitByline(commit)];
  if (
    committed_by &&
    decided_by &&
    (committed_by.kind !== decided_by.kind || committed_by.id !== decided_by.id)
  )
    participants.push(commitByline({ decided_by }));
  return participants;
}

type Change = Pick<StructuredDiffChange, 'kind' | 'path' | 'structurePath' | 'item'>;
const schemaMessage = 'Review Schema changes and the complete Workspace Draft.';

/** Summaries are local descriptions of the first-parent difference. Never replace
 * the recorded message in evidence, nor infer a change from an operation count. */
export function historyTitle(
  commit: ApiCommit,
  changes?: Change[],
  schema?: WorkspaceCommitChanges['schemaReview']
) {
  const message = commit.message?.trim();
  if (!message || (message !== schemaMessage && !workspaceMessage.test(message)))
    return commitTitle(message, commit.operation_count).split('\n')[0]!;
  if (
    !changes?.length &&
    message === schemaMessage &&
    schema?.base.status === 'unbound' &&
    schema.draft.status === 'bound'
  ) {
    const names = Object.keys(schemaRecord(schemaRecord(schema.draft.definition).nodes));
    if (names.length)
      return names.length <= 2
        ? 'Added Schema for ' + names.join(' and ')
        : 'Added Schema for ' + names.length + ' nodes';
  }
  if (!changes?.length)
    return message === schemaMessage
      ? 'Schema review'
      : !commit.parents.length
        ? 'Initial version'
        : 'Workspace submission';
  return changeHeadline(
    changes.map((change) => ({
      kind: change.kind === 'modified' ? 'edited' : change.kind,
      crumbs: storedCrumbs(change),
    }))
  );
}

export function matchesHistory(
  commit: ApiCommit,
  { author, search, from, to }: { author: string; search: string; from: string; to: string },
  row?: { title: string; paths: string[] }
) {
  const byline = commitByline(commit);
  if (author !== 'all' && !historyParticipants(commit).includes(author)) return false;
  if (from || to) {
    const key = historyDay(commit.committed_at);
    if (!key || (from && key < from) || (to && key > to)) return false;
  }
  const term = search.trim().toLocaleLowerCase();
  if (!term) return true;
  if (/^#\d+$/.test(term)) return commit.address_number === term.slice(1);
  const contains = (text?: string | null) => text?.toLocaleLowerCase().includes(term);
  return (
    term === commit.address_number ||
    [
      commit.message,
      commitTitle(commit.message, commit.operation_count),
      commit.hash,
      commit.branchUnavailable ? null : commit.branch,
      byline,
      commit.decided_by?.id,
      row?.title,
    ].some(contains) ||
    !!row?.paths.some(contains)
  );
}

// Pagination follows API traversal order. Only sort the display projection, never the cursor.
export function historyRows(revisions: ApiCommit[]) {
  const byHash = new Map(revisions.map((commit) => [commit.hash, commit]));
  return [...byHash.values()]
    .sort((a, b) => Date.parse(b.committed_at) - Date.parse(a.committed_at))
    .map((commit) => {
      const parent = byHash.get(commit.parents[0]);
      const changes =
        !commit.contentUnavailable &&
        (!commit.parents.length || (parent && !parent.contentUnavailable))
          ? structuredChangeIndex(parent?.content ?? { trees: [], relations: [] }, commit.content)
          : undefined;
      const diffStats = changes && { addedCount: 0, modifiedCount: 0, removedCount: 0 };
      if (changes && diffStats) for (const { kind } of changes) diffStats[`${kind}Count`]++;
      return {
        commit,
        title: historyTitle(commit, changes),
        paths: changes?.map((change) => change.path) ?? [],
        diffStats,
      };
    });
}
export type HistoryRow = ReturnType<typeof historyRows>[number];
