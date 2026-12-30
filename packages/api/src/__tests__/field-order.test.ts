import { createRepositorySemanticState, yvalueToTrees } from '@t3x-dev/core';
import { describe, expect, it } from 'vitest';
import {
  fieldOrderOfSchema,
  fieldOrderOfValue,
  mergeFieldOrder,
  orderDocument,
  orderValue,
} from '../lib/field-order';

const written = {
  'trip.yaml': { start: 'a', end: 'b', people: [{ name: 'Mia', age: 4 }] },
  stays: { gion: { what: 'Hotel', cost: 9 } },
};
const nodes = {
  'trip.yaml': { slots: { start: {}, end: {}, note: {}, goal: {} } },
  stays: { repeated: true, slots: { what: {}, cost: {} } },
};
const order = mergeFieldOrder(fieldOrderOfSchema(nodes), fieldOrderOfValue(written));

describe('field order', () => {
  it('survives a store that keeps lists but not the order of names', () => {
    expect(JSON.parse(JSON.stringify(order))).toEqual(order);
  });

  it('shows names as written, also in a new entry, and leaves unknown names last', () => {
    const shown = orderValue(
      {
        stays: { gion: { cost: 9, what: 'Hotel' }, osaka: { cost: 1, what: 'Inn' } },
        'trip.yaml': { added: 1, end: 'b', people: [{ age: 4, name: 'Mia' }], start: 'a' },
      },
      order
    );
    expect(JSON.stringify(shown)).toBe(
      '{"trip.yaml":{"start":"a","end":"b","people":[{"name":"Mia","age":4}],"added":1},' +
        '"stays":{"gion":{"what":"Hotel","cost":9},"osaka":{"what":"Inn","cost":1}}}'
    );
  });

  it('never changes what a stored document says or its identity', () => {
    const stored = createRepositorySemanticState({
      trees: yvalueToTrees({ trip: written } as never),
      relations: [],
    }).value as { content: never };
    const shown = orderDocument(stored, [['trip', order]]) as { content: never };
    expect(shown).toEqual(stored);
    expect(JSON.stringify(shown)).not.toBe(JSON.stringify(stored));
    expect(createRepositorySemanticState(shown.content).value).toEqual(stored);
    expect(orderDocument(stored, [])).toBe(stored);
  });
});
