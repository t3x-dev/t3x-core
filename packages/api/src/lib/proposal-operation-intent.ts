import {
  applyNativeYOps,
  canonicalNativeYValue,
  generationValueAtPath,
  isYOpsStep,
  type NativeYOp,
  type NativeYValue,
  type ProposalGenerationDraftV1,
  parseNativeYOpsPath,
  readYOpsItemStep,
  readYOpsPlace,
  tidyYOpsStep,
  type YOpsStep,
  yopsFieldStep,
  yopsPathOfPlace,
  yopsStepPaths,
  yopsStepRelocation,
  yopsStepsBetween,
  yopsStepsFromOperations,
} from '@t3x-dev/core';

type Change = ProposalGenerationDraftV1['changes'][number];
type Mapping = Record<string, NativeYValue>;
type Fields = Record<string, unknown>;

const WORDS = ['set', 'add', 'remove', 'rename', 'move'] as const;
const PLACES = ['set', 'remove', 'rename', 'move', 'in', 'before', 'after'] as const;

function isMapping(value: unknown): value is Mapping {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function same(left: NativeYValue, right: NativeYValue) {
  return canonicalNativeYValue(left) === canonicalNativeYValue(right);
}

/** What one generated step does and where, with the paths that the schema layout uses. */
export interface GeneratedEdit {
  word: (typeof WORDS)[number];
  /** Where the step writes. An addition to a list has the path of that list. */
  paths: string[];
  /** The step adds an item to a list. */
  toList: boolean;
  /** The value that the step writes. Absent when it writes none, or when it could not be read. */
  value?: unknown;
}

export function readGeneratedEdit(operation: unknown): GeneratedEdit | undefined {
  if (!isMapping(operation)) return;
  // An addition whose value could not be read still names its place.
  const unread = typeof operation.in === 'string' && !WORDS.some((word) => word in operation);
  const step = unread ? { ...operation, add: null } : operation;
  if (!isYOpsStep(step)) return;
  const word = unread ? 'add' : WORDS.find((name) => Object.hasOwn(operation, name))!;
  const moved = 'move' in step ? yopsStepRelocation(step) : undefined;
  return {
    word,
    paths: moved
      ? [moved.from, moved.to].map(yopsPathOfPlace)
      : 'rename' in step
        ? [step.rename, yopsStepRelocation(step)?.to ?? step.rename].map(yopsPathOfPlace)
        : yopsStepPaths(step),
    toList: 'add' in step && step.name === undefined,
    ...(word === 'set' && 'to' in operation ? { value: operation.to } : {}),
    ...(word === 'add' && !unread ? { value: operation.add } : {}),
  };
}

/**
 * Models mix up set and add. A field that is not there yet is added, unless its name looks like a
 * typing mistake. Adding what is already there, with the same value, changes nothing. Anything
 * else is refused.
 */
function setOrAdd(step: YOpsStep, document: NativeYValue): YOpsStep {
  if ('add' in step) {
    if (step.name === undefined) return step;
    const place = `${step.in}/${yopsFieldStep(step.name)}`;
    const held = generationValueAtPath(document, yopsPathOfPlace(place));
    return held !== undefined && same(held, step.add) ? { set: place, to: step.add } : step;
  }
  if (!('set' in step) || Object.hasOwn(step, 'was')) return step;
  const at = step.set.lastIndexOf('/');
  const read = readYOpsPlace(step.set);
  const name = 'steps' in read ? read.steps.at(-1) : undefined;
  if (name === undefined || /^\d+$/.test(name) || readYOpsItemStep(name)) return step;
  const refused = applyNativeYOps(document, [step]);
  if (refused.ok || refused.error?.code !== 'NOT_FOUND') return step;
  if (refused.error.message.includes('Did you mean')) return step;
  const addition = { add: step.to, in: step.set.slice(0, at), name };
  return applyNativeYOps(document, [addition]).ok ? addition : step;
}

/**
 * The generated changes as the five words, each written for the document that the changes before
 * it left. What cannot be done stays as it is, so that the trial says what is wrong with it.
 */
export function changesInSteps(changes: Change[], before: NativeYValue): Change[] {
  let current = before;
  return changes.map((change) => {
    const operations = change.operations.flatMap((operation) => {
      const tidy = (isMapping(operation) ? tidyYOpsStep(operation) : operation) as NativeYOp;
      const given = isYOpsStep(tidy)
        ? setOrAdd(tidy, current)
        : (operation as unknown as NativeYOp);
      const written = yopsStepsFromOperations(current, [given]);
      if (!written.ok) return [given as unknown as Change['operations'][number]];
      current = written.document;
      return written.steps as unknown as Change['operations'];
    });
    // An operation that changes nothing has no steps, and its change says so later.
    return operations.length ? { ...change, operations } : change;
  });
}

/** The field that names every entry of a list without repeats, such as a container's name. */
function namingField(list: unknown): string | undefined {
  if (!Array.isArray(list)) return;
  return ['key', 'name'].find((field) => {
    const names = list.map((item) => (isMapping(item) ? item[field] : undefined));
    return (
      names.every((name) => typeof name === 'string' && name) && new Set(names).size === list.length
    );
  });
}

/** True when a list keeps an entry, so that its other entries can change one by one. */
function keepsEntry(before: NativeYValue[], after: NativeYValue[]) {
  const field = namingField(before);
  const name = (item: NativeYValue) =>
    field && isMapping(item) ? item[field]! : (item as NativeYValue);
  const names = new Set(after.map((item) => canonicalNativeYValue(name(item))));
  return before.some((item) => names.has(canonicalNativeYValue(name(item))));
}

/** The smallest steps between two values. A value that shares nothing is replaced whole. */
function valueSteps(place: string, before: NativeYValue, after: NativeYValue): YOpsStep[] {
  if (same(before, after)) return [];
  const scalar = before === null || typeof before !== 'object';
  const whole: YOpsStep[] = [{ set: place, to: after, ...(scalar && { was: before }) }];
  if (Array.isArray(before) && Array.isArray(after)) {
    if (!keepsEntry(before, after)) return whole;
    const itemKey = (list: string) =>
      namingField(generationValueAtPath(before, yopsPathOfPlace(list)) ?? before);
    return yopsStepsBetween(before, after, itemKey).map((step) => {
      const inside: Fields = { ...step };
      for (const word of PLACES)
        if (typeof inside[word] === 'string') inside[word] = place + inside[word];
      return inside as unknown as YOpsStep;
    });
  }
  if (!isMapping(before) || !isMapping(after)) return whole;
  let kept = false;
  const steps = [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap(
    (name): YOpsStep[] => {
      const child = `${place}/${yopsFieldStep(name)}`;
      if (!Object.hasOwn(after, name)) return [{ remove: child }];
      if (!Object.hasOwn(before, name)) return [{ add: after[name]!, in: place, name }];
      const inner = valueSteps(child, before[name]!, after[name]!);
      kept ||= !inner.some((step) => 'set' in step && step.set === child);
      return inner;
    }
  );
  return kept ? steps : whole;
}

/** Only text and containers say that a value moved. Equal numbers or flags can be a coincidence. */
function identifiable(value: NativeYValue | undefined) {
  if (typeof value === 'string') return value.trim().length > 0;
  return value !== null && typeof value === 'object' && Object.keys(value).length > 0;
}

/** Read a removed value that is added again somewhere else as one rename or move. */
function relocations(steps: YOpsStep[], document: NativeYValue): YOpsStep[] {
  let result = steps;
  for (const removal of steps) {
    if (!('remove' in removal)) continue;
    const from = removal.remove;
    const value = generationValueAtPath(document, yopsPathOfPlace(from));
    if (value === undefined || !identifiable(value)) continue;
    const targets = result.filter((step) => 'add' in step && same(step.add, value));
    const [target] = targets;
    if (targets.length !== 1 || !target || !('add' in target)) continue;
    const { add: _value, ...destination } = target;
    const at = from.lastIndexOf('/');
    const field = parseNativeYOpsPath(yopsPathOfPlace(from)).at(-1)?.type === 'key';
    const relocation: YOpsStep =
      field && target.name !== undefined && target.in === from.slice(0, at)
        ? { rename: from, to: target.name }
        : { move: from, ...destination };
    result = result.flatMap((step) =>
      step === target ? [relocation] : step === removal ? [] : [step]
    );
  }
  return result;
}

/**
 * Say each generated change with the step that matches it: add for a new entry, rename or move for
 * a value that only changed its place, and set for the exact field that changed. A change is
 * rewritten only when replay gives the identical document. Anything else stays as is.
 */
export function matchOperationsToChanges(changes: Change[], before: NativeYValue): Change[] {
  let current = before;
  return changes.map((change) => {
    const start = current;
    const exact: YOpsStep[] = [];
    let now = start;
    for (const operation of change.operations as unknown as NativeYOp[]) {
      if (!isYOpsStep(operation)) return change;
      // Fields live under slots. Tree nodes keep the steps that the layout rules ask for.
      const path = 'set' in operation ? yopsPathOfPlace(operation.set) : '';
      const held = /\/slots\/./.test(path) ? generationValueAtPath(now, path) : undefined;
      const narrowed =
        'set' in operation && held !== undefined && !Object.hasOwn(operation, 'was')
          ? valueSteps(operation.set, held as NativeYValue, operation.to)
          : [operation];
      exact.push(...narrowed);
      const applied = applyNativeYOps(now, [operation]);
      if (!applied.ok) return change;
      now = applied.doc;
    }
    current = now;
    const sourced = change.claimedOrigin === 'source_backed';
    // A quote supports the values it states. It cannot support a removal or a relocation.
    if (sourced && exact.every((step) => 'remove' in step)) return change;
    const operations = [...(sourced ? [] : [relocations(exact, start)]), exact].find(
      (candidate) => {
        const replay = applyNativeYOps(start, candidate);
        return candidate.length > 0 && replay.ok && same(replay.doc, current);
      }
    );
    return operations
      ? { ...change, operations: operations as unknown as Change['operations'] }
      : change;
  });
}
