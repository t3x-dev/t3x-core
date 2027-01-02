import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import {
  applySteps,
  applyYOps,
  isStep,
  pathOfPlace,
  pathsOfStep,
  type Step,
  stepProblem,
  stepsFromOperations,
  type YOp,
  type YValue,
} from '../src';
import { sameValue } from '../src/v2/value';
import { maker } from './v2.random';

type Case = { name: string; input: YValue; ops: YOp[] };
const spec = load(readFileSync(join(__dirname, '..', 'yops.yaml'), 'utf8')) as {
  operations: Record<string, { tests?: Case[] }>;
};

/** The same result as version 1, in the five words only. */
function expectSame(document: YValue, operations: YOp[]) {
  const old = applyYOps(document, operations);
  const written = stepsFromOperations(document, operations);
  expect(written.ok).toBe(old.ok);
  if (!written.ok) return false;
  expect(written.steps.every(isStep)).toBe(true);
  const done = applySteps(document, written.steps);
  expect(done.ok && sameValue(done.document, old.doc as YValue)).toBe(true);
  expect(sameValue(written.document, old.doc as YValue)).toBe(true);
  return true;
}

describe('operations of version 1 as the five words', () => {
  const cases = Object.entries(spec.operations).flatMap(([name, { tests = [] }]) =>
    tests.map((test) => ({ ...test, name: `${name}: ${test.name}` }))
  );
  it('reads the examples of all 18', () => {
    expect(Object.keys(spec.operations)).toHaveLength(18);
    expect(cases.length).toBeGreaterThan(50);
  });
  it.each(cases)('$name', ({ input, ops }) => {
    expectSame(input, ops);
  });

  it('gives the same result for random documents', { timeout: 30_000 }, () => {
    const names = ['a', 'b', 'c', 'd'];
    let done = 0;
    for (let seed = 1; seed <= 3000; seed++) {
      const { next, pick } = maker(seed);
      const value = (depth: number): YValue => {
        const kind = depth ? next() : 0;
        if (kind < 0.35) return pick([1, 2, 'x', 'y', true, null]);
        if (kind < 0.5) return Array.from({ length: 4 }, () => pick([3, 1, 2, 2]));
        return Object.fromEntries(
          names.filter(() => next() < 0.6).map((name) => [name, value(depth - 1)])
        );
      };
      const document = Object.fromEntries(names.map((name) => [name, value(2)]));
      const path = () =>
        Array.from({ length: 1 + Math.floor(next() * 3) }, () => pick(names)).join('/');
      const keys = () => names.filter(() => next() < 0.5);
      const at = { path: path() };
      const operations = [
        { set: { ...at, value: value(1) } },
        { define: at },
        { populate: { ...at, values: { a: value(1), e: 1 } } },
        { append: { ...at, value: value(1) } },
        { drop: at },
        { unset: at },
        { rename: { ...at, to: pick([...names, 'e']) } },
        { move: { from: path(), to: path() } },
        { clone: { from: path(), to: path() } },
        { nest: { ...at, keys: keys(), under: pick([...names, 'e']) } },
        { split: { ...at, into: { e: keys() } } },
        { fold: at },
        { merge: { ...at, keys: keys(), into: pick([...names, 'e']) } },
        { sort: at },
        { unique: at },
        { pick: { ...at, keys: keys() } },
        { omit: { ...at, keys: keys() } },
        { assert: { ...at, exists: true } },
      ] as YOp[];
      for (const operation of operations) done += Number(expectSame(document, [operation]));
    }
    expect(done).toBeGreaterThan(5000);
  });

  const steps = (document: YValue, ...operations: YOp[]) => {
    const written = stepsFromOperations(document, operations);
    return written.ok ? written.steps : written.code;
  };

  it('keeps a rename and a move what they are', () => {
    const document = { trip: { hotel: { price: 90 }, days: [{ id: '1', n: 1 }, { id: 2 }] } };
    expect(steps(document, { rename: { path: 'trip/hotel', to: 'stay' } })).toEqual([
      { rename: '/trip/hotel', to: 'stay' },
    ]);
    expect(steps(document, { move: { from: 'trip/hotel', to: 'trip/stay' } })).toEqual([
      { rename: '/trip/hotel', to: 'stay' },
    ]);
    expect(steps(document, { move: { from: 'trip/hotel', to: 'old/places/hotel' } })).toEqual([
      { add: {}, in: '', name: 'old' },
      { add: {}, in: '/old', name: 'places' },
      { move: '/trip/hotel', in: '/old/places' },
    ]);
    expect(steps(document, { move: { from: 'trip/days/[id=1]/n', to: 'count' } })).toEqual([
      { move: '/trip/days/[id="1"]/n', in: '', name: 'count' },
    ]);
  });

  it('writes only the part that changed', () => {
    const document = { a: { b: 1, 'c/d': [3, 1] } };
    expect(steps(document, { set: { path: 'a', value: { b: 2, 'c/d': [3, 1] } } })).toEqual([
      { set: '/a/b', to: 2, was: 1 },
    ]);
    expect(steps(document, { append: { path: 'a/"c/d"', value: 5 } })).toEqual([
      { add: 5, in: '/a/c~1d' },
    ]);
    expect(steps(document, { assert: { path: 'a/b', equals: 1 } })).toEqual([]);
    expect(steps(document, { assert: { path: 'a/b', equals: 2 } })).toBe('ASSERTION_FAILED');
  });

  it('names an item the way the operation named it', () => {
    const document = {
      days: [
        { date: 'a', city: 'Rome' },
        { date: 'b', city: 'Oslo' },
      ],
    };
    expect(steps(document, { set: { path: 'days/[date=b]/city', value: 'Bergen' } })).toEqual([
      { set: '/days/[date=b]/city', to: 'Bergen', was: 'Oslo' },
    ]);
    expect(steps(document, { drop: { path: 'days/[date=a]' } })).toEqual([
      { remove: '/days/[date=a]' },
    ]);
    expect(steps(document, { set: { path: 'days/[1]/city', value: 'Bergen' } })).toEqual([
      { set: '/days/1/city', to: 'Bergen', was: 'Oslo' },
    ]);
    const shared = {
      days: [
        { date: 'a', n: 1 },
        { date: 'a', n: 2 },
      ],
    };
    expect(steps(shared, { set: { path: 'days/[date=a]/n', value: 3 } })).toEqual([
      { set: '/days/0/n', to: 3, was: 1 },
    ]);
  });

  it('takes the five words as they are, also between old operations', () => {
    const written = stepsFromOperations({ a: 1 }, [
      { rename: '/a', to: 'b' },
      { set: { path: 'b', value: 2 } },
    ]);
    expect(written).toEqual({
      ok: true,
      steps: [
        { rename: '/a', to: 'b' },
        { set: '/b', to: 2, was: 1 },
      ],
      document: { b: 2 },
    });
    expect(stepsFromOperations({}, [{ set: '/a', to: 1 }])).toMatchObject({
      ok: false,
      index: 0,
      code: 'NOT_FOUND',
    });
  });
});

describe('steps as paths that pages show', () => {
  it.each([
    ['', ''],
    ['/trip/budget', 'trip/budget'],
    ['/a~1b/c d', '"a/b"/c d'],
    ['/days/0/city', 'days/[0]/city'],
    ['/days/[date=2027-04-10]/city', 'days/[date=2027-04-10]/city'],
    ['/users/[id="1"]', 'users/[id=1]'],
    ['/tags/[=spring]', 'tags'],
    ['/users/[id=a~1b]/name', 'users'],
  ])('%s', (place, path) => expect(pathOfPlace(place)).toBe(path));

  it.each<[Step, string[]]>([
    [{ set: '/a/b', to: 1 }, ['a/b']],
    [{ add: 1, in: '/a', name: 'x/y' }, ['a/"x/y"']],
    [{ add: 1, in: '/a' }, ['a']],
    [{ remove: '/a' }, ['a']],
    [{ rename: '/a/b', to: 'c' }, ['a/b']],
    [{ move: '/a/b', in: '/c' }, ['a/b', 'c/b']],
    [{ move: '/a/b', in: '', name: 'd' }, ['a/b', 'd']],
    [{ move: '/l/[id=x]', in: '/m' }, ['l/[id=x]', 'm']],
    [{ move: '/l/1', before: '/l/0' }, ['l/[1]']],
  ])('%j', (step, paths) => expect(pathsOfStep(step)).toEqual(paths));
});

describe('the shape of a step, without a document', () => {
  it.each([
    [{ set: '/a', to: 1, was: 2 }, undefined],
    [{ move: '/a', in: '/b', name: 'c' }, undefined],
    [{ set: '/a' }, 'INVALID_STEP'],
    [{ set: 'a', to: 1 }, 'INVALID_PLACE'],
    [{ add: 1, in: 'a' }, 'INVALID_PLACE'],
    [{ add: 1, in: '', name: 2 }, 'INVALID_STEP'],
    [{ move: '/a', after: 'b' }, 'INVALID_PLACE'],
    [{ set: '/a', to: undefined }, 'INVALID_STEP'],
    [{ set: '/a', to: Number.NaN }, 'INVALID_VALUE'],
    [{ drop: { path: 'a' } }, 'INVALID_STEP'],
    ['text', 'INVALID_STEP'],
  ])('%j', (step, code) => expect(stepProblem(step)?.code).toBe(code));
});
