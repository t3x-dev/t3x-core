import type { WorkspaceCommitChanges } from '@t3x-dev/api-client';
import { changeHeadline, storedCrumbs } from '@/domain/changes/changePresentation';
import {
  type StructuredDiffChange,
  structuredChangeIndex,
} from '@/domain/diff/structuredStateDiff';
import {
  commitByline,
  commitTitle,
  countedMessage,
  shortHash,
  workspaceMessage,
} from '@/domain/format/formatters';
import { changePlaces, changeValues, type ValuedChange } from '@/domain/format/valueText';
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

type Change = Pick<StructuredDiffChange, 'kind' | 'path' | 'structurePath' | 'item'> & {
  before?: unknown;
  after?: unknown;
};
const schemaMessage = 'Review Schema changes and the complete Workspace Draft.';

function named(changes: readonly Change[]): ValuedChange[] {
  return changes.map((change) => ({
    kind: change.kind === 'modified' ? 'edited' : change.kind,
    crumbs: storedCrumbs(change),
    before: change.before,
    after: change.after,
  }));
}

/** A message that T3X wrote says what was done to which place. The place names the commit. */
function writtenPlaces(message: string, items: readonly ValuedChange[]) {
  return placesFor(message, items) ?? placesFor(message, wholeLists(items));
}

/** A message can speak of a list, while the stored difference speaks of its items. */
function wholeLists(changes: readonly ValuedChange[]): ValuedChange[] {
  const lists = new Map(
    changes.map((change) => {
      const item = /^Item \d+$/.test(change.crumbs.at(-1) ?? '');
      const crumbs = item ? change.crumbs.slice(0, -1) : change.crumbs;
      return [
        JSON.stringify(crumbs),
        item ? { ...change, crumbs, kind: 'edited' as const } : change,
      ];
    })
  );
  return [...lists.values()];
}

/** One moved item is stored as an item that left and an item that came. Name its new place. */
function movedPlace(message: string, changes: readonly ValuedChange[]) {
  const holds = (kind: ValuedChange['kind'], ...steps: string[]) => {
    for (const { kind: is, crumbs } of changes) {
      const at = crumbs.findIndex((_, start) =>
        steps.every((step, index) => crumbs[start + index] === step)
      );
      if (is === kind && at >= 0) return crumbs.slice(0, at + steps.length);
    }
    return undefined;
  };
  const move = /^Move (.+?)(?: to (.+))?$/.exec(message);
  const rename = /^Rename (.+) to (.+)$/.exec(message);
  const [, item, place] = move ?? [];
  const [, old, name] = rename ?? [];
  const crumbs = move
    ? holds('removed', item!) && holds('added', ...(place ? [place, item!] : [item!]))
    : rename && holds('removed', old!) && holds('added', name!);
  return crumbs && changePlaces([{ kind: 'moved', crumbs }]);
}

function placesFor(saved: string, changes: readonly ValuedChange[]) {
  // Commits saved before an edit was called an update start with the older word.
  // A Schema change in the same commit is not part of the place.
  const message = saved.replace(/^Edit /, 'Update ').replace(/ and update Schema$/, '');
  const headline = changeHeadline(changes);
  const places = changePlaces(changes);
  // The stored difference does not know about moves, so such a message is read by itself.
  const moved = /^(?:Change|Move|Rename) \d+ items in (.+)$/.exec(message)?.[1];
  if (moved) return /^\d+ places$/.test(moved) ? places : moved;
  const item = movedPlace(message, changes);
  if (item) return item;
  if (message === headline || countedMessage.test(message)) return places;
  const [done] = headline.split(' in ');
  if (!done || !message.startsWith(`${done} in `)) return undefined;
  // The recorded place can carry a title that the stored path does not have.
  const place = message.slice(done.length + 4);
  return place;
}

/** Summaries are local descriptions of the first-parent difference. Never replace
 * the recorded message in evidence, nor infer a change from an operation count. */
export function historyTitle(
  commit: ApiCommit,
  changes?: Change[],
  schema?: WorkspaceCommitChanges['schemaReview']
) {
  const message = commit.message?.trim();
  // Without a message, the changes themselves name the commit, as they do in Reviews.
  if (!message && changes?.length) return changePlaces(named(changes));
  if (!message || (message !== schemaMessage && !workspaceMessage.test(message)))
    return (
      (message && changes?.length && writtenPlaces(message, named(changes))) ||
      commitTitle(message, commit.operation_count, commit.changed_paths).split('\n')[0]!
    );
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
  return changePlaces(named(changes));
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
      commitTitle(commit.message, commit.operation_count, commit.changed_paths),
      commit.hash,
      commit.branchUnavailable ? null : commit.branch,
      byline,
      commit.decided_by?.id,
      row?.title,
    ].some(contains) ||
    !!row?.paths.some(contains)
  );
}

/** A message that a person wrote does not say which values changed, so the values say it. */
function changedValues(title: string, changes: readonly ValuedChange[]) {
  const values = changeValues(changes);
  if (!values) return 'No content changes';
  const places = changePlaces(changes);
  return title === places ? values : `${places}: ${values}`;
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
      const title = historyTitle(commit, changes);
      return {
        commit,
        title,
        /** What the commit changed. Empty when that is not known. */
        value: changes ? changedValues(title, named(changes)) : '',
        paths: changes?.map((change) => change.path) ?? [],
      };
    });
}
export type HistoryRow = ReturnType<typeof historyRows>[number];
