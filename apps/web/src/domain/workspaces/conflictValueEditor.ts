import type {
  TransitionProtocolValue as Value,
  WorkspaceReconciliationConflict,
} from '@t3x-dev/api-client';
import { composeValuesEqual } from './composeObjectChanges';
import { composeSlotInput, parseSlotInput } from './composeObjectEditing';

type Editor = {
  format: string;
  initial: string;
  parse: (text: string) => Value;
};

function kind(value: Value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

// A collection is resolved as a whole on the wire. Focus a single field only
// when the structure, order and every sibling are identical on all three sides.
function singleField(values: Value[]): Editor | undefined {
  const first = values[0];
  if (first === null || typeof first !== 'object' || values.length !== 3) return;
  const containers = values.filter(
    (v): v is Value[] | Record<string, Value> =>
      v !== null && typeof v === 'object' && Array.isArray(v) === Array.isArray(first)
  );
  const keys = Object.keys(first);
  if (
    containers.length !== 3 ||
    !containers.every(
      (v) => Object.keys(v).length === keys.length && keys.every((k) => Object.hasOwn(v, k))
    )
  )
    return;
  const changed = keys.filter((k) => {
    const children = containers.map((v) => (Array.isArray(v) ? v[Number(k)]! : v[k]!));
    return !children.every((v) => composeValuesEqual(v, children[0]));
  });
  if (changed.length !== 1 || changed[0] === 'key') return;
  const key = changed[0]!;
  const children = containers.map((v) => (Array.isArray(v) ? v[Number(key)]! : v[key]!));
  const child = editorFor(children);
  return {
    ...child,
    parse(text) {
      const value = child.parse(text);
      if (!Array.isArray(first)) return { ...first, [key]: value };
      const next = first.slice();
      next[Number(key)] = value;
      return next;
    },
  };
}

function editorFor(values: Value[]): Editor {
  const focused = singleField(values);
  if (focused) return focused;
  const initial = values[0] ?? null;
  const mixed = values.some((v) => kind(v) !== kind(initial));
  const sample = mixed ? null : initial;
  const format =
    sample === null
      ? 'JSON value'
      : typeof sample === 'object'
        ? Array.isArray(sample)
          ? 'JSON array'
          : 'JSON object'
        : typeof sample === 'string'
          ? 'Text'
          : typeof sample === 'boolean'
            ? 'true or false'
            : 'Number';
  return {
    format,
    initial: mixed ? JSON.stringify(initial, null, 2) : composeSlotInput(initial),
    parse: (text) => parseSlotInput(sample, text),
  };
}

export function conflictValueEditor(conflict: WorkspaceReconciliationConflict) {
  if (conflict.scope !== 'content') return;
  const values = [conflict.ours, conflict.theirs, conflict.base].flatMap((side) =>
    side.present && side.value !== undefined ? [side.value] : []
  );
  return editorFor(values);
}
