import { applyYOps } from '../index';
import { parsePath, tryParsePath } from '../paths';
import type { YOp, YValue } from '../types';
import { applySteps, type Step } from './apply';
import { stepsBetween } from './compare';
import type { ItemKeys } from './node';
import { fieldStep, itemStep, type Place } from './place';
import { hasField, isFields, nameOfValue, sameValue } from './value';

/** True for one of the five words. An operation of version 1 has an object behind its name. */
export function isStep(value: unknown): value is Step {
  if (!isFields(value)) return false;
  if (Object.hasOwn(value, 'add')) return typeof value.in === 'string';
  return ['set', 'remove', 'rename', 'move'].some((word) => typeof value[word] === 'string');
}

export type StepsFromOperations =
  | { ok: true; steps: Step[]; document: YValue }
  | { ok: false; index: number; code: string; message: string };

/**
 * Writes operations of version 1 as the five words, with the same result. Renames and moves stay
 * what they are. Everything else is written as the difference that it makes.
 */
export function stepsFromOperations(
  document: YValue,
  operations: readonly (YOp | Step)[],
  options: ItemKeys = {}
): StepsFromOperations {
  const steps: Step[] = [];
  let current = document;
  for (const [index, operation] of operations.entries()) {
    if (isStep(operation)) {
      const done = applySteps(current, [operation]);
      if (!done.ok) return { ok: false, index, ...done.error };
      steps.push(operation);
      current = done.document;
      continue;
    }
    const done = applyYOps(current, [operation]);
    if (!done.ok)
      return {
        ok: false,
        index,
        code: done.error?.code ?? 'INVALID_OP',
        message: done.error?.message ?? 'The operation cannot be done.',
      };
    const after = done.doc as YValue;
    const itemKey = itemKeysOf(current, operation, options);
    steps.push(...(direct(current, operation, after) ?? stepsBetween(current, after, { itemKey })));
    current = after;
  }
  return { ok: true, steps, document: current };
}

type Segment = ReturnType<typeof parsePath>[number];

/** A path of version 1 as a place. Version 1 took the first item that fits, so a shared name becomes a number. */
function placeOf(document: YValue, segments: readonly Segment[]): { place: Place; value?: YValue } {
  let value: YValue | undefined = document;
  let place = '';
  for (const segment of segments) {
    if (segment.type === 'key') {
      place += `/${fieldStep(segment.value)}`;
      value = isFields(value) && hasField(value, segment.value) ? value[segment.value] : undefined;
      continue;
    }
    const items: YValue[] = Array.isArray(value) ? value : [];
    if (segment.type === 'index') {
      place += `/${segment.value}`;
      value = items[segment.value];
      continue;
    }
    const names = items.map((item) => nameOfValue(item, segment.key));
    const index = names.findIndex((name) => name !== undefined && String(name) === segment.value);
    const name = names[index];
    const shared = name !== undefined && names.indexOf(name, index + 1) >= 0;
    place +=
      name === undefined || shared
        ? `/${index}`
        : `/${itemStep({ field: segment.key, value: name })}`;
    value = items[index];
  }
  return value === undefined ? { place } : { place, value };
}

/** An item that the operation names, such as [date=2027-04-10], is named the same way in the steps. */
function itemKeysOf(document: YValue, operation: YOp, { itemKey }: ItemKeys) {
  const keys = new Map<Place, string>();
  const fields = Object.values(operation)[0] as Record<string, unknown>;
  for (const path of [fields.path, fields.from, fields.to]) {
    const parsed = typeof path === 'string' ? tryParsePath(path) : undefined;
    if (!parsed?.ok) continue;
    for (const [depth, segment] of parsed.segments.entries())
      if (segment.type === 'match')
        keys.set(placeOf(document, parsed.segments.slice(0, depth)).place, segment.key);
  }
  return (list: Place) => keys.get(list) ?? itemKey?.(list);
}

/** A rename or a move keeps its meaning. Nothing when these steps would not give the same result. */
function direct(document: YValue, operation: YOp, after: YValue): Step[] | undefined {
  let steps: Step[];
  if ('rename' in operation) {
    const { place } = placeOf(document, parsePath(operation.rename.path));
    steps = [{ rename: place, to: operation.rename.to }];
  } else if ('move' in operation) {
    const from = parsePath(operation.move.from);
    const to = parsePath(operation.move.to);
    const last = to.at(-1);
    if (last?.type !== 'key') return undefined;
    steps = [];
    // Version 1 made the sections on the way by itself.
    let current = document;
    for (let depth = 1; depth < to.length; depth++) {
      const section = to[depth - 1]!;
      if (placeOf(current, to.slice(0, depth)).value !== undefined) continue;
      if (section.type !== 'key') return undefined;
      const step: Step = {
        add: {},
        in: placeOf(current, to.slice(0, depth - 1)).place,
        name: section.value,
      };
      const done = applySteps(current, [step]);
      if (!done.ok) return undefined;
      steps.push(step);
      current = done.document;
    }
    const { place } = placeOf(current, from);
    const source = placeOf(current, from.slice(0, -1)).place;
    const target = placeOf(current, to.slice(0, -1)).place;
    const old = from.at(-1)!;
    steps.push(
      source === target && old.type === 'key'
        ? { rename: place, to: last.value }
        : {
            move: place,
            in: target,
            ...(!(old.type === 'key' && old.value === last.value) && { name: last.value }),
          }
    );
  } else return undefined;
  const done = applySteps(document, steps);
  return done.ok && sameValue(done.document, after) ? steps : undefined;
}
