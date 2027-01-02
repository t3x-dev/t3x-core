import { describe, expect, it } from 'vitest';
import {
  assertNoHiddenEdit,
  type DraftDocument,
  DraftPlacementError,
  type DraftYOp,
  placeDraftEdits,
  placeDraftOperations,
  writtenChanges,
  writtenDocument,
} from '../workspace-authoring';
import { applyDraftYOps } from '../workspace-authoring/document';

const node = (key: string, slots: object, children: object[] = []) => ({ key, slots, children });
const stored = {
  domain: 't3x.dev/semantic-content',
  version: 1,
  content: {
    trees: [
      node('trip_plan', { note: 'draft' }, [
        node('trip.yaml', { end: '2027-04-13', travellers: ['Mia', 'Tom'] }),
        node('days', {}, [
          node('day-1.yaml', { stops: [{ name: 'Gion', cost: 10 }], limits: { cost: 5 } }),
        ]),
        node('a/b', { x: 1 }),
      ]),
    ],
    relations: [],
  },
} as unknown as DraftDocument;
const root = '/content/trees/[key=trip_plan]';

const run = (document: DraftDocument, operations: DraftYOp[]) => {
  const result = applyDraftYOps(document, operations);
  if (!result.ok) throw new Error(result.message);
  return result.doc;
};
const place = (...operations: unknown[]) => placeDraftOperations(stored, operations as DraftYOp[]);

describe('placing edits in a document stored as trees', () => {
  it('writes a field where pages read it', () => {
    const set = `${root}/children/[key=trip.yaml]/slots/end`;
    expect(place({ set: '/trip_plan/trip.yaml/end', to: '2027-04-14' })).toEqual([
      { set, to: '2027-04-14' },
    ]);
    // An edit from before the five words is written with them.
    expect(place({ set: { path: 'trip_plan/trip.yaml/end', value: '2027-04-14' } })).toEqual([
      { set, to: '2027-04-14', was: '2027-04-13' },
    ]);
  });

  it('accepts a path without the name of the document', () => {
    const added = [{ add: 'Ana', in: `${root}/children/[key=trip.yaml]/slots/travellers` }];
    expect(place({ add: 'Ana', in: '/trip.yaml/travellers' })).toEqual(added);
    expect(place({ append: { path: 'trip.yaml/travellers', value: 'Ana' } })).toEqual(added);
  });

  it('completes an added entry that leaves out its empty parts', () => {
    const list = `${root}/children/[key=days]/children`;
    const whole = node('day-2.yaml', { title: 'Rest' });
    const short = { key: 'day-2.yaml', slots: { title: 'Rest' } };
    expect(place({ add: short, in: list })).toEqual([{ add: whole, in: list }]);
    expect(place({ add: short, in: `${root}/children/[key=days]` })).toEqual([
      { add: whole, in: list },
    ]);
    // The same entry, in the section the way pages name it.
    for (const section of ['/trip_plan/days', '/days'])
      expect(writtenDocument(run(stored, place({ add: short, in: section })))).toEqual(
        writtenDocument(run(stored, [{ add: whole, in: list } as DraftYOp]))
      );
    // Also for the entries inside it.
    expect(
      place({ add: { key: 'week-2', children: [{ key: 'day-8.yaml', slots: {} }] }, in: list })
    ).toEqual([{ add: node('week-2', {}, [node('day-8.yaml', {})]), in: list }]);
  });

  it('does not touch a value in a field that looks like an entry', () => {
    const add = { key: 'Nara', slots: { cost: 8 } };
    const stops = `${root}/children/[key=days]/children/[key=day-1.yaml]/slots/stops`;
    expect(place({ add, in: stops })).toEqual([{ add, in: stops }]);
  });

  it('refuses an entry that no page could read', () => {
    expect(() =>
      place({ set: `${root}/children/[key=trip.yaml]`, to: { key: 'trip.yaml' } })
    ).toThrow('An entry needs "key", "slots" and "children". Nothing was saved.');
  });

  it('changes one value inside a list', () => {
    expect(place({ set: '/trip_plan/days/day-1.yaml/stops/[name=Gion]/cost', to: 12 })).toEqual([
      {
        set: `${root}/children/[key=days]/children/[key=day-1.yaml]/slots/stops/[name=Gion]/cost`,
        to: 12,
      },
    ]);
  });

  // Every operation must give what it gives on the document as people see it.
  it.each<[string, unknown[]]>([
    ['a new field', [{ set: { path: 'trip_plan/trip.yaml/city', value: 'Kyoto' } }]],
    ['a new nested file', [{ set: { path: 'trip_plan/days/day-2.yaml/title', value: 'Rest' } }]],
    ['a whole file', [{ set: { path: 'trip_plan/trip.yaml', value: { end: 'x', by: { a: 1 } } } }]],
    ['a field that becomes a group', [{ set: { path: 'trip_plan/note', value: { a: 1 } } }]],
    ['a group that becomes a field', [{ set: { path: 'trip_plan/days', value: 'later' } }]],
    ['a removed field', [{ unset: { path: 'trip_plan/trip.yaml/end' } }]],
    ['a removed file', [{ unset: { path: 'trip_plan/trip.yaml' } }]],
    ['a dropped file', [{ drop: { path: 'trip_plan/days/day-1.yaml' } }]],
    [
      'a group kept in a field',
      [{ set: { path: 'trip_plan/days/day-1.yaml/limits/cost', value: 6 } }],
    ],
    ['a renamed file', [{ rename: { path: 'trip_plan/trip.yaml', to: 'plan.yaml' } }]],
    ['a renamed field', [{ rename: { path: 'trip_plan/trip.yaml/end', to: 'last_day' } }]],
    ['a moved file', [{ move: { from: 'trip_plan/trip.yaml', to: 'trip_plan/days/trip.yaml' } }]],
    ['a copied file', [{ clone: { from: 'trip_plan/trip.yaml', to: 'trip_plan/copy.yaml' } }]],
    [
      'several values',
      [{ populate: { path: 'trip_plan/trip.yaml', values: { end: 'x', from: 'y' } } }],
    ],
    ['an empty group', [{ define: { path: 'trip_plan/later' } }]],
    ['picked fields', [{ pick: { path: 'trip_plan/trip.yaml', keys: ['end'] } }]],
    ['a name with a slash', [{ set: { path: 'trip_plan/"a/b"/x', value: 2 } }]],
    [
      'edits that build on each other',
      [
        { set: { path: 'trip_plan/new.yaml/title', value: 'A' } },
        { set: { path: 'trip_plan/new.yaml/title', value: 'B' } },
        { set: { path: 'trip_plan/new.yaml/rows', value: [1] } },
        { append: { path: 'trip_plan/new.yaml/rows', value: 2 } },
      ],
    ],
  ])('gives the same document for %s', (_name, operations) => {
    const placed = run(stored, place(...operations));
    expect(writtenDocument(placed)).toEqual(run(writtenDocument(stored), operations as DraftYOp[]));
    expect(writtenDocument(placed)).not.toEqual(writtenDocument(stored));
  });

  it('leaves stored paths and other documents alone', () => {
    const edit: DraftYOp = { set: `${root}/slots/note`, to: 'final' };
    expect(placeDraftOperations(stored, [edit])).toEqual([edit]);
    const plain = { set: { path: 'trip/end', value: 1 } } as DraftYOp;
    expect(placeDraftOperations({ trip: {} }, [plain])).toEqual([plain]);
  });

  it('moves an entry between lists by stored paths', () => {
    const move = `${root}/children/[key=trip.yaml]`;
    const placed = placeDraftEdits(stored, [
      { move, in: `${root}/children/[key=days]/children` },
    ] as DraftYOp[]);
    expect(placed.moves).toEqual([
      { from: ['trip_plan', 'trip.yaml'], to: ['trip_plan', 'days', 'trip.yaml'] },
    ]);
    expect(writtenDocument(run(stored, placed.operations))).toEqual(
      run(writtenDocument(stored), [{ move: '/trip_plan/trip.yaml', in: '/trip_plan/days' }])
    );
  });

  it.each([
    '/trip_plan/days',
    '/days',
    '/trip_plan/days/children',
  ])('adds an item to the entry that people see at %s', (path) => {
    const add = node('day-2.yaml', { limits: {} });
    const placed = run(stored, place({ add, in: path }));
    expect(writtenDocument(placed)).toMatchObject({
      trip_plan: { days: { 'day-2.yaml': { limits: {} } } },
    });
    expect(() => place({ add: node('day-1.yaml', {}), in: path })).toThrow(/day-1\.yaml/);
  });

  it('puts an entry into a section that the step names without its list', () => {
    const into = `${root}/children/[key=days]`;
    const edits = (place: string) => [
      { move: `${root}/children/[key=trip.yaml]`, in: place },
      { add: node('notes.yaml', { text: 'x' }), in: place },
    ];
    expect(placeDraftEdits(stored, edits(into) as never)).toEqual(
      placeDraftEdits(stored, edits(`${into}/children`) as never)
    );
  });

  it('moves an entry to the list of another one by the names people see', () => {
    const move = { from: 'trip_plan/trip.yaml', to: 'trip_plan/days/children' };
    const step = { move: '/trip_plan/trip.yaml', in: '/trip_plan/days/children' };
    for (const edit of [{ move }, step])
      expect(placeDraftEdits(stored, [edit] as DraftYOp[]).moves).toEqual([
        { from: ['trip_plan', 'trip.yaml'], to: ['trip_plan', 'days', 'trip.yaml'] },
      ]);
  });

  it('moves an entry into one that the same change adds', () => {
    const list = `${root}/children`;
    const after = run(
      stored,
      place(
        { add: node('old', {}), in: list },
        { move: `${list}/[key=trip.yaml]`, in: `${list}/[key=old]/children` }
      )
    );
    expect(writtenDocument(after)).toMatchObject({
      trip_plan: { old: { 'trip.yaml': { end: '2027-04-13' } } },
    });
  });

  it('names the entries when it cannot find the place', () => {
    expect(() => place({ set: { path: 'trip/end', value: 1 } })).toThrow(
      /no "trip" in "trip_plan".*Nothing was saved.*trip\.yaml.*"trip_plan\/"/
    );
    expect(() => place({ append: { path: 'trip_plan/trip.yaml/nope', value: 1 } })).toThrow(
      DraftPlacementError
    );
  });

  it('refuses a value that no page would show', () => {
    expect(() => place({ set: { path: `${root.slice(1)}/trip.yaml/end`, value: 1 } })).toThrow(
      /no page would show/
    );
    expect(() => place({ set: { path: 'content/note', value: 1 } })).toThrow(/no page would show/);
    const hidden = { ...(stored as object), trip_plan: { end: 1 } } as DraftDocument;
    expect(() => assertNoHiddenEdit(stored, hidden)).toThrow(/no page would show/);
    expect(() => assertNoHiddenEdit(hidden, stored)).not.toThrow();
  });

  it('can clear a value that an earlier edit left beside the document', () => {
    const hidden = { ...(stored as object), trip_plan: { end: 1 } } as DraftDocument;
    const edits = placeDraftOperations(hidden, [{ unset: { path: 'trip_plan' } }]);
    expect(run(hidden, edits)).toEqual(stored);
    expect(placeDraftOperations(hidden, [{ set: '/trip_plan/trip.yaml/end', to: 'x' }])).toEqual([
      { set: `${root}/children/[key=trip.yaml]/slots/end`, to: 'x' },
    ]);
  });

  it('lists changes at the paths that pages show', () => {
    const after = run(stored, place({ set: { path: 'trip.yaml/end', value: '2027-04-14' } }));
    expect(writtenChanges(stored, after)).toEqual([
      { path: 'trip_plan/trip.yaml/end', before: '2027-04-13', after: '2027-04-14' },
    ]);
    expect(writtenChanges({ a: 1 }, { a: 2 })).toBeNull();
  });
});
