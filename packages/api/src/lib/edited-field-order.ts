import {
  type DraftDocument,
  type DraftYOp,
  operationPaths,
  placeDraftOperations,
  writtenDocument,
} from '@t3x-dev/application';
import { applyNativeYOps, isYOpsStep, type NativeYValue } from '@t3x-dev/core';
import { canonicalizeProtocolValue, type ProtocolValue } from '@t3x-dev/transition';
import {
  entry,
  type FieldOrder,
  fieldOrderOfValue,
  inside,
  mergeFieldOrder,
  orderDocument,
} from './field-order';
import { mappingPathKeys, operationMoves } from './recorded-moves';

/** Every name of the first order, in the place that the second one gives it. */
const arranged = (names: FieldOrder, order: FieldOrder): FieldOrder => {
  const own = new Map(names.map(([name, within = []]) => [name, within]));
  const listed = order.flatMap(([name]) => (own.has(name) ? [name] : []));
  return [...new Set([...listed, ...own.keys()])].map((name) =>
    entry(name, arranged(own.get(name)!, inside(order, name)))
  );
};

const orderAt = (order: FieldOrder, keys: readonly string[]): FieldOrder =>
  keys.reduce((current, key) => inside(current, key), order);

/** Puts an order at a path. A name that is new there comes last. */
function placed(order: FieldOrder, [key, ...rest]: readonly string[], own: FieldOrder): FieldOrder {
  if (key === undefined) return mergeFieldOrder(own, order);
  const next = entry(key, placed(inside(order, key), rest, own));
  return order.some(([name]) => name === key)
    ? order.map((known) => (known[0] === key ? next : known))
    : [...order, next];
}

/** The value that an edit writes at a path, with its names in the order people wrote them. */
function writtenValue(operation: DraftYOp): { path: string; value: NativeYValue } | undefined {
  if (!isYOpsStep(operation)) return 'set' in operation ? operation.set : undefined;
  const [path] = operationPaths([operation]);
  if (path === undefined) return undefined;
  if ('set' in operation) return { path, value: operation.to };
  return 'add' in operation && operation.name !== undefined
    ? { path, value: operation.add }
    : undefined;
}

/**
 * The order after some edits, for the names that the document then has. An edit says itself how
 * its value was written, and what moves takes its order along. The rest comes from the replay,
 * because a document stored as trees keeps values and parts in two lists.
 */
export function fieldOrderAfter(
  document: DraftDocument,
  operations: readonly DraftYOp[],
  before: FieldOrder,
  { placeEdits = false }: { placeEdits?: boolean } = {}
): FieldOrder {
  // A stored Draft has its names in no useful order, so the ones nobody ordered go by name.
  const sorted = JSON.parse(canonicalizeProtocolValue(document as ProtocolValue));
  const ordered = orderDocument(sorted, before) as DraftDocument;
  const applied = applyNativeYOps(
    ordered as NativeYValue,
    placeEdits ? placeDraftOperations(ordered, operations) : [...operations]
  );
  if (!applied.ok) return before;
  const names = fieldOrderOfValue(writtenDocument(ordered));
  // People often leave out the name that holds the whole document.
  const [root] = names.length === 1 ? names[0]! : [];
  const full = (keys: string[]) =>
    root !== undefined && keys[0] !== root && inside(names, root).some(([name]) => name === keys[0])
      ? [root, ...keys]
      : keys;
  let order = mergeFieldOrder(arranged(names, before), before);
  for (const operation of operations) {
    for (const { from, to } of operationMoves([operation]))
      order = placed(order, full(to), orderAt(order, full(from)));
    const written = writtenValue(operation);
    const keys = written && mappingPathKeys(written.path);
    if (keys) order = placed(order, full(keys), fieldOrderOfValue(written.value));
  }
  return arranged(fieldOrderOfValue(writtenDocument(applied.doc as DraftDocument)), order);
}
