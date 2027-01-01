import { fieldStep, placeOfPath, readPlace, type Step } from '@t3x-dev/yops';

/** Where a section or a field is, from the names on the way to it. */
export const placeOf = (keys: readonly string[]) =>
  keys.map((key) => `/${fieldStep(key)}`).join('');

/** The section and the name of a field, which is what `add` and `move` need. */
export const inSection = (keys: readonly string[]) => ({
  in: placeOf(keys.slice(0, -1)),
  name: keys.at(-1)!,
});

/** The same for a path as pages write it. */
export function splitPlace(path: string): { in: string; name: string } {
  const place = placeOfPath(path);
  const read = readPlace(place);
  const name = 'steps' in read ? read.steps.at(-1)! : '';
  return { in: place.slice(0, place.lastIndexOf('/')), name };
}

const PLACES = ['set', 'remove', 'rename', 'move', 'in', 'before', 'after'] as const;

/** The same steps, for a document that is kept inside a larger one. */
export function stepsInside(keys: readonly string[], steps: readonly Step[]): Step[] {
  const around = placeOf(keys);
  return steps.map((step) => {
    const inside: Record<string, unknown> = { ...step };
    for (const field of PLACES)
      if (Object.hasOwn(inside, field)) inside[field] = around + inside[field];
    return inside as Step;
  });
}
