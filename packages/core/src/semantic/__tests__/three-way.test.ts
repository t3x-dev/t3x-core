import { describe, expect, it } from 'vitest';
import { mergeValues } from '../three-way';

describe('mergeValues', () => {
  it('takes a change that one side made and agrees on equal changes', () => {
    expect(mergeValues(1, 1, 2)).toEqual({ value: 2, conflicts: [] });
    expect(mergeValues(1, 2, 1)).toEqual({ value: 2, conflicts: [] });
    expect(mergeValues({ a: 1 }, { a: 2 }, { a: 2 })).toEqual({ value: { a: 2 }, conflicts: [] });
  });

  it('merges mappings entry by entry, including additions and removals', () => {
    expect(mergeValues({ a: 1, b: 1 }, { a: 2, b: 1, c: 3 }, { a: 1 })).toEqual({
      value: { a: 2, c: 3 },
      conflicts: [],
    });
  });

  it('lists each conflict as an escaped pointer and keeps our value there', () => {
    expect(mergeValues({ 'a/b~c': 1, d: 1 }, { 'a/b~c': 2, d: 1 }, { 'a/b~c': 3, d: 4 })).toEqual({
      value: { 'a/b~c': 2, d: 4 },
      conflicts: ['/a~1b~0c'],
    });
    expect(mergeValues({ a: 1 }, {}, { a: 2 })).toEqual({ value: {}, conflicts: ['/a'] });
    expect(mergeValues(1, 2, 3)).toEqual({ value: 2, conflicts: ['/'] });
  });

  it('merges lists only when every version holds the same keys in the same order', () => {
    const list = (...items: Array<[string, number, number]>) =>
      items.map(([key, x, y]) => ({ key, x, y }));
    expect(
      mergeValues(
        list(['a', 1, 1], ['b', 1, 1]),
        list(['a', 2, 1], ['b', 1, 1]),
        list(['a', 1, 3], ['b', 1, 4])
      )
    ).toEqual({ value: list(['a', 2, 3], ['b', 1, 4]), conflicts: [] });
    const moved = mergeValues(
      list(['a', 1, 1], ['b', 1, 1]),
      list(['a', 2, 1], ['b', 1, 1]),
      list(['b', 1, 1], ['a', 1, 1])
    );
    expect(moved.conflicts).toEqual(['/']);
    expect(mergeValues(['x'], ['x', 'y'], ['x', 'z']).conflicts).toEqual(['/']);
  });

  it('treats names of built-in object members as ordinary entries', () => {
    expect(mergeValues({}, { constructor: 1 }, { toString: 2 })).toEqual({
      value: { constructor: 1, toString: 2 },
      conflicts: [],
    });
  });
});
