import type { YValue } from '../types';
import { hasField, isFields, type Scalar } from './value';

/**
 * A place is a JSON Pointer (RFC 6901). Inside a list, a step may also name the item:
 * `[date=2027-04-10]` is the item whose field `date` has that value, and `[=spring]` is that text.
 */
export type Place = string;

export type PlaceProblem = { code: 'INVALID_PLACE' | 'NOT_FOUND' | 'NOT_UNIQUE'; message: string };

/** Where a value is: the steps to it, with every list item as its current number. */
export interface Found {
  path: (string | number)[];
  value: YValue;
}

export interface ItemName {
  /** The field that names the item. Empty when the item is a plain value and names itself. */
  field: string | null;
  value: Scalar;
}

const NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/;
const INDEX = /^(0|[1-9]\d*)$/;

export const fieldStep = (name: string) => name.replaceAll('~', '~0').replaceAll('/', '~1');

/** Plain text stays readable. Quotes keep the text "1" apart from the number 1. */
function writeScalar(value: Scalar) {
  if (typeof value !== 'string') return JSON.stringify(value);
  const looksLikeOther =
    value.startsWith('"') || NUMBER.test(value) || ['true', 'false', 'null'].includes(value);
  return looksLikeOther ? JSON.stringify(value) : value;
}

function readScalar(text: string): Scalar | undefined {
  if (text.startsWith('"')) {
    try {
      const value: unknown = JSON.parse(text);
      return typeof value === 'string' ? value : undefined;
    } catch {
      return undefined;
    }
  }
  if (text === 'true' || text === 'false' || text === 'null' || NUMBER.test(text))
    return JSON.parse(text) as Scalar;
  return text;
}

export function itemStep({ field, value }: ItemName) {
  const name = field === null ? '' : /^"|^$|=/.test(field) ? JSON.stringify(field) : field;
  return fieldStep(`[${name}=${writeScalar(value)}]`);
}

/** Reads `[field=value]`. The step is already unescaped. */
export function readItemStep(step: string): ItemName | undefined {
  if (!step.startsWith('[') || !step.endsWith(']')) return undefined;
  const text = step.slice(1, -1);
  const quoted = /^"(?:[^"\\]|\\.)*"(?==)/.exec(text)?.[0];
  const end = quoted ? quoted.length : text.indexOf('=');
  if (end < 0) return undefined;
  const field = quoted ? readScalar(quoted) : text.slice(0, end);
  const value = readScalar(text.slice(end + 1));
  if (typeof field !== 'string' || value === undefined) return undefined;
  return { field: !quoted && field === '' ? null : field, value };
}

export function readPlace(place: unknown): { steps: string[] } | PlaceProblem {
  const problem = (message: string): PlaceProblem => ({ code: 'INVALID_PLACE', message });
  if (typeof place !== 'string') return problem('A place must be text, such as /trip/budget.');
  if (place === '') return { steps: [] };
  if (!place.startsWith('/')) return problem(`"${place}" must start with "/".`);
  if (/~(?![01])/.test(place)) return problem(`"${place}" has a "~" that is not "~0" or "~1".`);
  return {
    steps: place
      .slice(1)
      .split('/')
      .map((step) => step.replaceAll('~1', '/').replaceAll('~0', '~')),
  };
}

export const nameOfItem = (item: YValue, field: string | null): Scalar | undefined => {
  const value = field === null ? item : isFields(item) && hasField(item, field) ? item[field] : {};
  return typeof value === 'object' && value !== null ? undefined : value;
};

const written = (steps: string[]) => steps.map((step) => `/${fieldStep(step)}`).join('');

/** Finds exactly one value, or says why not. */
export function findPlace(document: YValue, place: unknown): Found | PlaceProblem {
  const read = readPlace(place);
  if ('code' in read) return read;
  const { steps } = read;
  const path: Found['path'] = [];
  let value = document;
  for (const [depth, step] of steps.entries()) {
    const here = written(steps.slice(0, depth)) || 'the document';
    const missing = (message: string): PlaceProblem => ({ code: 'NOT_FOUND', message });
    if (isFields(value)) {
      if (!hasField(value, step)) {
        const close = closest(step, Object.keys(value));
        return missing(
          `There is no "${step}" in ${here}.${close === undefined ? '' : ` Did you mean "${close}"?`}`
        );
      }
      path.push(step);
      value = value[step]!;
      continue;
    }
    if (!Array.isArray(value)) return missing(`${here} has nothing inside it.`);
    let index: number;
    if (INDEX.test(step)) {
      index = Number(step);
      if (index >= value.length)
        return missing(`${here} has ${value.length} items, so there is no item ${step}.`);
    } else {
      const name = readItemStep(step);
      if (!name)
        return {
          code: 'INVALID_PLACE',
          message: `${here} is a list. Use a number or a name such as [id=7], not "${step}".`,
        };
      index = value.findIndex((item) => nameOfItem(item, name.field) === name.value);
      if (index < 0) {
        const other = value.find((item) => {
          const found = nameOfItem(item, name.field);
          return found !== undefined && String(found) === String(name.value);
        });
        const hint = other === undefined ? undefined : nameOfItem(other, name.field);
        return missing(
          `There is no item ${step} in ${here}.${hint === undefined ? '' : ` Did you mean ${itemStep({ field: name.field, value: hint })}?`}`
        );
      }
      if (value.some((item, at) => at > index && nameOfItem(item, name.field) === name.value))
        return {
          code: 'NOT_UNIQUE',
          message: `More than one item in ${here} is ${step}. Use its number.`,
        };
    }
    path.push(index);
    value = value[index]!;
  }
  return { path, value };
}

/** One clear neighbour for a spelling mistake, or nothing. */
function closest(name: string, names: string[]): string | undefined {
  if (name.length < 3 || name.length > 60 || names.length > 500) return undefined;
  const limit = name.length < 6 ? 1 : 2;
  const near = names.filter(
    (other) => Math.abs(other.length - name.length) <= limit && editDistance(name, other) <= limit
  );
  return near.length === 1 ? near[0] : undefined;
}

function editDistance(left: string, right: string) {
  let row = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i++) {
    const next = [i];
    for (let j = 1; j <= right.length; j++)
      next.push(
        Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + Number(left[i - 1] !== right[j - 1]))
      );
    row = next;
  }
  return row[right.length]!;
}
