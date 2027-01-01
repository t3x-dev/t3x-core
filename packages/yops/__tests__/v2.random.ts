import type { YValue } from '../src/types';
import type { Step } from '../src/v2';
import { itemStep } from '../src/v2/place';

/** The same numbers in every run. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function maker(seed: number) {
  const next = random(seed);
  const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)]!;
  const names = ['a', 'b', 'c/d', '~', '', '0', '[id=1]', '__proto__', 'é'];
  const singles = ['1', 1, 'x=y', 'a]', '"q"', 'true', true, null, '', '~/', 2.5, 'text', -3];
  const value = (depth: number): YValue => {
    const kind = depth ? next() : 0;
    if (kind < 0.3) return pick(singles);
    const size = Math.floor(next() * 5);
    if (kind < 0.5) return [...new Set(Array.from({ length: size }, () => pick(singles)))];
    if (kind < 0.75)
      return [...new Set(Array.from({ length: size }, () => pick(singles)))].map((id) => ({
        id,
        n: value(depth - 1),
      }));
    return fields(depth);
  };
  const fields = (depth: number): YValue =>
    Object.fromEntries(
      names.filter(() => next() < 0.4).map((name) => [name, value(depth - 1)])
    ) as YValue;
  return { next, pick, value, fields, names, singles };
}

/** Every place of the document, as a person could write it. */
export function placesOf(document: YValue) {
  const places: string[] = [];
  const walk = (value: YValue, place: string) => {
    places.push(place);
    if (Array.isArray(value))
      for (const [index, item] of value.entries()) {
        const id = item !== null && typeof item === 'object' ? (item as { id?: never }).id : item;
        const field = item !== null && typeof item === 'object' ? 'id' : null;
        if (id === undefined || (typeof id === 'object' && id !== null))
          walk(item, `${place}/${index}`);
        else walk(item, `${place}/${itemStep({ field, value: id })}`);
      }
    else if (value !== null && typeof value === 'object')
      for (const name of Object.keys(value))
        walk(value[name]!, `${place}/${name.replaceAll('~', '~0').replaceAll('/', '~1')}`);
  };
  walk(document, '');
  return places;
}

/** The single values of a document, to see that none gets lost. */
export function singles(value: YValue): string[] {
  if (typeof value !== 'object' || value === null) return [JSON.stringify(value)];
  return Object.values(value).flatMap(singles).sort();
}

export function randomSteps(seed: number, document: YValue, count: number): Step[] {
  const { next, pick, value, names, singles } = maker(seed + 1_000_000);
  const places = placesOf(document);
  const place = () => pick(places);
  const beside = () => (next() < 0.4 ? { [pick(['before', 'after'])]: place() } : {});
  const name = () => (next() < 0.6 ? { name: pick(names) } : {});
  return Array.from({ length: count }, (): Step => {
    switch (Math.floor(next() * 6)) {
      case 0:
        return { set: place(), to: value(1) };
      case 1:
        return { add: value(1), in: place(), ...name(), ...beside() };
      case 2:
        return { remove: place() };
      case 3:
        return { rename: place(), to: next() < 0.6 ? pick(names) : pick(singles) };
      case 4:
        return { move: place(), ...(next() < 0.7 && { in: place() }), ...name(), ...beside() };
      default:
        return { swap: place(), with: place() };
    }
  });
}
