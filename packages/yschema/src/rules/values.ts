import type { YValue } from '@t3x-dev/yops';
import { schemaFormat } from '../p0/formats';
import type { RuleType } from './types';

export type YObject = Record<string, YValue>;

export const isObject = (value: unknown): value is YObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** Equal as JSON: the order of the names in an object does not matter. */
export function sameValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left)) {
    return (
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((item, index) => sameValue(item, right[index]))
    );
  }
  if (!isObject(left) || !isObject(right)) return false;
  const names = Object.keys(left);
  return (
    names.length === Object.keys(right).length &&
    names.every((name) => Object.hasOwn(right, name) && sameValue(left[name], right[name]))
  );
}

export const TYPE_TESTS: Record<RuleType, (value: unknown) => boolean> = {
  string: (value) => typeof value === 'string',
  number: (value) => typeof value === 'number',
  integer: (value) => Number.isInteger(value),
  boolean: (value) => typeof value === 'boolean',
  null: (value) => value === null,
  array: Array.isArray,
  object: isObject,
};

/** The value at a place such as `hotel/price`, or nothing when the place is not there. */
export function valueAt(value: unknown, path: string): YValue | undefined {
  let at: unknown = value;
  for (const name of path.split('/')) {
    if (at === null || typeof at !== 'object' || !Object.hasOwn(at, name)) return undefined;
    at = (at as YObject)[name];
  }
  return at as YValue | undefined;
}

const fits = (format: string, text: string) => schemaFormat(format)!.test(text);

/** Compares two written numbers exactly, so 0.10 equals 0.1 and no digit is lost. */
function orderDecimals(left: string, right: string): number {
  const digits = (text: string) => text.split('.')[1]?.length ?? 0;
  const places = Math.max(digits(left), digits(right));
  const whole = (text: string) => {
    const [head, tail = ''] = text.split('.');
    return BigInt(head + tail.padEnd(places, '0'));
  };
  const difference = whole(left) - whole(right);
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}

/**
 * Which of two values comes first: below 0, 0, or above 0. Nothing when they cannot be compared,
 * such as a number and a date, or money in two currencies.
 */
export function orderValues(left: unknown, right: unknown): number | undefined {
  if (typeof left === 'number' && typeof right === 'number') return left - right;
  if (typeof left !== 'string' || typeof right !== 'string') return undefined;
  const both = (format: string) => fits(format, left) && fits(format, right);
  if (both('decimal')) return orderDecimals(left, right);
  if (both('money')) {
    const [a, currency] = left.split(' ');
    const [b, other] = right.split(' ');
    return currency === other ? orderDecimals(a, b) : undefined;
  }
  if (both('date-time')) return Date.parse(left) - Date.parse(right);
  if (both('time')) {
    return Date.parse(`2000-01-01T${left}`) - Date.parse(`2000-01-01T${right}`);
  }
  for (const format of ['date', 'yearmonth', 'time-local']) {
    if (both(format)) return left < right ? -1 : left > right ? 1 : 0;
  }
  return undefined;
}

/** Whole days from one date to another. */
export function daysBetween(from: unknown, to: unknown): number | undefined {
  if (typeof from !== 'string' || typeof to !== 'string') return undefined;
  const day = (text: string) => {
    const date = fits('date-time', text) ? text.slice(0, 10) : text;
    return fits('date', date) ? Date.parse(`${date}T00:00:00Z`) : undefined;
  };
  const [start, end] = [day(from), day(to)];
  return start === undefined || end === undefined ? undefined : (end - start) / 86_400_000;
}
