import { expect, it } from 'vitest';
import type { DraftYOp } from '@/domain/workspaces/draftStructure';
import { assertStagedEditsCurrent, stageDraftOp } from '@/domain/workspaces/manualStaging';

/** Edits one after another, as a person makes them. */
function stage(current: unknown, operations: readonly DraftYOp[]) {
  const items: ReturnType<typeof stageDraftOp>['item'][] = [];
  for (const operation of operations) {
    const step = stageDraftOp(current, operation);
    current = step.current;
    items.push(step.item);
  }
  return { current, items };
}

it('keeps ungrouped edits usable after unrelated branch updates and rejects overlapping updates', () => {
  const staged = stage({ title: 'base', status: 'draft' }, [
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
  } = stage(initial, [
    { set: { path: 'title', value: 'B' } },
    { set: { path: 'title', value: 'C' } },
  ]);
  expect(() => assertStagedEditsCurrent(initial, [second!])).toThrow('title');
  const saved = assertStagedEditsCurrent(initial, [first!]);
  expect(assertStagedEditsCurrent(saved, [second!])).toEqual({ title: 'C' });
  expect(() => assertStagedEditsCurrent({ title: 'external' }, [second!])).toThrow('title');
  expect(second!.card).toMatchObject({ before: 'B', after: 'C' });
});
