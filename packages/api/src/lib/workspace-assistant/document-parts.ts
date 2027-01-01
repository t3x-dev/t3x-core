import type { DraftDocument } from '@t3x-dev/application';
import { resolveNativeYOpsPath } from '@t3x-dev/core';

/** What one tool result may hold, in characters of JSON. */
export const RESULT_CHARS = 16_000;
const SHORT = 200;
const PREVIEW = 80;
const MAX_MATCHES = 20;

type Branch = Exclude<DraftDocument, string | number | boolean | null>;
const size = (value: unknown) => JSON.stringify(value).length;
const isBranch = (value: DraftDocument): value is Branch =>
  value !== null && typeof value === 'object';

function keySegment(key: string) {
  return key === '' || key.includes('/') || /^["[]/.test(key)
    ? `"${key.replace(/[\\"]/g, '\\$&')}"`
    : key;
}

/** The parts directly inside a value, each with a path that reads back exactly that part. */
function partsOf(value: Branch, path: string): Array<{ path: string; value: DraftDocument }> {
  const at = (segment: string) => (path ? `${path}/${segment}` : segment);
  if (!Array.isArray(value))
    return Object.entries(value).map(([key, part]) => ({ path: at(keySegment(key)), value: part }));
  const keyOf = (item: DraftDocument) =>
    isBranch(item) && !Array.isArray(item) && typeof item.key === 'string' ? item.key : undefined;
  const uses = new Map<string, number>();
  for (const item of value) {
    const key = keyOf(item);
    if (key !== undefined) uses.set(key, (uses.get(key) ?? 0) + 1);
  }
  return value.map((item, index) => {
    const key = keyOf(item);
    const named = key && uses.get(key) === 1 && !/[\]/]/.test(key);
    return { path: at(named ? `[key=${key}]` : `[${index}]`), value: item };
  });
}

/** The first words inside a part, so that it can be recognized without opening it. */
function firstWords(value: DraftDocument): string | undefined {
  if (typeof value === 'string') return value.trim() ? value.slice(0, PREVIEW) : undefined;
  if (!isBranch(value)) return;
  for (const [key, part] of Object.entries(value)) {
    // The key of an item is already in its path.
    const words = key === 'key' ? undefined : firstWords(part);
    if (words) return words;
  }
}

function describe(path: string, value: DraftDocument) {
  const characters = size(value);
  if (characters <= SHORT) return { path, value };
  const begins = firstWords(value);
  return {
    path,
    characters,
    ...(isBranch(value) ? { parts: Object.keys(value).length } : {}),
    ...(begins ? { begins } : {}),
  };
}

/**
 * A map of a value that is too large to show: every part is there as its value or, when it is
 * long, as its path, size and first words. Larger parts open level by level while there is room.
 */
export function outlineDocument(value: DraftDocument, path = '', budget = RESULT_CHARS) {
  type Entry = { path: string; value: DraftDocument; shown: unknown };
  const entry = (part: { path: string; value: DraftDocument }): Entry => ({
    ...part,
    shown: describe(part.path, part.value),
  });
  const cost = (entries: Entry[]) =>
    entries.reduce((total, { shown }) => total + size(shown) + 1, 0);
  let entries = [entry({ path, value })];
  let used = cost(entries);
  for (let open = true; open; ) {
    open = false;
    entries = entries.flatMap((current) => {
      if (!isBranch(current.value) || size(current.value) <= SHORT) return [current];
      const inside = partsOf(current.value, current.path).map(entry);
      const next = used - cost([current]) + cost(inside);
      if (next > budget) return [current];
      used = next;
      open = true;
      return inside;
    });
  }
  return entries.map(({ shown }) => shown);
}

/**
 * Read one part of a document. A part that is too large comes back as something to continue from:
 * the next stretch of a long text, or an outline of a list or mapping. Never as a dead end.
 */
export function readPart(
  document: DraftDocument,
  path: string,
  from = 0,
  budget = RESULT_CHARS - 2_000
) {
  const value = path === '' ? document : resolveNativeYOpsPath(document, path);
  if (value === undefined) return { path, missing: true };
  if (from === 0 && size(value) <= budget) return { path, value };
  if (typeof value === 'string') {
    let end = Math.min(value.length, from + budget);
    while (end > from && size(value.slice(from, end)) > budget)
      end = from + Math.floor((end - from) * 0.8);
    return {
      path,
      partial: true,
      text: value.slice(from, end),
      start: from,
      end,
      characters: value.length,
      ...(end < value.length ? { nextFrom: end } : {}),
    };
  }
  if (!isBranch(value)) return { path, value };
  const whole = { path, partial: true, parts: Object.keys(value).length, characters: size(value) };
  const guide = 'Long parts show only their path, size and first words. Read one by its path.';
  if (from === 0) {
    const outline = outlineDocument(value, path, budget);
    if (outline.length > 1) return { ...whole, outline, guide };
  }
  // Even the direct parts do not fit in one outline, so list them page by page.
  const outline: unknown[] = [];
  let used = 0;
  let next = from;
  for (const part of partsOf(value, path).slice(from)) {
    const shown = describe(part.path, part.value);
    used += size(shown) + 1;
    if (used > budget && outline.length) break;
    outline.push(shown);
    next++;
  }
  return { ...whole, outline, guide, ...(next < whole.parts ? { nextFrom: next } : {}) };
}

/** Find words in the keys and values of a document, with the path that holds each match. */
export function searchDocument(document: DraftDocument, query: string, from = 0) {
  const wanted = query.trim().toLowerCase();
  const matches: Array<{ path: string; text: string }> = [];
  let found = 0;
  let used = 0;
  let full = false;
  const visit = (value: DraftDocument, path: string) => {
    if (isBranch(value)) {
      for (const part of partsOf(value, path)) {
        const name = part.path.slice(path.length);
        if (isBranch(part.value) && name.toLowerCase().includes(wanted))
          add(part.path, firstWords(part.value) ?? '');
        visit(part.value, part.path);
      }
      return;
    }
    const text = String(value);
    const index = text.toLowerCase().indexOf(wanted);
    if (index >= 0) add(path, text.slice(Math.max(0, index - 80), index + wanted.length + 160));
  };
  const add = (path: string, text: string) => {
    if (found++ < from || full) return;
    used += size({ path, text });
    full = matches.length === MAX_MATCHES || (matches.length > 0 && used > RESULT_CHARS - 2_000);
    if (!full) matches.push({ path, text });
  };
  if (wanted) visit(document, '');
  const end = from + matches.length;
  return { matches, total: found, ...(end < found ? { nextFrom: end } : {}) };
}

/** Every value that differs, by its path. Items of a list are matched by their key, as people do. */
export function documentChanges(
  before: DraftDocument,
  after: DraftDocument,
  from = 0,
  budget = RESULT_CHARS - 2_000
) {
  const changes: Array<{ path: string; before?: unknown; after?: unknown }> = [];
  const shown = (path: string, value: DraftDocument) => {
    const part = describe(path, value);
    return 'value' in part ? part.value : { characters: part.characters, begins: part.begins };
  };
  let total = 0;
  let used = 0;
  let full = false;
  const add = (path: string, old?: DraftDocument, next?: DraftDocument) => {
    if (total++ < from || full) return;
    const change = {
      path,
      ...(old === undefined ? {} : { before: shown(path, old) }),
      ...(next === undefined ? {} : { after: shown(path, next) }),
    };
    used += size(change);
    full = used > budget && changes.length > 0;
    if (!full) changes.push(change);
  };
  const inside = (value: DraftDocument | undefined, path: string) =>
    new Map(
      value !== undefined && isBranch(value)
        ? partsOf(value, path).map((part) => [part.path, part.value])
        : []
    );
  const visit = (path: string, old?: DraftDocument, next?: DraftDocument) => {
    if (old === next) return;
    const both = old !== undefined && next !== undefined;
    const only = old ?? next;
    const split = both
      ? isBranch(old) && isBranch(next) && Array.isArray(old) === Array.isArray(next)
      : // A short new or removed part reads best as a whole. A long one opens into what it holds.
        only !== undefined && isBranch(only) && size(only) > SHORT;
    if (!split) return add(path, old, next);
    const olds = inside(old, path);
    const nexts = inside(next, path);
    for (const [at, value] of nexts) visit(at, olds.get(at), value);
    for (const [at, value] of olds) if (!nexts.has(at)) visit(at, value);
  };
  visit('', before, after);
  const end = from + changes.length;
  return { changes, total, ...(end < total ? { nextFrom: end } : {}) };
}
