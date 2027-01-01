import type { YValue } from '../types';

export type Fields = { [key: string]: YValue };
export type Scalar = string | number | boolean | null;

const MAX_DEPTH = 200;

export const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const hasField = (fields: object, name: string) => Object.hasOwn(fields, name);

/** The single value that names an item: one of its fields, or the item itself. */
export function nameOfValue(item: YValue, field: string | undefined): Scalar | undefined {
  const name =
    field === undefined ? item : isFields(item) && hasField(item, field) ? item[field]! : {};
  return typeof name === 'object' && name !== null ? undefined : name;
}

/** Defines the field, so that a name such as `__proto__` is ordinary data. */
export function setField(fields: Fields, name: string, value: YValue) {
  Object.defineProperty(fields, name, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  });
}

/** Copies a plain JSON value. Anything else is refused with the reason as text. */
export function copyValue(value: unknown, depth = 0): { value: YValue } | { problem: string } {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return { value };
  if (typeof value === 'number')
    return Number.isFinite(value)
      ? { value: value === 0 ? 0 : value }
      : { problem: `${value} is not a number that can be saved` };
  if (typeof value !== 'object') return { problem: `a ${typeof value} cannot be saved` };
  if (depth >= MAX_DEPTH) return { problem: `it is nested more than ${MAX_DEPTH} levels deep` };
  if (Array.isArray(value)) {
    const list: YValue[] = [];
    for (let index = 0; index < value.length; index++) {
      const item = copyValue(value[index], depth + 1);
      if ('problem' in item) return item;
      list.push(item.value);
    }
    return { value: list };
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== null && Object.getPrototypeOf(prototype) !== null)
    return { problem: 'only plain fields and lists can be saved' };
  const fields: Fields = {};
  for (const name of Object.keys(value)) {
    const item = copyValue((value as Record<string, unknown>)[name], depth + 1);
    if ('problem' in item) return item;
    setField(fields, name, item.value);
  }
  return { value: fields };
}

/** The same content. The order of fields does not count, the order of a list does. */
export function sameValue(left: YValue, right: YValue): boolean {
  if (left === right) return true;
  if (Array.isArray(left))
    return (
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((item, index) => sameValue(item, right[index]!))
    );
  if (!isFields(left) || !isFields(right)) return false;
  const names = Object.keys(left);
  return (
    names.length === Object.keys(right).length &&
    names.every((name) => hasField(right, name) && sameValue(left[name]!, right[name]!))
  );
}
