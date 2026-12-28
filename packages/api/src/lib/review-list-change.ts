import { type DraftDocument, type DraftMove, simplestMoves } from '@t3x-dev/application';

const LARGEST = 24_000;
const TEXT = 240;

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** Stored values can come back with their keys in another order. */
function equal(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) && Array.isArray(right))
    return left.length === right.length && left.every((item, index) => equal(item, right[index]));
  if (!isObject(left) || !isObject(right)) return false;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && equal(left[key], right[key]))
  );
}

/** Sections in a list are matched by their unique key. */
function sectionKeys(value: unknown[]) {
  const keys = value.map((item) => (isObject(item) ? item.key : undefined));
  return keys.every((key) => typeof key === 'string') && new Set(keys).size === keys.length
    ? (keys as string[])
    : undefined;
}

/** Both sides are cut at the same place, just before the first difference. */
function shorten(before: string, after: string): [string, string] {
  if (before.length <= TEXT && after.length <= TEXT) return [before, after];
  let start = 0;
  while (start < before.length && before[start] === after[start]) start++;
  start = Math.max(0, start - 40);
  const cut = (text: string) =>
    (start ? '…' : '') + text.slice(start, start + TEXT) + (text.length > start + TEXT ? '…' : '');
  return [cut(before), cut(after)];
}

function shortenAll(value: unknown): unknown {
  if (typeof value === 'string') return value.length > TEXT ? `${value.slice(0, TEXT)}…` : value;
  if (Array.isArray(value)) return value.map(shortenAll);
  if (isObject(value))
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, shortenAll(item)]));
  return value;
}

function differing(before: unknown, after: unknown): [unknown, unknown] {
  if (typeof before === 'string' && typeof after === 'string') return shorten(before, after);
  if (Array.isArray(before) && Array.isArray(after)) {
    const left = sectionKeys(before);
    const right = sectionKeys(after);
    const kept = left?.filter((key) => right?.includes(key));
    const inOrder =
      kept &&
      equal(
        kept,
        right?.filter((key) => left?.includes(key))
      );
    if (!left || !right || !inOrder) return [shortenAll(before), shortenAll(after)];
    const next = new Map(right.map((key, index) => [key, after[index]]));
    const pairs = new Map(
      left.flatMap((key, index) =>
        next.has(key) && !equal(before[index], next.get(key))
          ? [[key, differing(before[index], next.get(key))] as const]
          : []
      )
    );
    return [
      left.flatMap((key, index) =>
        pairs.has(key) ? [pairs.get(key)![0]] : next.has(key) ? [] : [shortenAll(before[index])]
      ),
      right.flatMap((key, index) =>
        pairs.has(key) ? [pairs.get(key)![1]] : left.includes(key) ? [] : [shortenAll(after[index])]
      ),
    ];
  }
  if (!isObject(before) || !isObject(after)) return [shortenAll(before), shortenAll(after)];
  // A section keeps its key and title, because the reader names the change by them.
  const section = typeof after.key === 'string' && isObject(after.slots);
  const left: Fields = {};
  const right: Fields = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const had = Object.hasOwn(before, key);
    const has = Object.hasOwn(after, key);
    if (had && has && equal(before[key], after[key])) {
      const value = section && key === 'children' ? [] : after[key];
      if ((section && key === 'slots') || key === 'title')
        left[key] = right[key] = shortenAll(
          isObject(value) ? (typeof value.title === 'string' ? { title: value.title } : {}) : value
        );
      else if (section && (key === 'key' || key === 'children')) left[key] = right[key] = value;
      continue;
    }
    const [old, next] = had && has ? differing(before[key], after[key]) : [before[key], after[key]];
    if (had) left[key] = had && has ? old : shortenAll(old);
    if (has) right[key] = had && has ? next : shortenAll(next);
  }
  return [left, right];
}

/** The parts of a Draft that a list needs to name a change and show its value.
 * Nothing is returned for a very large change, so one review cannot slow the list. */
export function reviewListChange(
  base: unknown,
  draft: unknown,
  relocated?: readonly DraftMove[] | null
) {
  const [before, after] = differing(base, draft);
  const moves = relocated ? simplestMoves(base as DraftDocument, relocated) : [];
  const change = { before, after, ...(moves.length ? { moves } : {}) };
  return JSON.stringify(change).length > LARGEST ? null : change;
}
