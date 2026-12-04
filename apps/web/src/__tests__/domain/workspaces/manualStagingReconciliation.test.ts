import { expect, it } from 'vitest';
import { assertStagedEditsCurrent, stageDraftOps } from '@/domain/workspaces/manualStaging';

it('keeps ungrouped edits usable after unrelated branch updates and rejects overlapping updates', () => {
  const staged = stageDraftOps({ title: 'base', status: 'draft' }, [
    { set: { path: 'title', value: 'local' } },
  ]);
  expect(() =>
    assertStagedEditsCurrent({ title: 'base', status: 'live' }, staged.items)
  ).not.toThrow();
  expect(() => assertStagedEditsCurrent({ title: 'remote', status: 'live' }, staged.items)).toThrow(
    'title'
  );
  expect(staged.items[0].card.after).toBe('local');
});

it('replays a dependent edit only on the confirmed first save and preserves it on conflict', () => {
  const initial = { title: 'A' };
  const {
    items: [first, second],
  } = stageDraftOps(initial, [
    { set: { path: 'title', value: 'B' } },
    { set: { path: 'title', value: 'C' } },
  ]);
  expect(() => assertStagedEditsCurrent(initial, [second!])).toThrow('title');
  const saved = assertStagedEditsCurrent(initial, [first!]);
  expect(assertStagedEditsCurrent(saved, [second!])).toEqual({ title: 'C' });
  expect(() => assertStagedEditsCurrent({ title: 'external' }, [second!])).toThrow('title');
  expect(second!.card).toMatchObject({ before: 'B', after: 'C' });
});
