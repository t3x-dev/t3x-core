import type { NativeYValue, ProposalGenerationDraftV1 } from '@t3x-dev/core';
import { describe, expect, it } from 'vitest';
import { outOfScopeOperation } from '../lib/proposal-generation-trial';
import { matchOperationsToChanges } from '../lib/proposal-operation-intent';

type Change = ProposalGenerationDraftV1['changes'][number];
const slots = 'content/trees/[key=doc]/slots';

function match(
  before: Record<string, NativeYValue>,
  operations: unknown[],
  claimedOrigin: Change['claimedOrigin'] = 'inferred'
) {
  const doc = { content: { trees: [{ key: 'doc', slots: before, children: [] }] } };
  const change = { id: 'a', claimedOrigin, operations } as unknown as Change;
  return matchOperationsToChanges([change], doc)[0]!.operations;
}
const set = (path: string, value: NativeYValue) => ({ set: { path: `${slots}/${path}`, value } });

describe('operations say what changed', () => {
  const web = { name: 'web', image: 'nginx:1.27', ports: [80] };
  const log = { name: 'log', image: 'fluent:3' };

  it.each<[string, NativeYValue, NativeYValue, unknown[]]>([
    [
      'an added entry',
      ['read', 'search'],
      ['read', 'search', 'close'],
      [{ append: { path: `${slots}/list`, value: 'close' } }],
    ],
    [
      'removed entries',
      ['a', 'b', 'c', 'd'],
      ['a', 'c'],
      [{ drop: { path: `${slots}/list/[3]` } }, { drop: { path: `${slots}/list/[1]` } }],
    ],
    [
      'one field of a named entry',
      [web, log],
      [{ ...web, image: 'nginx:1.28' }, log],
      [set('list/[name=web]/image', 'nginx:1.28')],
    ],
    [
      'an edit, a removal and an addition together',
      [web, log],
      [
        { ...web, image: 'nginx:1.28' },
        { name: 'db', image: 'postgres' },
      ],
      [
        set('list/[name=web]/image', 'nginx:1.28'),
        { drop: { path: `${slots}/list/[name=log]` } },
        { append: { path: `${slots}/list`, value: { name: 'db', image: 'postgres' } } },
      ],
    ],
    [
      'one key of a mapping',
      { cpu: '1', memory: '2', old: 'x' },
      { cpu: '1', memory: '4' },
      [set('list/memory', '4'), { unset: { path: `${slots}/list/old` } }],
    ],
    [
      'a name that holds a slash',
      { 'a/b': 'x', c: 'y' },
      { 'a/b': 'z', c: 'y' },
      [set('list/"a/b"', 'z')],
    ],
    [
      'one entry of a list without names',
      [{ port: 80 }, { port: 90, tls: true }],
      [{ port: 80 }, { port: 91, tls: true }],
      [set('list/[1]/port', 91)],
    ],
  ])('narrows a whole replacement to %s', (_, before, after, expected) => {
    expect(match({ list: before }, [set('list', after)])).toEqual(expected);
  });

  it.each<[string, NativeYValue, NativeYValue]>([
    ['swaps two entries', ['a', 'b', 'c'], ['b', 'a', 'c']],
    ['swaps two named entries', [web, log], [log, web]],
    ['inserts in the middle', ['a', 'b'], ['a', 'x', 'b']],
    ['shares nothing with the old list', ['a', 'b'], ['x', 'y']],
    ['shares nothing with the old mapping', { a: 1 }, { a: 2, b: 3 }],
    ['has the same name twice', [web, web], [web, { ...web, image: 'x' }, log]],
  ])('keeps the whole value when the edit %s', (_, before, after) => {
    const operations = [set('list', after)];
    expect(match({ list: before }, operations)).toEqual(operations);
  });

  it('reads a removed value that is set elsewhere as a rename or a move', () => {
    const unset = { unset: { path: `${slots}/owner` } };
    expect(match({ owner: 'Kira' }, [unset, set('lead', 'Kira')])).toEqual([
      { rename: { path: `${slots}/owner`, to: 'lead' } },
    ]);
    expect(match({ owner: 'Kira', team: { size: 2 } }, [set('team/lead', 'Kira'), unset])).toEqual([
      { move: { from: `${slots}/owner`, to: `${slots}/team/lead` } },
    ]);
  });

  it('does not read a coincidence, or a filled destination, as a move', () => {
    const flag = [{ unset: { path: `${slots}/a` } }, set('b', true)];
    expect(match({ a: true }, flag)).toEqual(flag);
    const filled = [{ unset: { path: `${slots}/a` } }, set('b', 'same')];
    expect(match({ a: 'same', b: 'other' }, filled)).toEqual(filled);
    const swap = [set('a', 'two'), set('b', 'one')];
    expect(match({ a: 'one', b: 'two' }, swap)).toEqual(swap);
  });

  it('does not let a quote stand in for a removal or a relocation', () => {
    const shorter = [set('list', ['a'])];
    expect(match({ list: ['a', 'b'] }, shorter, 'source_backed')).toEqual(shorter);
    const moved = [{ unset: { path: `${slots}/owner` } }, set('lead', 'Kira')];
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
    expect(once.map((item) => item.operations)).toEqual([
      [{ append: { path: `${slots}/list`, value: 'b' } }],
      [{ append: { path: `${slots}/list`, value: 'c' } }],
    ]);
    expect(matchOperationsToChanges(once, doc)).toEqual(once);
  });

  it('allows a relocation in a focused edit only when both places are in scope', () => {
    const [a, b] = [`${slots}/a`, `${slots}/b`];
    expect(outOfScopeOperation([{ move: { from: a, to: b } }], [a, b])).toBe(-1);
    expect(outOfScopeOperation([{ rename: { path: a, to: 'b' } }], [a, b])).toBe(-1);
    expect(outOfScopeOperation([{ move: { from: a, to: b } }], [b])).toBe(0);
    expect(outOfScopeOperation([{ rename: { path: a, to: 'c' } }], [a, b])).toBe(0);
  });
});
