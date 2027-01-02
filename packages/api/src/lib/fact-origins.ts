/** Where each value of a version came from: the commit that last changed it, and who made it. */
import {
  type DraftActionLedger,
  type DraftYOp,
  documentValue,
  type FactNote,
  type FactPlace,
  factKey,
  operationPaths,
} from '@t3x-dev/application';
import { earlierPlace, parseNativeYOpsPath } from '@t3x-dev/core';
import {
  type AnyDB,
  type ChangeSource,
  findUserProfilesByIds,
  getTransitionProposalMembership,
  getTransitionProposalPreparation,
  listChangeSources,
  listProjectMachineActors,
  TransitionHistoryReader,
  type TransitionHistoryRow,
} from '@t3x-dev/storage';
import { commitMoves, traceMoves } from './recorded-moves';

const MACHINE_ACTOR = /^(agent|service):api-key:(.+)$/;

/** Further back, a page only says which version it shows. */
const COMMITS_READ = 60;
const PAGES_KEPT = 200;

export interface FactOrigin {
  digest: string;
  at: string;
  /** Where the value was in that commit. It may have moved since. */
  place: FactPlace;
  /** What that commit says there. */
  value: unknown;
  committedBy: { kind: string; id: string } | null;
  transitionId: string | null;
}
type Origins = Map<string, FactOrigin>;

/** Commits never change, so neither does the answer. */
const kept = new Map<string, Promise<Origins>>();

function valueAt(document: unknown, place: FactPlace): unknown {
  let current = document;
  for (const key of place) {
    if (current === null || typeof current !== 'object' || !Object.hasOwn(current, key))
      return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

async function readOrigins(
  db: AnyDB,
  projectId: string,
  commit: string,
  places: readonly FactPlace[]
): Promise<Origins> {
  const reader = new TransitionHistoryReader(db, projectId);
  const rows = new Map<string, { row: TransitionHistoryRow; document: unknown }>();
  const load = async (digests: string[]) => {
    const missing = [...new Set(digests)].filter((digest) => !rows.has(digest));
    for (const row of await reader.rows(missing, false))
      rows.set(row.digest, { row, document: row.state && documentValue(row.state) });
  };
  const origins: Origins = new Map();
  type Wanted = { key: string; place: FactPlace };
  let level = new Map<string, Wanted[]>([
    [commit, places.map((place) => ({ key: factKey(place), place }))],
  ]);
  await load([commit]);
  while (level.size) {
    const parentsOf = (digest: string) =>
      rows.get(digest)!.row.commit.parents.map((parent) => parent.digest);
    const parents = [...level.keys()].flatMap(parentsOf);
    if (rows.size + parents.length > COMMITS_READ) break;
    await load(parents);
    const next = new Map<string, Wanted[]>();
    for (const [digest, wanted] of level) {
      const { row, document } = rows.get(digest)!;
      const older = parentsOf(digest);
      const moves = older.length ? await commitMoves(db, projectId, digest, older) : [];
      for (const { key, place } of wanted) {
        let from: { digest: string; place: FactPlace } | undefined;
        for (const [index, parent] of older.entries()) {
          // Recorded moves describe the way from the first parent only.
          const before = index === 0 ? traceMoves(moves, place) : place;
          const found = earlierPlace(
            place,
            before,
            (at) => valueAt(document, at),
            (at) => valueAt(rows.get(parent)!.document, at)
          );
          if (found) {
            from = { digest: parent, place: found };
            break;
          }
        }
        if (from) {
          const list = next.get(from.digest) ?? [];
          list.push({ key, place: from.place });
          next.set(from.digest, list);
        } else
          origins.set(key, {
            digest,
            at: row.recordedAt,
            place,
            value: valueAt(document, place),
            committedBy: row.audit?.actor ?? null,
            transitionId: row.receipt?.transitionId ?? null,
          });
      }
    }
    level = next;
  }
  return origins;
}

export function factOrigins(
  db: AnyDB,
  projectId: string,
  commit: string,
  places: readonly FactPlace[]
): Promise<Origins> {
  const key = JSON.stringify([projectId, commit, places]);
  const known = kept.get(key);
  if (known) return known;
  const origins = readOrigins(db, projectId, commit, places);
  if (kept.size >= PAGES_KEPT) kept.delete(kept.keys().next().value!);
  kept.set(key, origins);
  origins.catch(() => kept.delete(key));
  return origins;
}

/** Whether an edit wrote this value, on its own or as part of something larger. */
function wrote(operation: unknown, place: FactPlace): boolean {
  // The last place of a move is where the value went.
  const path = operationPaths([operation as DraftYOp]).at(-1);
  if (path === undefined) return false;
  const keys = parseNativeYOpsPath(path).map((segment) =>
    segment.type === 'key' || segment.type === 'index' ? String(segment.value) : null
  );
  return keys.slice(0, place.length).every((key, index) => key === place[index]);
}

/** The words saved with the last edit of each value. */
async function reportedWords(db: AnyDB, projectId: string, origins: Origins) {
  const byTransition = new Map<string, [string, FactOrigin][]>();
  for (const entry of origins) {
    const { transitionId } = entry[1];
    if (transitionId)
      byTransition.set(transitionId, [...(byTransition.get(transitionId) ?? []), entry]);
  }
  const words = new Map<string, ChangeSource>();
  await Promise.all(
    [...byTransition].map(async ([transitionId, values]) => {
      const [membership, preparation] = await Promise.all([
        getTransitionProposalMembership(db, projectId, transitionId),
        getTransitionProposalPreparation(db, transitionId),
      ]);
      const ledger: DraftActionLedger | undefined =
        preparation && JSON.parse(preparation.canonicalJson).ledger;
      if (!membership?.workspaceId || !ledger) return;
      const actions = ledger.actions ?? [];
      const sources = await listChangeSources(
        db,
        { projectId, workspaceId: membership.workspaceId },
        actions.map(({ actionId }) => actionId)
      );
      for (const [key, { place }] of values) {
        const last = [...actions]
          .reverse()
          .find(({ operations }) => operations.some((operation) => wrote(operation, place)));
        const source = last && sources.get(last.actionId);
        if (source) words.set(key, source);
      }
    })
  );
  return words;
}

const day = (at: string) =>
  new Date(at).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** "Budget › Total". A name that every value on the page starts with says nothing, so it is left out. */
function fieldNames(places: readonly FactPlace[]) {
  const root = places[0]?.[0];
  const shared = places.every((place) => place.length > 1 && place[0] === root);
  return (place: FactPlace) =>
    place
      .slice(shared ? 1 : 0)
      .map((key) => {
        if (/^\d+$/.test(key)) return String(Number(key) + 1);
        const words = key.replace(/_/g, ' ');
        return words.charAt(0).toUpperCase() + words.slice(1);
      })
      .join(' › ');
}

/**
 * Notes for a page. Readers outside the project learn the field, the day and that a person committed
 * it. Names, words and links are only for people in the project.
 */
export async function factNotes(
  db: AnyDB,
  input: {
    projectId: string;
    commit: string;
    places: readonly FactPlace[];
    /** The address of the repository. Set only for a reader who is in the project. */
    member?: { repositoryPath?: string };
    /** Where the YAML file has a value, when that is not where the version has it. */
    inFile?: (place: FactPlace) => FactPlace;
  }
): Promise<Map<string, FactNote>> {
  const origins = await factOrigins(db, input.projectId, input.commit, input.places);
  const { member } = input;
  const fieldName = fieldNames(input.places);
  const people = member
    ? new Map(
        (
          await findUserProfilesByIds(db, [
            ...new Set(
              [...origins.values()].flatMap(({ committedBy }) =>
                committedBy?.id.startsWith('user:') ? [committedBy.id.slice(5)] : []
              )
            ),
          ])
        )
          .map((user): [string, string] => [`user:${user.id}`, user.name ?? user.username])
          .concat(
            // A name from the T3X this project was imported from, not an account here.
            [...origins.values()].flatMap(({ committedBy }): [string, string][] =>
              committedBy?.id.startsWith('imported:')
                ? [[committedBy.id, `${committedBy.id.slice(9)} (imported)`]]
                : []
            )
          )
      )
    : new Map<string, string>();
  if (member) {
    // An AI app is named with the person it works for, as everywhere else in the project.
    const machines = [...origins.values()].flatMap(({ committedBy }) => {
      const [id, kind, keyId] = MACHINE_ACTOR.exec(committedBy?.id ?? '') ?? [];
      return id && kind && keyId ? [{ id, kind, keyId }] : [];
    });
    const keys = machines.length
      ? await listProjectMachineActors(db, input.projectId, [
          ...new Set(machines.map(({ keyId }) => keyId)),
        ])
      : [];
    for (const { id, kind, keyId } of machines) {
      const key = keys.find((entry) => entry.id === keyId && entry.kind === kind);
      if (key)
        people.set(id, key.delegator ? `${key.name} for @${key.delegator.username}` : key.name);
    }
  }
  const words = member ? await reportedWords(db, input.projectId, origins) : new Map();
  const linksTo = (place: FactPlace, origin?: FactOrigin) => {
    if (!member?.repositoryPath) return {};
    const line = new URLSearchParams({
      commit: input.commit,
      share: 'yaml',
      line: JSON.stringify(input.inFile?.(place) ?? place),
    });
    return {
      links: [
        ...(origin
          ? [
              {
                href: `${member.repositoryPath}/history?commit=${encodeURIComponent(origin.digest)}`,
                text: 'See the change',
              },
            ]
          : []),
        { href: `${member.repositoryPath}?${line}`, text: 'See in YAML' },
      ],
    };
  };
  return new Map(
    input.places.map((place): [string, FactNote] => {
      const key = factKey(place);
      const origin = origins.get(key);
      if (!origin)
        return [
          key,
          {
            lines: [fieldName(place), `In version ${input.commit.slice(7, 14)}`],
            ...linksTo(place),
          },
        ];
      const by = origin.committedBy;
      const who = (by && people.get(by.id)) ?? (by?.kind === 'human' ? 'a person' : null);
      const source: ChangeSource | undefined = words.get(key);
      const file = source?.file;
      const lines = [
        fieldName(place),
        who ? `Committed by ${who}, ${day(origin.at)}` : `Committed ${day(origin.at)}`,
        ...(file ? [`From ${file.name}${file.page ? `, page ${file.page}` : ''}`] : []),
      ];
      return [
        key,
        {
          lines,
          ...(source?.quote ? { quote: source.quote } : {}),
          ...linksTo(place, origin),
        },
      ];
    })
  );
}
