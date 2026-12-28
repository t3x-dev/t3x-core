import { describe, expect, it } from 'vitest';
import {
  createDraftActionLedger,
  parseDraftActionLedger,
  publishDraftAction,
} from '../workspace-authoring';
import { yValuesEqual } from '../workspace-authoring/replay';

const publish = (ledger: ReturnType<typeof createDraftActionLedger>, operations: unknown[]) => {
  const result = publishDraftAction(ledger, {
    actionId: `action:${ledger.compositionRevision}`,
    channel: 'manual',
    actor: { kind: 'human', id: 'user' },
    operations: operations as never,
    expectedRevision: ledger.compositionRevision,
    publishedAt: '2026-12-28T00:00:00.000Z',
  });
  if (result.kind !== 'published') throw new Error(result.kind);
  return result.ledger;
};
const current = (ledger: ReturnType<typeof createDraftActionLedger>) =>
  new Map(
    ledger.lineage
      .filter((entry) => entry.toRevision === null)
      .map((entry) => [entry.path, entry.nodeId])
  );

describe('Drafts with many files', () => {
  it('moves a folder of 1,000 files and keeps each identity', () => {
    const names = Array.from({ length: 1000 }, (_, index) => `service-${index}.yaml`);
    const folder = Object.fromEntries(names.map((name, size) => [name, { spec: { size } }]));
    const before = createDraftActionLedger({ old: folder, other: {} });
    const moved = publish(before, [
      { move: { from: 'old', to: 'other/new' } },
      { set: { path: 'other/new/service-7.yaml/spec/size', value: 70 } },
    ]);
    const paths = current(moved);
    expect(paths.has('old')).toBe(false);
    expect(paths.size).toBe(current(before).size);
    for (const name of names)
      expect(paths.get(`other/new/${name}/spec/size`)).toBe(
        current(before).get(`old/${name}/spec/size`)
      );
  });

  it('closes the entry a removed path had and opens a new one when it returns', () => {
    const first = createDraftActionLedger({ a: { b: 1 } });
    const back = publish(publish(first, [{ unset: { path: 'a' } }]), [
      { set: { path: 'a', value: { b: 1 } } },
    ]);
    expect(back.lineage.filter((entry) => entry.path === 'a/b')).toEqual([
      { nodeId: 'node:a/b', path: 'a/b', fromRevision: 0, toRevision: 1 },
      { nodeId: 'node:a/b@2:0', path: 'a/b', fromRevision: 2, toRevision: null },
    ]);
  });
});

describe('reading a saved Draft again', () => {
  const saved = () =>
    JSON.parse(
      JSON.stringify(publish(createDraftActionLedger({ a: 1 }), [{ set: { path: 'a', value: 2 } }]))
    );

  it('returns its own copy each time', () => {
    const first = parseDraftActionLedger(saved());
    (first.base as { a: number }).a = 99;
    expect(parseDraftActionLedger(saved())).toEqual(saved());
  });

  it('still rejects a changed lineage after the same Draft was accepted', () => {
    parseDraftActionLedger(saved());
    const changed = saved();
    changed.lineage[0].nodeId = 'node:other';
    expect(() => parseDraftActionLedger(changed)).toThrow('does not match replay');
  });
});

describe('yValuesEqual', () => {
  it.each([
    [{ a: 1, b: [1, { c: null }] }, { b: [1, { c: null }], a: 1 }, true],
    [{ a: 1 }, { a: 1, b: 1 }, false],
    [{ a: 1 }, { b: 1 }, false],
    [[1, 2], [2, 1], false],
    [[], {}, false],
    [0, -0, true],
    [1, '1', false],
    [undefined, null, false],
  ])('compares %j and %j', (left, right, expected) => {
    expect(yValuesEqual(left, right)).toBe(expected);
  });
});
