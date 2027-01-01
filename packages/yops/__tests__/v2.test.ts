import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import type { YValue } from '../src/types';
import { applySteps, findPlace, STEP_ERRORS, type Step, stepsBetween } from '../src/v2';
import { itemStep } from '../src/v2/place';
import { sameValue } from '../src/v2/value';

interface Case {
  name: string;
  document: YValue;
  steps: Step[];
  result?: YValue;
  error?: string;
  step?: number;
}
const spec = parse(readFileSync(join(__dirname, '..', 'yops-v2.yaml'), 'utf-8')) as {
  words: Record<string, unknown>;
  errors: Record<string, string>;
  tests: Case[];
};

describe('yops-v2.yaml', () => {
  it.each(spec.tests)('$name', ({ document, steps, result, error, step }) => {
    const before = structuredClone(document);
    const done = applySteps(document, steps);
    expect(document).toEqual(before);
    if (error) expect(done).toMatchObject({ ok: false, error: { code: error, step: step ?? 0 } });
    else expect(done).toEqual({ ok: true, document: result });
  });

  it('describes the six words and every error', () => {
    expect(Object.keys(spec.words)).toEqual(['set', 'add', 'remove', 'rename', 'move', 'swap']);
    expect(Object.keys(spec.errors)).toEqual([...STEP_ERRORS]);
    const tested = new Set(spec.tests.map((test) => test.error));
    // JSON and YAML files cannot hold such a value, so it is tested below.
    expect(STEP_ERRORS.filter((code) => !tested.has(code))).toEqual([]);
  });
});

describe('messages', () => {
  const message = (document: YValue, step: unknown) => {
    const done = applySteps(document, [step]);
    return done.ok ? undefined : done.error.message;
  };
  it('helps with a spelling mistake and with a number written as text', () => {
    expect(message({ trip: { budget: 1 } }, { remove: '/trip/bugdet' })).toContain(
      'Did you mean "budget"?'
    );
    expect(message({ l: [{ id: '1' }] }, { remove: '/l/[id=1]' })).toContain(
      'Did you mean [id="1"]?'
    );
  });
});

describe('values that cannot be saved', () => {
  const loop: Record<string, unknown> = {};
  loop.self = loop;
  let deep: unknown = 1;
  for (let level = 0; level < 300; level++) deep = [deep];
  it.each([
    Number.NaN,
    Number.POSITIVE_INFINITY,
    new Date(),
    () => 1,
    undefined,
    loop,
    deep,
    1n,
  ])('refuses value %#', (value) => {
    expect(applySteps({ a: 1 }, [{ set: '/a', to: { inside: value } }]).ok).toBe(false);
    expect(applySteps({ a: value }, []).ok).toBe(false);
  });
  it('refuses a result that is too deep, built in several steps', () => {
    let half: unknown = {};
    for (let level = 0; level < 150; level++) half = { x: half };
    const place = `/a${'/x'.repeat(150)}`;
    const done = applySteps({ a: half, b: half }, [{ move: '/b', in: place }]);
    expect(done).toMatchObject({ ok: false, error: { code: 'INVALID_VALUE' } });
  });
  it('treats __proto__ as an ordinary name', () => {
    const document = JSON.parse('{"a":1}');
    const done = applySteps(document, [
      { add: { admin: true }, in: '', name: '__proto__' },
      { rename: '/a', to: 'constructor' },
    ]);
    expect(JSON.stringify(done.ok && done.document)).toBe(
      '{"constructor":1,"__proto__":{"admin":true}}'
    );
    expect(({} as { admin?: boolean }).admin).toBeUndefined();
    expect(applySteps({}, [{ remove: '/toString' }]).ok).toBe(false);
  });
});

/** The same numbers in every run. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function maker(seed: number) {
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
function placesOf(document: YValue) {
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
function singles(value: YValue): string[] {
  if (typeof value !== 'object' || value === null) return [JSON.stringify(value)];
  return Object.values(value).flatMap(singles).sort();
}

const itemKey = () => undefined;

describe('random documents', () => {
  it('finds every place by its written name', () => {
    for (let seed = 0; seed < 1500; seed++) {
      const document = maker(seed).fields(3);
      for (const place of placesOf(document)) {
        const found = findPlace(document, place);
        if ('code' in found) throw new Error(`${seed} ${place} ${found.message}`);
      }
    }
  });

  it('turns any two documents into steps that give exactly the second one', () => {
    for (let seed = 0; seed < 4000; seed++) {
      const make = maker(seed);
      const before = make.fields(3);
      // Half of the pairs are one document that was edited, and half have nothing in common.
      const edited =
        seed % 2
          ? make.fields(3)
          : randomSteps(seed, before, 4).reduce<YValue>((document, step) => {
              const done = applySteps(document, [step]);
              return done.ok ? done.document : document;
            }, before);
      for (const options of [{}, { itemKey: () => 'id' }, { itemKey }]) {
        const steps = stepsBetween(before, edited, options);
        const done = applySteps(before, steps);
        if (!done.ok || !sameValue(done.document, edited))
          throw new Error(JSON.stringify({ seed, before, edited, steps, done }));
        if (!steps.length !== sameValue(before, edited)) throw new Error(`Empty: ${seed}`);
      }
    }
  });

  it('never loses, doubles or changes a value with move, rename of a field, or swap', () => {
    const count = { move: 0, rename: 0, swap: 0 };
    for (let seed = 0; seed < 6000; seed++) {
      const document = maker(seed).fields(3);
      for (const step of randomSteps(seed, document, 6)) {
        const word = Object.keys(step)[0] as keyof typeof count;
        if (!(word in count)) continue;
        if ('rename' in step && step.rename.endsWith(']')) continue;
        const done = applySteps(document, [step]);
        if (!done.ok) continue;
        count[word]++;
        expect(singles(done.document)).toEqual(singles(document));
      }
    }
    for (const times of Object.values(count)) expect(times).toBeGreaterThan(300);
  });

  it('does all steps or none, gives the same answer twice, and never changes its input', () => {
    for (let seed = 0; seed < 3000; seed++) {
      const document = maker(seed).fields(3);
      const copy = structuredClone(document);
      const steps = randomSteps(seed, document, 3);
      const text = JSON.stringify(steps);
      const all = applySteps(document, steps);
      expect(applySteps(document, steps)).toEqual(all);
      expect(document).toEqual(copy);
      expect(JSON.stringify(steps)).toBe(text);
      let one: YValue = document;
      const failed = steps.findIndex((step) => {
        const done = applySteps(one, [step]);
        if (done.ok) one = done.document;
        return !done.ok;
      });
      if (all.ok) expect([failed, one]).toEqual([-1, all.document]);
      else expect(all.error.step).toBe(failed);
    }
  });

  it('answers broken steps with an error and never throws', () => {
    for (let seed = 0; seed < 5000; seed++) {
      const { next, pick, value, fields } = maker(seed);
      const words = ['set', 'add', 'remove', 'rename', 'move', 'swap'];
      const keys = ['to', 'was', 'in', 'name', 'before', 'after', 'with', 'x'];
      const any = () =>
        next() < 0.5 ? pick(['/a', '', '/', '/~', '/[', '/[=]', '/b/-1']) : value(1);
      const step = Object.fromEntries(
        [pick(words), ...keys.filter(() => next() < 0.3)].map((key) => [key, any()])
      );
      const done = applySteps(fields(2), [next() < 0.05 ? any() : step]);
      if (!done.ok) expect(STEP_ERRORS).toContain(done.error.code);
    }
  });
});

describe('a file that was edited with another tool', () => {
  const days = ['Kyoto', 'Nara', 'Osaka', 'Kobe'].map((city, index) => ({
    date: `2027-04-1${index}`,
    city,
  }));
  const byDate = { itemKey: (list: string) => (list === '/days' ? 'date' : undefined) };
  it('writes one step for one moved, added or changed item', () => {
    const [first, second, third, last] = days as [
      (typeof days)[0],
      (typeof days)[0],
      (typeof days)[0],
      (typeof days)[0],
    ];
    const steps = (after: YValue) => stepsBetween({ days }, { days: after }, byDate);
    expect(steps([last, first, second, third])).toEqual([
      { move: '/days/[date=2027-04-13]', before: '/days/[date=2027-04-10]' },
    ]);
    expect(steps([first, { date: 'x', city: 'Uji' }, second, third, last])).toEqual([
      { add: { date: 'x', city: 'Uji' }, in: '/days', after: '/days/[date=2027-04-10]' },
    ]);
    expect(steps([...days, { date: 'x', city: 'Uji' }])).toEqual([
      { add: { date: 'x', city: 'Uji' }, in: '/days' },
    ]);
    expect(steps([first, { ...second, city: 'Uji' }, third, last])).toEqual([
      { set: '/days/[date=2027-04-11]/city', to: 'Uji', was: 'Nara' },
    ]);
  });
  it('writes a sorted list as the fewest moves', () => {
    expect(stepsBetween(['Osaka', 'Kyoto', 'Nara'], ['Kyoto', 'Nara', 'Osaka'])).toEqual([
      { move: '/[=Osaka]', after: '/[=Nara]' },
    ]);
  });
  it('does not guess a rename', () => {
    expect(stepsBetween({ hotel: { price: 90 } }, { stay: { price: 90 } })).toEqual([
      { remove: '/hotel' },
      { add: { price: 90 }, in: '', name: 'stay' },
    ]);
  });
});

function randomSteps(seed: number, document: YValue, count: number): Step[] {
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
