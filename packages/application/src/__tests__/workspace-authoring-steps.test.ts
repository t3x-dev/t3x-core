import {
  applyNativeYOps,
  createRepositorySemanticState,
  isYOpsStep,
  yopsStepsBetween,
  yvalueToTrees,
} from '@t3x-dev/core';
import { describe, expect, it } from 'vitest';
import {
  createDraftActionLedger,
  currentComposition,
  type DraftActionLedger,
  type DraftDocument,
  type DraftYOp,
  parseDraftActionLedger,
  placeDraftEdits,
  publishDraftAction,
  writtenDocument,
} from '../workspace-authoring';
import { recordDraftAction } from '../workspace-authoring/commands';

const edit = (ledger: DraftActionLedger, actionId: string, operations: DraftYOp[]) => ({
  actionId,
  channel: 'manual' as const,
  actor: { kind: 'human' as const, id: 'person' },
  operations,
  expectedRevision: ledger.compositionRevision,
  publishedAt: '2027-01-01T00:00:00.000Z',
});

const stored = (written: DraftDocument) =>
  createRepositorySemanticState({ trees: yvalueToTrees(written as never), relations: [] })
    .value as unknown as DraftDocument;

describe('a Draft holds the five words', () => {
  const base = createDraftActionLedger({ trip: { budget: 1, tags: ['a'] } });

  it('saves an older operation as the steps it means, and knows a repeated request', () => {
    const request = edit(base, 'first', [
      { set: { path: 'trip/budget', value: 2 } },
      { append: { path: 'trip/tags', value: 'b' } },
      { rename: { path: 'trip/budget', to: 'cost' } },
    ]);
    const saved = publishDraftAction(base, request);
    if (saved.kind !== 'published') throw new Error(saved.kind);
    expect(saved.action.operations).toEqual([
      { set: '/trip/budget', to: 2, was: 1 },
      { add: 'b', in: '/trip/tags' },
      { rename: '/trip/budget', to: 'cost' },
    ]);
    expect(publishDraftAction(saved.ledger, request).kind).toBe('reused');
    expect(parseDraftActionLedger(saved.ledger)).toEqual(saved.ledger);
  });

  it('still reads a Draft that holds older operations, exactly as it was saved', () => {
    const old = recordDraftAction(base, edit(base, 'old', [{ unset: { path: 'trip/budget' } }]));
    if (old.kind !== 'published') throw new Error(old.kind);
    const next = publishDraftAction(
      old.ledger,
      edit(old.ledger, 'new', [{ unset: { path: 'trip/tags' } }])
    );
    if (next.kind !== 'published') throw new Error(next.kind);
    const read = parseDraftActionLedger(next.ledger);
    expect(read.actions.map(({ operations }) => operations)).toEqual([
      [{ unset: { path: 'trip/budget' } }],
      [{ remove: '/trip/tags' }],
    ]);
    expect(currentComposition(read)).toEqual({ trip: {} });
  });

  it('follows an entry through a rename and a move', () => {
    const ledger = createDraftActionLedger({ now: { task: { done: false } }, later: {} });
    const saved = publishDraftAction(
      ledger,
      edit(ledger, 'move', [
        { move: '/now/task', in: '/later' },
        { rename: '/later/task', to: 'job' },
      ])
    );
    if (saved.kind !== 'published') throw new Error(saved.kind);
    const current = saved.ledger.lineage.filter(({ toRevision }) => toRevision === null);
    expect(current.find(({ path }) => path === 'later/job')?.nodeId).toBe('node:now/task');
  });
});

describe('steps with the places that pages show', () => {
  const written: DraftDocument = {
    trip: {
      budget: 1,
      days: [{ date: 1, city: 'Rome' }, { date: 2 }],
      kitchen: { lamp: { on: true }, color: 'red' },
      bath: {},
    },
  };
  const document = stored(written);
  const slots = '/content/trees/[key=trip]/slots';

  it.each<[DraftYOp, DraftYOp[], DraftDocument]>([
    [
      { set: '/trip/budget', to: 2, was: 1 },
      [{ set: `${slots}/budget`, to: 2, was: 1 }],
      { ...written.trip, budget: 2 },
    ],
    [
      { set: '/days/[date=1]/city', to: 'Oslo' },
      [{ set: `${slots}/days/[date=1]/city`, to: 'Oslo' }],
      { ...written.trip, days: [{ date: 1, city: 'Oslo' }, { date: 2 }] },
    ],
    [
      { add: { date: 3 }, in: '/days', before: '/days/[date=2]' },
      [{ add: { date: 3 }, in: `${slots}/days`, before: `${slots}/days/[date=2]` }],
      { ...written.trip, days: [{ date: 1, city: 'Rome' }, { date: 3 }, { date: 2 }] },
    ],
    [
      { rename: '/trip/days/[date=1]/city', to: 'town' },
      [{ rename: `${slots}/days/[date=1]/city`, to: 'town' }],
      { ...written.trip, days: [{ date: 1, town: 'Rome' }, { date: 2 }] },
    ],
  ])('places %j', (step, operations, trip) => {
    const placed = placeDraftEdits(document, [step]);
    expect(placed.operations).toEqual(operations);
    const done = applyNativeYOps(document as never, placed.operations);
    expect(writtenDocument(done.doc as DraftDocument)).toEqual({ trip });
  });

  it('keeps the move of an entry that the stored steps cannot say', () => {
    const placed = placeDraftEdits(document, [
      { move: '/kitchen/lamp', in: '/bath' },
      { rename: '/trip/bath', to: 'bathroom' },
    ]);
    expect(placed.moves).toEqual([
      { from: ['trip', 'kitchen', 'lamp'], to: ['trip', 'bath', 'lamp'] },
      { from: ['trip', 'bath'], to: ['trip', 'bathroom'] },
    ]);
    const done = applyNativeYOps(document as never, placed.operations);
    expect(writtenDocument(done.doc as DraftDocument)).toEqual({
      trip: {
        ...written.trip,
        bath: undefined,
        kitchen: { color: 'red' },
        bathroom: { lamp: { on: true } },
      },
    });
  });

  it('adds a stored item to a section that is named the way pages show it', () => {
    const placed = placeDraftEdits(document, [
      { add: { key: 'sofa', slots: { seats: 3 }, children: [] }, in: '/kitchen/children' },
    ]);
    const done = applyNativeYOps(document as never, placed.operations);
    expect(writtenDocument(done.doc as DraftDocument)).toMatchObject({
      trip: { kitchen: { sofa: { seats: 3 } } },
    });
  });

  it('makes a folder and moves a file into it where a template stores them', () => {
    const before = stored({ shop: { prices: { 'cake.yaml': { plum: 3 } }, open: true } });
    const { operations } = placeDraftEdits(before, [
      { add: {}, in: '/shop', name: 'sweets' },
      { move: '/shop/prices/cake.yaml', in: '/shop/sweets', name: 'plum.yaml' },
      { remove: '/shop/prices' },
    ]);
    const { doc } = applyNativeYOps(before as never, operations as never);
    expect(writtenDocument(doc as DraftDocument)).toEqual({
      shop: { open: true, sweets: { 'plum.yaml': { plum: 3 } } },
    });
  });

  it('reads a path that was copied from a page, and a bracketed item number', () => {
    const plain = { trip: { days: [{ city: 'Rome' }] } };
    expect(placeDraftEdits(plain, [{ set: 'trip/days/[0]/city', to: 'Oslo' }]).operations).toEqual([
      { set: '/trip/days/0/city', to: 'Oslo' },
    ]);
  });

  it('says which entries there are when a place is not in the document', () => {
    expect(() => placeDraftEdits(document, [{ set: '/garden/size', to: 1 }])).toThrow(
      /There is no "garden" in "trip".*budget, days, kitchen, bath/
    );
    expect(() => placeDraftEdits(document, [{ set: '/budget', to: 1, was: 5 }])).toThrow(
      /Somebody changed it/
    );
  });

  it('gives the same document as the steps on the written one, for any change', () => {
    let seed = 7;
    const random = (limit: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % limit;
    };
    const value = (depth: number): DraftDocument => {
      const kind = random(depth > 2 ? 2 : 5);
      if (kind === 0) return random(4);
      if (kind === 1) return ['x', 'y/z', '[=a]', ''][random(4)]!;
      if (kind === 2) return Array.from({ length: random(3) }, () => value(depth + 1));
      return section(depth + 1);
    };
    const section = (depth: number): DraftDocument =>
      Object.fromEntries(
        ['a', 'b', 'c d', 'e/f', '1']
          .filter(() => random(3) > 0)
          .map((name) => [name, value(depth)])
      );
    for (let round = 0; round < 300; round++) {
      const [before, after] = [{ root: section(0) }, { root: section(0) }];
      const steps = yopsStepsBetween(before as never, after as never);
      const { operations } = placeDraftEdits(stored(before), steps);
      expect(operations.every(isYOpsStep)).toBe(true);
      const done = applyNativeYOps(stored(before) as never, operations);
      expect(writtenDocument(done.doc as DraftDocument)).toEqual(after);
    }
  }, 30_000);
});
