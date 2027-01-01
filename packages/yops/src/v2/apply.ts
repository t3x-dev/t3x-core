import type { YValue } from '../types';
import {
  fill,
  isList,
  isSection,
  itemName,
  makeNode,
  type Node,
  type Tracked,
  toValue,
  track,
} from './node';
import { fieldStep, findPlace, type Place, readItemStep, readPlace } from './place';
import { copyValue, isFields, type Scalar, sameValue } from './value';

/** The five words. A change is a list of them, done in order: all of them, or none. */
export type Step =
  | { set: Place; to: YValue; was?: YValue }
  | { add: YValue; in: Place; name?: string; before?: Place; after?: Place }
  | { remove: Place; was?: YValue }
  | { rename: Place; to: Scalar }
  | { move: Place; in?: Place; name?: string; before?: Place; after?: Place };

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

/** The words and the fields that each one needs or may have. */
export const STEP_WORDS: Readonly<Record<string, { needs: string[]; may: string[] }>> = {
  set: { needs: ['to'], may: ['was'] },
  add: { needs: ['in'], may: ['name', 'before', 'after'] },
  remove: { needs: [], may: ['was'] },
  rename: { needs: ['to'], may: [] },
  move: { needs: [], may: ['in', 'name', 'before', 'after'] },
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

const clean = (value: unknown, label: string): YValue => {
  const copy = copyValue(value);
  if ('problem' in copy) throw new Refused('INVALID_VALUE', `"${label}": ${copy.problem}.`);
  return copy.value;
};

const shown = (place: unknown) => (place === '' ? 'the document' : String(place));

interface Spot {
  node: Node;
  path: (string | number)[];
  nodes: Node[];
}

function find({ root }: Tracked, place: unknown): Spot {
  const found = findPlace(root, place);
  if ('code' in found) throw new Refused(found.code, found.message);
  return { ...found, node: found.nodes.at(-1)! };
}

/** A field or an item with what holds it. The whole document has no name and no place. */
function findInside(document: Tracked, place: unknown, word: string) {
  const found = find(document, place);
  if (!found.path.length)
    throw new Refused('WRONG_KIND', `The whole document cannot be used with "${word}".`);
  return { ...found, parent: found.nodes.at(-2)!, key: found.path.at(-1)! };
}

function take(parent: Node, key: string | number) {
  if (isList(parent)) parent.content.splice(key as number, 1);
  else if (isSection(parent)) parent.content.delete(key as string);
}

/** The neighbour in a list, or nothing for the end. */
function neighbour(document: Tracked, step: Raw, container: Node) {
  const words = (['before', 'after'] as const).filter((word) => step[word] !== undefined);
  if (!words.length) return undefined;
  if (words.length > 1) throw new Refused('INVALID_STEP', 'Use "before" or "after", not both.');
  if (!isList(container))
    throw new Refused(
      'WRONG_KIND',
      `"${words[0]}" is for lists. The order of fields is not part of the document.`
    );
  const found = find(document, step[words[0]!]);
  if (found.nodes.at(-2) !== container)
    throw new Refused('INVALID_STEP', `"${words[0]}" must name an item of the same list.`);
  return { index: found.path.at(-1) as number, after: words[0] === 'after' };
}

/** Checks that a value fits here, and gives back what puts it there. */
function opening(container: Node, name: unknown, label: string) {
  if (isList(container)) {
    if (name !== undefined)
      throw new Refused('WRONG_KIND', 'An item of a list gets no "name". Leave it out.');
    const items = container.content;
    return (node: Node, index = items.length) => void items.splice(index, 0, node);
  }
  if (!isSection(container))
    throw new Refused('WRONG_KIND', `${label} is not a section or a list.`);
  if (typeof name !== 'string')
    throw new Refused('INVALID_STEP', `A field in ${label} needs a "name", as text.`);
  if (container.content.has(name))
    throw new Refused('ALREADY_EXISTS', `There is already a "${name}" in ${label}.`);
  return (node: Node) => void container.content.set(name, node);
}

function checkWas(step: Raw, node: Node) {
  if (!Object.hasOwn(step, 'was')) return;
  if (!sameValue(clean(step.was, 'was'), toValue(node)))
    throw new Refused('WAS_DIFFERENT', 'The value is not the one in "was". Somebody changed it.');
}

function add(document: Tracked, step: Raw) {
  const { node: container } = find(document, step.in);
  const beside = neighbour(document, step, container);
  const put = opening(container, step.name, shown(step.in));
  const last = isList(container) ? container.content.length : fieldStep(String(step.name));
  const node = makeNode(document, clean(step.add, 'add'), `${step.in}/${last}`);
  put(node, beside && beside.index + Number(beside.after));
}

function rename(document: Tracked, step: Raw) {
  const { parent, key, node } = findInside(document, step.rename, 'rename');
  const to = clean(step.to, 'to');
  if (isSection(parent)) {
    if (typeof to !== 'string')
      throw new Refused('INVALID_VALUE', 'The new name of a field must be text.');
    if (to === key) return;
    if (parent.content.has(to))
      throw new Refused(
        'ALREADY_EXISTS',
        `There is already a "${to}" beside it. To exchange two names, give one a temporary name first.`
      );
    // The field keeps its position for people who read the file.
    parent.content = new Map(
      [...parent.content].map(([name, child]) => [name === key ? to : name, child])
    );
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
  const field = name.field ?? undefined;
  const items = parent.content as Node[];
  if (items.some((item) => item !== node && itemName(item, field) === to))
    throw new Refused(
      'ALREADY_EXISTS',
      `The list already has an item "${to}". To exchange two names, give one a temporary name first.`
    );
  const named = field === undefined ? node : (node.content as Map<string, Node>).get(field)!;
  named.content = to;
}

function move(document: Tracked, step: Raw) {
  const { node, parent, key } = findInside(document, step.move, 'move');
  const target = step.in === undefined ? undefined : find(document, step.in);
  if (target?.nodes.includes(node))
    throw new Refused('INSIDE_ITSELF', `${shown(step.move)} cannot be moved into itself.`);
  const container = target?.node ?? parent;
  const beside = neighbour(document, step, container);
  if (container !== parent) {
    const name = step.name ?? (isSection(container) && isSection(parent) ? key : undefined);
    const put = opening(container, name, shown(step.in));
    take(parent, key);
    put(node, beside && beside.index + Number(beside.after));
    return;
  }
  if (!isList(parent)) {
    if (step.in !== undefined && (step.name === undefined || step.name === key)) return;
    throw new Refused(
      'INVALID_STEP',
      'Say where it goes with "in". For a new name in the same section, use "rename".'
    );
  }
  if (step.in === undefined && !beside)
    throw new Refused('INVALID_STEP', 'Say where it goes with "in", "before" or "after".');
  if (beside?.index === key)
    throw new Refused('INVALID_STEP', 'An item cannot be moved next to itself.');
  const put = opening(parent, step.name, shown(step.in));
  take(parent, key);
  put(node, beside && beside.index + Number(beside.after) - Number(beside.index > (key as number)));
}

/** The word of a step, when it has exactly the fields that the word needs. */
function readStep(step: unknown) {
  if (!isFields(step)) throw new Refused('INVALID_STEP', 'A step must be one word with its place.');
  const raw = step as Raw;
  const words = Object.keys(raw).filter((name) => Object.hasOwn(STEP_WORDS, name));
  if (words.length !== 1)
    throw new Refused(
      'INVALID_STEP',
      `A step needs exactly one of: ${Object.keys(STEP_WORDS).join(', ')}.`
    );
  const word = words[0]!;
  const { needs, may } = STEP_WORDS[word]!;
  const missing = needs.find((name) => raw[name] === undefined);
  if (missing) throw new Refused('INVALID_STEP', `"${word}" needs "${missing}".`);
  const unknown = Object.keys(raw).find(
    (n) => n !== word && !needs.includes(n) && !may.includes(n)
  );
  if (unknown !== undefined)
    throw new Refused('INVALID_STEP', `"${word}" does not know "${unknown}".`);
  return { word, raw };
}

/** What is wrong with a step that no document can correct, such as a missing field. */
export function stepProblem(step: unknown): { code: StepErrorCode; message: string } | undefined {
  try {
    const { word, raw } = readStep(step);
    for (const name of [word === 'add' ? 'in' : word, 'in', 'before', 'after']) {
      const read = raw[name] === undefined ? undefined : readPlace(raw[name]);
      if (read && 'code' in read) return read;
    }
    for (const name of ['to', 'was', 'add']) if (Object.hasOwn(raw, name)) clean(raw[name], name);
    if (raw.name !== undefined && typeof raw.name !== 'string')
      return { code: 'INVALID_STEP', message: 'A "name" must be text.' };
    return undefined;
  } catch (error) {
    if (error instanceof Refused) return { code: error.code, message: error.message };
    throw error;
  }
}

function doStep(document: Tracked, step: unknown) {
  const { word, raw } = readStep(step);
  switch (word) {
    case 'set': {
      const { node } = find(document, raw.set);
      checkWas(raw, node);
      fill(document, node, clean(raw.to, 'to'), raw.set as Place);
      return;
    }
    case 'add':
      return add(document, raw);
    case 'remove': {
      const { parent, key, node } = findInside(document, raw.remove, 'remove');
      checkWas(raw, node);
      take(parent, key);
      return;
    }
    case 'rename':
      return rename(document, raw);
    default:
      return move(document, raw);
  }
}

/** Does the steps on a tracked document, in place. After an error the document must not be used. */
export function runSteps(document: Tracked, steps: readonly unknown[]): StepError | undefined {
  if (!Array.isArray(steps)) return { code: 'INVALID_STEP', message: 'The steps must be a list.' };
  for (const [step, value] of steps.entries()) {
    try {
      doStep(document, value);
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      return { code: error.code, step, message: error.message };
    }
  }
  return undefined;
}

/** Repeats the steps on a copy. The same document and steps always give the same answer. */
export function applySteps(document: unknown, steps: readonly unknown[]): StepsResult {
  const refused = (code: StepErrorCode, message: string): StepsResult => ({
    ok: false,
    error: { code, message },
  });
  const copy = copyValue(document);
  if ('problem' in copy) return refused('INVALID_VALUE', `The document: ${copy.problem}.`);
  const tracked = track(copy.value);
  const error = runSteps(tracked, steps);
  if (error) return { ok: false, error };
  // Steps can nest a document deeper than any single value.
  const result = copyValue(toValue(tracked.root));
  return 'problem' in result
    ? refused('INVALID_VALUE', `The result: ${result.problem}.`)
    : { ok: true, document: result.value };
}
