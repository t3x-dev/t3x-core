import type { YValue } from '../types';
import { type Found, findPlace, nameOfItem, type Place, readItemStep, readPlace } from './place';
import {
  copyValue,
  type Fields,
  hasField,
  isFields,
  type Scalar,
  sameValue,
  setField,
} from './value';

/** The six words. A change is a list of them, done in order: all of them, or none. */
export type Step =
  | { set: Place; to: YValue; was?: YValue }
  | { add: YValue; in: Place; name?: string; before?: Place; after?: Place }
  | { remove: Place; was?: YValue }
  | { rename: Place; to: Scalar }
  | { move: Place; in?: Place; name?: string; before?: Place; after?: Place }
  | { swap: Place; with: Place };

export const STEP_ERRORS = [
  'INVALID_STEP',
  'INVALID_PLACE',
  'INVALID_VALUE',
  'NOT_FOUND',
  'NOT_UNIQUE',
  'ALREADY_EXISTS',
  'WRONG_KIND',
  'WAS_DIFFERENT',
  'INSIDE_ITSELF',
] as const;
export type StepErrorCode = (typeof STEP_ERRORS)[number];

export interface StepError {
  code: StepErrorCode;
  /** The number of the step that failed, from 0. Missing when the document itself is refused. */
  step?: number;
  message: string;
}

export type StepsResult = { ok: true; document: YValue } | { ok: false; error: StepError };

const WORDS: Record<string, { needs: string[]; may: string[] }> = {
  set: { needs: ['to'], may: ['was'] },
  add: { needs: ['in'], may: ['name', 'before', 'after'] },
  remove: { needs: [], may: ['was'] },
  rename: { needs: ['to'], may: [] },
  move: { needs: [], may: ['in', 'name', 'before', 'after'] },
  swap: { needs: ['with'], may: [] },
};

class Refused extends Error {
  constructor(
    readonly code: StepErrorCode,
    message: string
  ) {
    super(message);
  }
}

type Raw = Record<string, unknown>;
type Path = Found['path'];

const clean = (value: unknown, label: string): YValue => {
  const copy = copyValue(value);
  if ('problem' in copy) throw new Refused('INVALID_VALUE', `"${label}": ${copy.problem}.`);
  return copy.value;
};

function find(document: YValue, place: unknown): Found {
  const found = findPlace(document, place);
  if ('code' in found) throw new Refused(found.code, found.message);
  return found;
}

const at = (document: YValue, path: Path): YValue =>
  path.reduce<YValue>((value, step) => (value as Fields)[step as string]!, document);

/** The field or the item itself. The whole document has no name and no place. */
function findInside(document: YValue, place: unknown, word: string) {
  const found = find(document, place);
  if (!found.path.length)
    throw new Refused('WRONG_KIND', `The whole document cannot be used with "${word}".`);
  return {
    ...found,
    parent: at(document, found.path.slice(0, -1)) as Fields | YValue[],
    key: found.path.at(-1)!,
  };
}

const within = (inner: Path, outer: Path) => outer.every((step, index) => step === inner[index]);

function write(parent: Fields | YValue[], key: string | number, value: YValue) {
  if (Array.isArray(parent)) parent[key as number] = value;
  else setField(parent, key as string, value);
}

function take(parent: Fields | YValue[], key: string | number) {
  if (Array.isArray(parent)) parent.splice(key as number, 1);
  else delete parent[key as string];
}

/** The neighbour in a list, or nothing for the end. */
function neighbour(document: YValue, step: Raw, container: Found) {
  const words = (['before', 'after'] as const).filter((word) => step[word] !== undefined);
  if (!words.length) return undefined;
  if (words.length > 1) throw new Refused('INVALID_STEP', 'Use "before" or "after", not both.');
  if (!Array.isArray(container.value))
    throw new Refused(
      'WRONG_KIND',
      `"${words[0]}" is for lists. The order of fields is not part of the document.`
    );
  const found = find(document, step[words[0]!]);
  if (found.path.length !== container.path.length + 1 || !within(found.path, container.path))
    throw new Refused('INVALID_STEP', `"${words[0]}" must name an item of the same list.`);
  return { index: found.path.at(-1) as number, after: words[0] === 'after' };
}

/** Puts a value into a section under a free name, or into a list. */
function put(
  container: YValue,
  value: YValue,
  name: unknown,
  index: number | undefined,
  label: string
) {
  if (Array.isArray(container)) {
    if (name !== undefined)
      throw new Refused('WRONG_KIND', 'An item of a list gets no "name". Leave it out.');
    container.splice(index ?? container.length, 0, value);
    return;
  }
  if (!isFields(container)) throw new Refused('WRONG_KIND', `${label} is not a section or a list.`);
  if (typeof name !== 'string')
    throw new Refused('INVALID_STEP', `A field in ${label} needs a "name", as text.`);
  if (hasField(container, name))
    throw new Refused('ALREADY_EXISTS', `There is already a "${name}" in ${label}.`);
  setField(container, name, value);
}

function checkWas(step: Raw, value: YValue) {
  if (!Object.hasOwn(step, 'was')) return;
  if (!sameValue(clean(step.was, 'was'), value))
    throw new Refused('WAS_DIFFERENT', 'The value is not the one in "was". Somebody changed it.');
}

const shown = (place: unknown) => (place === '' ? 'the document' : String(place));

function rename(document: YValue, step: Raw) {
  const { parent, key, value } = findInside(document, step.rename, 'rename');
  const to = clean(step.to, 'to');
  if (!Array.isArray(parent)) {
    if (typeof to !== 'string')
      throw new Refused('INVALID_VALUE', 'The new name of a field must be text.');
    if (to === key) return;
    if (hasField(parent, to))
      throw new Refused('ALREADY_EXISTS', `There is already a "${to}" beside it.`);
    // The field keeps its position for people who read the file.
    const fields = Object.entries(parent);
    for (const [name] of fields) delete parent[name];
    for (const [name, item] of fields) setField(parent, name === key ? to : name, item);
    return;
  }
  const read = readPlace(step.rename);
  const name = 'steps' in read ? readItemStep(read.steps.at(-1)!) : undefined;
  if (!name)
    throw new Refused(
      'INVALID_STEP',
      'To rename an item, write its name in the place, such as [date=2027-04-10].'
    );
  if (typeof to === 'object' && to !== null)
    throw new Refused('INVALID_VALUE', 'The new name of an item must be a single value.');
  if (parent.some((item, index) => index !== key && nameOfItem(item, name.field) === to))
    throw new Refused('ALREADY_EXISTS', `The list already has an item with the name "${to}".`);
  if (name.field === null) parent[key as number] = to;
  else setField(value as Fields, name.field, to);
}

function move(document: YValue, step: Raw) {
  const source = findInside(document, step.move, 'move');
  const parentPath = source.path.slice(0, -1);
  const container =
    step.in === undefined
      ? { path: parentPath, value: source.parent as YValue }
      : find(document, step.in);
  if (within(container.path, source.path))
    throw new Refused('INSIDE_ITSELF', `${shown(step.move)} cannot be moved into itself.`);
  const beside = neighbour(document, step, container);
  const same = container.value === source.parent;
  if (same && !Array.isArray(source.parent)) {
    if (step.in !== undefined && (step.name === undefined || step.name === source.key)) return;
    throw new Refused(
      'INVALID_STEP',
      'Say where it goes with "in". For a new name in the same section, use "rename".'
    );
  }
  if (same && !beside && step.in === undefined)
    throw new Refused('INVALID_STEP', 'Say where it goes with "in", "before" or "after".');
  if (same && beside?.index === source.key)
    throw new Refused('INVALID_STEP', 'An item cannot be moved next to itself.');
  let index = beside && beside.index + Number(beside.after);
  if (same && index !== undefined && index > (source.key as number)) index--;
  const name =
    step.name ??
    (Array.isArray(source.parent) || Array.isArray(container.value) ? undefined : source.key);
  // The new place is checked first, and a list is shortened before the item is put back.
  if (same) take(source.parent, source.key);
  put(container.value, source.value, name, index, shown(step.in));
  if (!same) take(source.parent, source.key);
}

function swap(document: YValue, step: Raw) {
  const left = findInside(document, step.swap, 'swap');
  const right = findInside(document, step.with, 'swap');
  if (left.path.length === right.path.length && within(left.path, right.path)) return;
  if (within(left.path, right.path) || within(right.path, left.path))
    throw new Refused(
      'INSIDE_ITSELF',
      'One of them is inside the other, so they cannot be swapped.'
    );
  write(left.parent, left.key, right.value);
  write(right.parent, right.key, left.value);
}

/** Does one step on a document that may be changed, and returns the document. */
function doStep(document: YValue, step: unknown): YValue {
  if (!isFields(step)) throw new Refused('INVALID_STEP', 'A step must be one word with its place.');
  const raw = step as Raw;
  const words = Object.keys(raw).filter((name) => Object.hasOwn(WORDS, name));
  if (words.length !== 1)
    throw new Refused(
      'INVALID_STEP',
      `A step needs exactly one of: ${Object.keys(WORDS).join(', ')}.`
    );
  const word = words[0]!;
  const { needs, may } = WORDS[word]!;
  const missing = needs.find((name) => raw[name] === undefined);
  if (missing) throw new Refused('INVALID_STEP', `"${word}" needs "${missing}".`);
  const unknown = Object.keys(raw).find(
    (n) => n !== word && !needs.includes(n) && !may.includes(n)
  );
  if (unknown !== undefined)
    throw new Refused('INVALID_STEP', `"${word}" does not know "${unknown}".`);

  switch (word) {
    case 'set': {
      const { path, value } = find(document, raw.set);
      checkWas(raw, value);
      const to = clean(raw.to, 'to');
      if (!path.length) return to;
      write(at(document, path.slice(0, -1)) as Fields, path.at(-1)!, to);
      return document;
    }
    case 'add': {
      const container = find(document, raw.in);
      const beside = neighbour(document, raw, container);
      const index = beside && beside.index + Number(beside.after);
      put(container.value, clean(raw.add, 'add'), raw.name, index, shown(raw.in));
      return document;
    }
    case 'remove': {
      const { parent, key, value } = findInside(document, raw.remove, 'remove');
      checkWas(raw, value);
      take(parent, key);
      return document;
    }
    case 'rename':
      rename(document, raw);
      return document;
    case 'move':
      move(document, raw);
      return document;
    default:
      swap(document, raw);
      return document;
  }
}

/** Repeats the steps on a copy. The same document and steps always give the same answer. */
export function applySteps(document: unknown, steps: readonly unknown[]): StepsResult {
  const copy = copyValue(document);
  if ('problem' in copy)
    return {
      ok: false,
      error: { code: 'INVALID_VALUE', message: `The document: ${copy.problem}.` },
    };
  if (!Array.isArray(steps))
    return { ok: false, error: { code: 'INVALID_STEP', message: 'The steps must be a list.' } };
  let result = copy.value;
  for (const [step, value] of steps.entries()) {
    try {
      result = doStep(result, value);
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      return { ok: false, error: { code: error.code, step, message: error.message } };
    }
  }
  // Steps can nest a document deeper than any single value.
  const checked = copyValue(result);
  return 'problem' in checked
    ? {
        ok: false,
        error: { code: 'INVALID_VALUE', message: `The result: ${checked.problem}.` },
      }
    : { ok: true, document: checked.value };
}
