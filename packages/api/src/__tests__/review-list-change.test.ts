import { describe, expect, it } from 'vitest';
import { reviewListChange } from '../lib/review-list-change';

const section = (key: string, slots: object, children: object[] = []) => ({ key, slots, children });

describe('review list change', () => {
  it('keeps the parts that differ, and the title that names them', () => {
    const base = {
      trees: [
        section('budget', { title: 'Budget', total: 'A$4,500', note: 'Same' }),
        section('hotel', { title: 'Hotel' }),
      ],
      relations: [],
    };
    const draft = {
      relations: [],
      trees: [
        section('budget', { note: 'Same', title: 'Budget', total: 'A$4,700' }),
        section('hotel', { title: 'Hotel' }),
        section('day_4', { title: 'Day 4' }),
      ],
    };
    expect(reviewListChange(base, draft)).toEqual({
      before: { trees: [section('budget', { title: 'Budget', total: 'A$4,500' })] },
      after: {
        trees: [
          section('budget', { title: 'Budget', total: 'A$4,700' }),
          section('day_4', { title: 'Day 4' }),
        ],
      },
    });
  });

  it('keeps null, missing and reordered values apart', () => {
    expect(reviewListChange({ a: null, b: 1 }, { a: 0, c: null })).toEqual({
      before: { a: null, b: 1 },
      after: { a: 0, c: null },
    });
    const first = [{ key: 'a' }, { key: 'b' }];
    const second = [{ key: 'b' }, { key: 'a' }];
    expect(reviewListChange(first, second)).toEqual({ before: first, after: second });
    expect(reviewListChange({ a: 1 }, { a: 1 })).toEqual({ before: {}, after: {} });
  });

  it('names what was moved, as steps that run on the earlier content', () => {
    const base = { now: { list: { rank: 1 } } };
    const draft = { later: { list: { rank: 2 } } };
    const moves = [{ from: 'now/list', to: 'later/list' }];
    expect(reviewListChange(base, draft, moves)?.moves).toEqual(moves);
    expect(reviewListChange(base, draft, [{ from: 'none', to: 'later' }])).not.toHaveProperty(
      'moves'
    );
    expect(reviewListChange(base, draft, null)).not.toHaveProperty('moves');
  });

  it('cuts long text around the first difference and leaves out a very large change', () => {
    const long = 'x'.repeat(1000);
    const change = reviewListChange({ a: `${long}old${long}` }, { a: `${long}new${long}` });
    const { before, after } = change as { before: { a: string }; after: { a: string } };
    expect(before.a).toContain('old');
    expect(after.a).toContain('new');
    expect(before.a.length).toBeLessThan(250);
    const many = Object.fromEntries(
      Array.from({ length: 2000 }, (_, i) => [`field_${i}`, 'value'])
    );
    expect(reviewListChange({}, many)).toBeNull();
  });
});
