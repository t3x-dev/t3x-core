import type { YValue } from '../types';
import type { Step } from './apply';
import { fieldStep, itemStep, nameOfItem, type Place } from './place';
import { type Fields, hasField, isFields, type Scalar, sameValue } from './value';

export interface CompareOptions {
  /** The field that names the items of this list, from the schema. */
  itemKey?: (list: Place) => string | undefined;
}

/**
 * Writes the difference between two documents as steps, for a file that was edited elsewhere.
 * It never writes `rename` or `swap`, because two documents cannot show what a person meant.
 */
export function stepsBetween(
  before: YValue,
  after: YValue,
  { itemKey }: CompareOptions = {}
): Step[] {
  const steps: Step[] = [];
  const isSingle = (value: YValue): value is Scalar => typeof value !== 'object' || value === null;
  const visit = (place: Place, left: YValue, right: YValue) => {
    if (sameValue(left, right)) return;
    if (isFields(left) && isFields(right)) visitFields(place, left, right);
    else if (Array.isArray(left) && Array.isArray(right)) visitList(place, left, right);
    else steps.push({ set: place, to: right, ...(isSingle(left) && { was: left }) });
  };

  const visitFields = (place: Place, left: Fields, right: Fields) => {
    for (const name of Object.keys(left)) {
      if (!hasField(right, name)) steps.push({ remove: `${place}/${fieldStep(name)}` });
      else visit(`${place}/${fieldStep(name)}`, left[name]!, right[name]!);
    }
    for (const name of Object.keys(right))
      if (!hasField(left, name)) steps.push({ add: right[name]!, in: place, name });
  };

  const visitList = (place: Place, left: YValue[], right: YValue[]) => {
    const field = itemKey?.(place) ?? null;
    const old = itemSteps(left, field);
    const next = itemSteps(right, field);
    if (!old || !next) return visitByNumber(place, left, right);
    const wanted = new Map(next.map((step, index) => [step, index]));
    const shared: number[] = [];
    for (const [index, step] of old.entries()) {
      const at = wanted.get(step);
      if (at === undefined) steps.push({ remove: `${place}/${step}` });
      else {
        visit(`${place}/${step}`, left[index]!, right[at]!);
        shared.push(at);
      }
    }
    // Everything in the longest run that is already in order stays, so the fewest items move.
    const stays = longestRun(shared);
    const order = [...shared].sort((a, b) => a - b);
    for (const [index, at] of order.entries()) {
      if (stays.has(at)) continue;
      const first = shared.find((other) => other !== at)!;
      steps.push({
        move: `${place}/${next[at]}`,
        ...(index
          ? { after: `${place}/${next[order[index - 1]!]}` }
          : { before: `${place}/${next[first]}` }),
      });
      shared.splice(shared.indexOf(at), 1);
      shared.splice(index ? shared.indexOf(order[index - 1]!) + 1 : 0, 0, at);
    }
    const known = new Set(shared);
    const last = order.at(-1) ?? -1;
    for (const [at, item] of right.entries()) {
      if (known.has(at)) continue;
      steps.push({
        add: item,
        in: place,
        ...(at < last &&
          (at ? { after: `${place}/${next[at - 1]}` } : { before: `${place}/${next[order[0]!]}` })),
      });
    }
  };

  /** Without names only the changed middle part is rewritten, item by item. */
  const visitByNumber = (place: Place, left: YValue[], right: YValue[]) => {
    const length = Math.min(left.length, right.length);
    let start = 0;
    while (start < length && sameValue(left[start]!, right[start]!)) start++;
    let end = 0;
    while (end < length - start && sameValue(left.at(-1 - end)!, right.at(-1 - end)!)) end++;
    const oldEnd = left.length - end;
    const newEnd = right.length - end;
    const both = Math.min(oldEnd, newEnd);
    for (let index = start; index < both; index++)
      visit(`${place}/${index}`, left[index]!, right[index]!);
    for (let index = oldEnd - 1; index >= both; index--)
      steps.push({ remove: `${place}/${index}` });
    for (let index = both; index < newEnd; index++)
      steps.push({
        add: right[index]!,
        in: place,
        ...(end && (index ? { after: `${place}/${index - 1}` } : { before: `${place}/0` })),
      });
  };

  visit('', before, after);
  return steps;
}

/** One name for each item, or nothing when an item has none or shares it. */
function itemSteps(list: YValue[], field: string | null): string[] | undefined {
  const steps: string[] = [];
  for (const item of list) {
    const value = nameOfItem(item, field);
    if (value === undefined) return undefined;
    steps.push(itemStep({ field, value }));
  }
  return new Set(steps).size === steps.length ? steps : undefined;
}

/** The longest part of the list that already goes up. */
function longestRun(values: number[]): Set<number> {
  const ends: number[] = [];
  const previous = new Map<number, number | undefined>();
  for (const value of values) {
    let low = 0;
    let high = ends.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (ends[middle]! < value) low = middle + 1;
      else high = middle;
    }
    previous.set(value, low ? ends[low - 1] : undefined);
    ends[low] = value;
  }
  const run = new Set<number>();
  for (let value = ends.at(-1); value !== undefined; value = previous.get(value)) run.add(value);
  return run;
}
