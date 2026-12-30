import { describe, expect, it } from 'vitest';
import type { DraftYOp } from '@/domain/workspaces/draftStructure';
import {
  applyDraftOpsToCurrent,
  cardFromDraftOp,
  stageDraftOp,
  stagedManualReason,
  writtenReason,
} from '@/domain/workspaces/manualStaging';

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

const current = { rollout: { allocation: 25, channel: 'stable' } };

describe('manualStaging', () => {
  it('applies each staged op locally and keeps a card per op', () => {
    const staged = stage(current, [
      { set: { path: 'rollout/allocation', value: 30 } },
      { set: { path: 'rollout/regions', value: 'us' } },
    ]);
    expect(staged.current).toEqual({
      rollout: { allocation: 30, channel: 'stable', regions: 'us' },
    });
    expect(staged.items).toHaveLength(2);
    expect(staged.items.map((item) => item.card.path)).toEqual([
      'rollout/allocation',
      'rollout/regions',
    ]);
    expect(staged.items[0]?.card).toMatchObject({ before: 25, after: 30 });
    expect(staged.items[1]?.card).toMatchObject({ after: 'us' });
  });

  it('describes single edits and combined batches', () => {
    const staged = stage(current, [
      { set: { path: 'rollout/allocation', value: 30 } },
      { unset: { path: 'rollout/channel' } },
    ]);
    expect(stagedManualReason(staged.items)).toBe('Manual edits (2)');
    expect(stagedManualReason(staged.items.slice(0, 1))).toBe('set rollout/allocation');
    for (const items of [staged.items, staged.items.slice(0, 1)])
      expect(
        writtenReason({ channel: 'manual', reason: stagedManualReason(items) })
      ).toBeUndefined();
    expect(writtenReason({ channel: 'manual', reason: 'Raise the limit' })).toBe('Raise the limit');
  });

  it('records rename before and after paths', () => {
    const next = applyDraftOpsToCurrent(current, [
      { rename: { path: 'rollout/channel', to: 'lane' } },
    ]);
    expect(
      cardFromDraftOp(current, next, { rename: { path: 'rollout/channel', to: 'lane' } })
    ).toEqual({
      nodeId: 'rollout/lane',
      path: 'rollout/lane',
      beforePath: 'rollout/channel',
      before: 'stable',
      after: 'stable',
    });
  });

  it('reads before and after values through index and match paths', () => {
    const document = {
      content: {
        trees: [{ key: 'candidate', slots: { priority: 'mu' }, children: [] }],
      },
    };
    const [byIndex] = stage(document, [
      { set: { path: 'content/trees/[0]/slots/priority', value: 'must' } },
    ]).items;
    expect(byIndex?.card).toMatchObject({ before: 'mu', after: 'must' });
    const [byKey] = stage(document, [
      { set: { path: 'content/trees/[key=candidate]/slots/priority', value: 'should' } },
    ]).items;
    expect(byKey?.card).toMatchObject({ before: 'mu', after: 'should' });
  });
});

it('keeps every written comment when several edits are saved together', () => {
  const edits = (reasons: (string | undefined)[]) =>
    reasons.map(
      (reason, index) =>
        stageDraftOp({}, { set: { path: `field${index}`, value: 'x' } }, reason).item
    );
  expect(stagedManualReason(edits(['Agreed on Monday', undefined, 'Shorter name']))).toBe(
    'Agreed on Monday\nShorter name'
  );
  expect(stagedManualReason(edits([undefined, undefined]))).toBe('Manual edits (2)');
});
