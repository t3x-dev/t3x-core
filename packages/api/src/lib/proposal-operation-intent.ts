import {
  type NativeYOp as AnyYOp,
  applyNativeYOps,
  canonicalNativeYValue,
  generationValueAtPath,
  type NativeYValue,
  type ProposalGenerationDraftV1,
  parseNativeYOpsPath,
  type YOpsStep,
  yopsStepsFromOperations,
} from '@t3x-dev/core';

/** The model still writes the operations of version 1. */
type NativeYOp = Exclude<AnyYOp, YOpsStep>;
type Change = ProposalGenerationDraftV1['changes'][number];
type Mapping = Record<string, NativeYValue>;

function isMapping(value: unknown): value is Mapping {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function same(left: NativeYValue, right: NativeYValue) {
  return canonicalNativeYValue(left) === canonicalNativeYValue(right);
}

function segment(key: string) {
  return !key || /[/[\]="\\]/.test(key) ? JSON.stringify(key) : key;
}

/** The field that names every entry of both lists without repeats, such as a container's name. */
function identity(before: NativeYValue[], after: NativeYValue[]) {
  return ['key', 'name'].find((field) =>
    [before, after].every((list) => {
      const names = list.map((item) => (isMapping(item) ? item[field] : undefined));
      return (
        names.every((name) => typeof name === 'string' && name) &&
        new Set(names).size === list.length
      );
    })
  );
}

/** Positions in `before` of the entries that `after` keeps, or null when any of them moved. */
function keptPositions(before: string[], after: string[]) {
  const kept: number[] = [];
  for (const item of after) {
    const next = before.indexOf(item, (kept.at(-1) ?? -1) + 1);
    if (next < 0) break;
    kept.push(next);
  }
  const added = after.slice(kept.length);
  return added.some((item) => before.includes(item)) ? null : { kept, added: added.length };
}

/** The edits that turn one list into another, or null when only the whole list says it. */
function listEdits(path: string, before: NativeYValue[], after: NativeYValue[]) {
  const field = identity(before, after);
  const name = (item: NativeYValue) =>
    field ? String((item as Mapping)[field]) : canonicalNativeYValue(item);
  const match = keptPositions(before.map(name), after.map(name));
  // Without names, an entry that left while another arrived is more likely one that was edited.
  const edited = !field && match && match.added > 0 && match.kept.length < before.length;
  if (match?.kept.length && !edited) {
    const at = (index: number) =>
      `${path}/[${field ? `${field}=${segment(name(before[index]!))}` : index}]`;
    const removed = before.map((_, index) => index).filter((index) => !match.kept.includes(index));
    const operations: NativeYOp[] = [];
    if (field)
      match.kept.forEach((index, position) => {
        operations.push(...valueEdits(at(index), before[index]!, after[position]!));
      });
    // From the end, so that earlier positions stay correct.
    for (const index of removed.reverse()) operations.push({ drop: { path: at(index) } });
    for (const value of after.slice(match.kept.length))
      operations.push({ append: { path, value } });
    return operations;
  }
  // Without names, entries pair by position only when the edit leaves others in place.
  const stays = before.some((item, index) => index < after.length && same(item, after[index]!));
  if (field || before.length !== after.length || !stays) return null;
  const sorted = (list: NativeYValue[]) => list.map(canonicalNativeYValue).sort().join('\n');
  if (sorted(before) === sorted(after)) return null;
  return before.flatMap((item, index) => valueEdits(`${path}/[${index}]`, item, after[index]!));
}

/** The smallest edits between two values. A value that shares nothing is replaced whole. */
function valueEdits(path: string, before: NativeYValue, after: NativeYValue): NativeYOp[] {
  if (same(before, after)) return [];
  const whole: NativeYOp[] = [{ set: { path, value: after } }];
  if (Array.isArray(before) && Array.isArray(after)) return listEdits(path, before, after) ?? whole;
  if (!isMapping(before) || !isMapping(after)) return whole;
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const operations = keys.flatMap((key): NativeYOp[] => {
    const child = `${path}/${segment(key)}`;
    if (!Object.hasOwn(after, key)) return [{ unset: { path: child } }];
    if (!Object.hasOwn(before, key)) return [{ set: { path: child, value: after[key]! } }];
    return valueEdits(child, before[key]!, after[key]!);
  });
  const replaced = keys.every(
    (key) =>
      !Object.hasOwn(before, key) ||
      !Object.hasOwn(after, key) ||
      operations.some((op) => 'set' in op && op.set.path === `${path}/${segment(key)}`)
  );
  return replaced ? whole : operations;
}

/** Only text and containers say that a value moved. Equal numbers or flags can be a coincidence. */
function identifiable(value: NativeYValue | undefined) {
  if (typeof value === 'string') return value.trim().length > 0;
  return value !== null && typeof value === 'object' && Object.keys(value).length > 0;
}

/** Read a removed value that is set again somewhere else as one rename or move. */
function relocations(operations: NativeYOp[], doc: NativeYValue): NativeYOp[] {
  let result = operations;
  for (const removal of operations) {
    const from =
      'unset' in removal ? removal.unset.path : 'drop' in removal ? removal.drop.path : '';
    const value = from ? generationValueAtPath(doc, from) : undefined;
    if (value === undefined || !identifiable(value)) continue;
    const targets = result.filter((op) => 'set' in op && same(op.set.value, value));
    const [target] = targets;
    if (targets.length !== 1 || !target || !('set' in target)) continue;
    const to = target.set.path;
    if (generationValueAtPath(doc, to) !== undefined) continue;
    const [source, destination] = [from, to].map(parseNativeYOpsPath);
    const [oldKey, newKey] = [source!.at(-1), destination!.at(-1)];
    const siblings =
      JSON.stringify(source!.slice(0, -1)) === JSON.stringify(destination!.slice(0, -1));
    const relocation: NativeYOp =
      siblings && oldKey?.type === 'key' && newKey?.type === 'key'
        ? { rename: { path: from, to: newKey.value } }
        : { move: { from, to } };
    result = result.flatMap((op) => (op === target ? [relocation] : op === removal ? [] : [op]));
  }
  return result;
}

function only(operations: NativeYOp[], names: string[]) {
  return operations.every((op) => names.includes(Object.keys(op)[0]!));
}

/** The changes as the five words, each written for the document that the changes before it left. */
export function changesInSteps(changes: Change[], before: NativeYValue): Change[] {
  let current = before;
  return changes.map((change) => {
    const written = yopsStepsFromOperations(current, change.operations as unknown as AnyYOp[]);
    if (!written.ok) return change;
    current = written.document;
    return { ...change, operations: written.steps as unknown as Change['operations'] };
  });
}

/**
 * Say each generated change with the operation that matches it: append for an added entry, drop for
 * a removed one, rename or move for a relocated value, and set for the exact field that changed.
 * A change is rewritten only when replay gives the identical document. Anything else stays as is.
 */
export function matchOperationsToChanges(changes: Change[], before: NativeYValue): Change[] {
  let current = before;
  return changes.map((change) => {
    const start = current;
    const original = change.operations as unknown as NativeYOp[];
    const exact: NativeYOp[] = [];
    let step = start;
    for (const operation of original) {
      // Fields live under slots. Tree nodes keep the operations the layout rules ask for.
      const path = 'set' in operation ? operation.set.path : '';
      const held = /\/slots\/./.test(path) ? generationValueAtPath(step, path) : undefined;
      exact.push(
        ...('set' in operation && held !== undefined
          ? valueEdits(path, held as NativeYValue, operation.set.value)
          : [operation])
      );
      const applied = applyNativeYOps(step, [operation]);
      if (!applied.ok) return change;
      step = applied.doc;
    }
    current = step;
    const sourced = change.claimedOrigin === 'source_backed';
    // A quote supports the values it states. It cannot support a removal or a relocation.
    if (sourced && only(exact, ['unset', 'drop'])) return change;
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
