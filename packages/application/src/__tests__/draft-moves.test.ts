import { describe, expect, it } from 'vitest';
import {
  actionMoves,
  createDraftActionLedger,
  type DraftDocument,
  type DraftYOp,
  draftMoves,
  publishDraftAction,
  simplestMoves,
} from '../workspace-authoring';

function ledgerAfter(base: DraftDocument, ...edits: DraftYOp[][]) {
  return edits.reduce((ledger, operations, index) => {
    const result = publishDraftAction(ledger, {
      actionId: `action-${index}`,
      channel: 'manual',
      actor: { kind: 'human', id: 'human:test' },
      operations,
      expectedRevision: ledger.compositionRevision,
      publishedAt: '2026-01-01T00:00:00.000Z',
    });
    if (result.kind !== 'published') throw new Error(JSON.stringify(result));
    return result.ledger;
  }, createDraftActionLedger(base));
}
const base = { now: { list: { title: 'List', rank: 1 }, link: 'Link' }, other: 'Same' };

describe('moves of a Draft', () => {
  it('follows an item into a new section and through a rename', () => {
    const ledger = ledgerAfter(
      base,
      [{ move: { from: 'now/list', to: 'later/list' } }],
      [{ set: { path: 'later/list/rank', value: 2 } }],
      [{ rename: { path: 'later/list', to: 'backlog' } }]
    );
    expect(draftMoves(ledger)).toEqual([{ from: 'now/list', to: 'later/backlog' }]);
    expect(actionMoves(ledger, ledger.actions[2]!)).toEqual([
      { from: 'later/list', to: 'later/backlog' },
    ]);
    expect(actionMoves(ledger, ledger.actions[1]!)).toEqual([]);
  });

  it('lists what is inside a moved section only when that moved as well', () => {
    const ledger = ledgerAfter(base, [
      { rename: { path: 'now', to: 'next' } },
      { move: { from: 'next/link', to: 'link' } },
      { rename: { path: 'next/list/rank', to: 'order' } },
    ]);
    expect(draftMoves(ledger)).toEqual([
      { from: 'now', to: 'next' },
      { from: 'next/link', to: 'link' },
      { from: 'next/list/rank', to: 'next/list/order' },
    ]);
  });

  it('says nothing when an item came back, was removed, or was written again', () => {
    expect(
      draftMoves(
        ledgerAfter(
          base,
          [{ move: { from: 'now/link', to: 'link' } }],
          [{ move: { from: 'link', to: 'now/link' } }]
        )
      )
    ).toEqual([]);
    expect(
      draftMoves(
        ledgerAfter(base, [{ move: { from: 'now/link', to: 'link' } }, { unset: { path: 'link' } }])
      )
    ).toEqual([]);
    expect(
      draftMoves(
        ledgerAfter(base, [
          { set: { path: 'link', value: 'Link' } },
          { unset: { path: 'now/link' } },
        ])
      )
    ).toEqual([]);
  });

  it('leaves two items that traded places to the ordinary comparison', () => {
    const ledger = ledgerAfter(base, [
      { rename: { path: 'now/list', to: 'held' } },
      { rename: { path: 'now/link', to: 'list' } },
      { rename: { path: 'now/held', to: 'link' } },
    ]);
    expect(draftMoves(ledger)).toEqual([]);
  });

  it('stops at a limit in a huge reorganisation', () => {
    const items = Array.from({ length: 250 }, (_, index) => `item_${index}`);
    const moves = simplestMoves(
      { now: Object.fromEntries(items.map((item) => [item, 1])) },
      items.map((item) => ({ from: `now/${item}`, to: `later/${item}` }))
    );
    expect(moves).toHaveLength(200);
  });
});
