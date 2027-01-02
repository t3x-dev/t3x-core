import type { NativeYValue, ProposalGenerationDraftV1 } from '@t3x-dev/core';
import { describe, expect, it } from 'vitest';
import { outOfScopeOperation } from '../lib/proposal-generation-trial';
import { changesInSteps, matchOperationsToChanges } from '../lib/proposal-operation-intent';

type Change = ProposalGenerationDraftV1['changes'][number];
const slots = '/content/trees/[key=doc]/slots';

function match(
  before: Record<string, NativeYValue>,
  operations: unknown[],
  claimedOrigin: Change['claimedOrigin'] = 'inferred'
) {
  const doc = { content: { trees: [{ key: 'doc', slots: before, children: [] }] } };
  const change = { id: 'a', claimedOrigin, operations } as unknown as Change;
  return matchOperationsToChanges([change], doc)[0]!.operations;
}
const set = (path: string, to: NativeYValue, was?: NativeYValue) => ({
  set: `${slots}/${path}`,
  to,
  ...(was === undefined ? {} : { was }),
});
const add = (value: NativeYValue, path: string, name?: string) => ({
  add: value,
  in: `${slots}${path}`,
  ...(name === undefined ? {} : { name }),
});
const remove = (path: string) => ({ remove: `${slots}/${path}` });

describe('operations say what changed', () => {
  const web = { name: 'web', image: 'nginx:1.27', ports: [80] };
  const log = { name: 'log', image: 'fluent:3' };

  it.each<[string, NativeYValue, NativeYValue, unknown[]]>([
    ['an added entry', ['read', 'search'], ['read', 'search', 'close'], [add('close', '/list')]],
    [
      'removed entries',
      ['a', 'b', 'c', 'd'],
      ['a', 'c'],
      [remove('list/[=b]'), remove('list/[=d]')],
    ],
    [
      'one field of a named entry',
      [web, log],
      [{ ...web, image: 'nginx:1.28' }, log],
      [set('list/[name=web]/image', 'nginx:1.28', 'nginx:1.27')],
    ],
    [
      'an edit, a removal and an addition together',
      [web, log],
      [
        { ...web, image: 'nginx:1.28' },
        { name: 'db', image: 'postgres' },
      ],
      [
        set('list/[name=web]/image', 'nginx:1.28', 'nginx:1.27'),
        remove('list/[name=log]'),
        add({ name: 'db', image: 'postgres' }, '/list'),
      ],
    ],
    [
      'one key of a mapping',
      { cpu: '1', memory: '2', old: 'x' },
      { cpu: '1', memory: '4' },
      [set('list/memory', '4', '2'), remove('list/old')],
    ],
    [
      'a name that holds a slash',
      { 'a/b': 'x', c: 'y' },
      { 'a/b': 'z', c: 'y' },
      [set('list/a~1b', 'z', 'x')],
    ],
    [
      'one entry of a list without names',
      [{ port: 80 }, { port: 90, tls: true }],
      [{ port: 80 }, { port: 91, tls: true }],
      [set('list/1/port', 91, 90)],
    ],
    [
      'entries by number when two share a name',
      [web, web],
      [web, { ...web, image: 'x' }, log],
      [set('list/1/image', 'x', 'nginx:1.27'), add(log, '/list')],
    ],
    [
      'the order of two entries',
      ['a', 'b', 'c'],
      ['b', 'a', 'c'],
      [{ move: `${slots}/list/[=a]`, after: `${slots}/list/[=b]` }],
    ],
    [
      'an entry in the middle',
      ['a', 'b'],
      ['a', 'x', 'b'],
      [{ ...add('x', '/list'), after: `${slots}/list/[=a]` }],
    ],
  ])('narrows a whole replacement to %s', (_, before, after, expected) => {
    expect(match({ list: before }, [set('list', after)])).toEqual(expected);
  });

  it.each<[string, NativeYValue, NativeYValue]>([
    ['shares nothing with the old list', ['a', 'b'], ['x', 'y']],
    ['shares nothing with the old mapping', { a: 1 }, { a: 2, b: 3 }],
  ])('keeps the whole value when the edit %s', (_, before, after) => {
    const operations = [set('list', after)];
    expect(match({ list: before }, operations)).toEqual(operations);
  });

  it('reads a removed value that is set elsewhere as a rename or a move', () => {
    const gone = remove('owner');
    expect(match({ owner: 'Kira' }, [gone, add('Kira', '', 'lead')])).toEqual([
      { rename: `${slots}/owner`, to: 'lead' },
    ]);
    const team = { owner: 'Kira', team: { size: 2 } };
    expect(match(team, [add('Kira', '/team', 'lead'), gone])).toEqual([
      { move: `${slots}/owner`, in: `${slots}/team`, name: 'lead' },
    ]);
  });

  it('reads an entry that left one list and arrived in another as a move', () => {
    const lists = { now: [web, log], later: [] };
    expect(match(lists, [remove('now/[name=web]'), add(web, '/later')])).toEqual([
      { move: `${slots}/now/[name=web]`, in: `${slots}/later` },
    ]);
  });

  it('does not read a coincidence as a move', () => {
    const flag = [remove('a'), add(true, '', 'b')];
    expect(match({ a: true }, flag)).toEqual(flag);
    const filled = [remove('a'), set('b', 'same', 'other')];
    expect(match({ a: 'same', b: 'other' }, filled)).toEqual(filled);
    const swap = [set('a', 'two', 'one'), set('b', 'one', 'two')];
    expect(match({ a: 'one', b: 'two' }, swap)).toEqual(swap);
  });

  it('does not let a quote stand in for a removal or a relocation', () => {
    const shorter = [set('list', ['a'])];
    expect(match({ list: ['a', 'b'] }, shorter, 'source_backed')).toEqual(shorter);
    const moved = [remove('owner'), add('Kira', '', 'lead')];
    expect(match({ owner: 'Kira' }, moved, 'source_backed')).toEqual(moved);
  });

  it('follows earlier changes, and keeps operations that already match', () => {
    const doc = { content: { trees: [{ key: 'doc', slots: { list: ['a'] }, children: [] }] } };
    const change = (value: string[]) =>
      ({
        id: value.join(),
        claimedOrigin: 'inferred',
        operations: [set('list', value)],
      }) as unknown as Change;
    const once = matchOperationsToChanges([change(['a', 'b']), change(['a', 'b', 'c'])], doc);
    expect(once.map((item) => item.operations)).toEqual([[add('b', '/list')], [add('c', '/list')]]);
    expect(matchOperationsToChanges(once, doc)).toEqual(once);
  });

  it('allows a relocation in a focused edit only when both places are in scope', () => {
    const [a, b] = [`${slots}/a`, `${slots}/b`];
    const scope = [a, b].map((place) => place.slice(1));
    const move = { move: a, in: slots, name: 'b' };
    expect(outOfScopeOperation([move], scope)).toBe(-1);
    expect(outOfScopeOperation([{ rename: a, to: 'b' }], scope)).toBe(-1);
    expect(outOfScopeOperation([move], scope.slice(1))).toBe(0);
    expect(outOfScopeOperation([{ rename: a, to: 'c' }], scope)).toBe(0);
  });
});

describe('what a model writes becomes the five words', () => {
  const document = { trip: { budget: 1, days: [{ date: 1 }], tags: ['a'] } };
  const written = (...operations: unknown[]) =>
    changesInSteps([{ id: 'a', operations } as unknown as Change], document)[0]!.operations;

  it('accepts a place without its first slash, and an item number in brackets', () => {
    expect(written({ set: 'trip/days/[0]/date', to: 2 })).toEqual([
      { set: '/trip/days/0/date', to: 2 },
    ]);
  });

  it('adds a field that a model set before it was there, but not one that looks misspelled', () => {
    expect(written({ set: '/trip/city', to: 'Oslo' })).toEqual([
      { add: 'Oslo', in: '/trip', name: 'city' },
    ]);
    expect(written({ add: 1, in: '/trip', name: 'budget' })).toEqual([
      { set: '/trip/budget', to: 1 },
    ]);
    const different = { add: 2, in: '/trip', name: 'budget' };
    expect(written(different)).toEqual([different]);
    const misspelled = { set: '/trip/budgett', to: 3 };
    expect(written(misspelled)).toEqual([misspelled]);
  });

  it('writes each change for the document that the earlier ones left', () => {
    expect(
      written({ rename: '/trip/budget', to: 'cost' }, { set: { path: 'trip/cost', value: 5 } })
    ).toEqual([
      { rename: '/trip/budget', to: 'cost' },
      { set: '/trip/cost', to: 5, was: 1 },
    ]);
  });
});
