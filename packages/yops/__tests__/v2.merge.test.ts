import { describe, expect, it } from 'vitest';
import type { YValue } from '../src/types';
import { applySteps, type MergeInput, mergeSteps, type Side, type Step } from '../src/v2';
import { sameValue } from '../src/v2/value';
import { maker, randomSteps, singles } from './v2.random';

const trip = {
  budget: 4000,
  owner: 'Ana',
  hotel: { name: 'Aoi', price: 90 },
  food: { lunch: 'ramen' },
  days: [
    { date: '04-10', city: 'Kyoto', n: 1 },
    { date: '04-11', city: 'Nara', n: 1 },
    { date: '04-12', city: 'Osaka', n: 1 },
  ],
  tags: ['spring', 'family', 'train'],
  notes: [{ text: 'Book' }, { text: 'Pack' }],
};
const itemKey = (list: string) => (list === '/days' ? 'date' : undefined);
const day = (date: string) => `/days/[date=${date}]`;
const merge = (ours: Step[], theirs: Step[], more: Partial<MergeInput> = {}) =>
  mergeSteps({ document: trip, ours, theirs, itemKey, ...more });
const apply = (document: YValue, steps: Step[]) => {
  const done = applySteps(document, steps);
  if (!done.ok) throw new Error(done.error.message);
  return done.document;
};
/** The same content, when the order of new items of both sides does not matter. */
const bag = (value: YValue): YValue =>
  Array.isArray(value)
    ? value.map((item) => JSON.stringify(bag(item))).sort()
    : value !== null && typeof value === 'object'
      ? (Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((name) => [name, bag(value[name]!)])
        ) as YValue)
      : value;

const trade: Step[] = [
  { set: `${day('04-10')}/city`, to: 'Nara' },
  { set: `${day('04-11')}/city`, to: 'Kyoto' },
];
const tradeDates: Step[] = [
  { rename: day('04-10'), to: 'temporary' },
  { rename: day('04-11'), to: '04-10' },
  { rename: day('temporary'), to: '04-11' },
];
const tradeDays: Step[] = [
  { move: day('04-10'), after: day('04-12') },
  { move: day('04-12'), before: day('04-11') },
];

describe('changes that fit together', () => {
  const pairs: Record<string, [Step[], Step[], YValue?]> = {
    'budget | owner': [[{ set: '/budget', to: 4500 }], [{ set: '/owner', to: 'Ben' }]],
    'budget | add a tag': [[{ set: '/budget', to: 4500 }], [{ add: 'food', in: '/tags' }]],
    'add a field | add another': [
      [{ add: 'small', in: '', name: 'car' }],
      [{ add: 'yes', in: '', name: 'visa' }],
    ],
    'the same change twice': [[{ set: '/budget', to: 4500 }], [{ set: '/budget', to: 4500 }]],
    'write a section again | change a value in it': [
      [{ set: '/hotel', to: { name: 'Aoi', price: 90, stars: 4 } }],
      [{ set: '/hotel/price', to: 120 }],
    ],
    'day 1 | day 2': [
      [{ set: `${day('04-10')}/city`, to: 'Uji' }],
      [{ set: `${day('04-11')}/city`, to: 'Kobe' }],
    ],
    'two fields of one day': [
      [{ set: `${day('04-10')}/city`, to: 'Uji' }],
      [{ set: `${day('04-10')}/n`, to: 2 }],
    ],
    'add a day | add another day': [
      [{ add: { date: '04-13', city: 'Kobe' }, in: '/days' }],
      [{ add: { date: '04-14', city: 'Himeji' }, in: '/days' }],
    ],
    'add a day in the middle | change a day': [
      [{ add: { date: '04-10b' }, in: '/days', after: day('04-10') }],
      [{ set: `${day('04-12')}/city`, to: 'Kobe' }],
    ],
    'remove a day | change another': [
      [{ remove: day('04-10') }],
      [{ set: `${day('04-11')}/city`, to: 'Kobe' }],
    ],
    'change the date of a day | its city': [
      [{ rename: day('04-11'), to: '04-15' }],
      [{ set: '/days/1/city', to: 'Kobe' }],
    ],
    'order of days | change a day': [
      [{ move: day('04-12'), before: day('04-10') }],
      [{ set: `${day('04-11')}/city`, to: 'Kobe' }],
    ],
    'trade two days | change one': [tradeDays, [{ set: `${day('04-10')}/city`, to: 'Uji' }]],
    'trade two cities | change another city': [trade, [{ set: `${day('04-12')}/city`, to: 'Uji' }]],
    'trade two cities | another field': [trade, [{ set: `${day('04-10')}/n`, to: 2 }]],
    'trade two dates | change a city': [tradeDates, [{ set: '/days/0/city', to: 'Uji' }]],
    'order of tags | add a tag': [
      [{ move: '/tags/[=train]', before: '/tags/[=spring]' }],
      [{ add: 'food', in: '/tags' }],
    ],
    'rename a section | change a value in it': [
      [{ rename: '/hotel', to: 'stay' }],
      [{ set: '/hotel/price', to: 120 }],
      { stay: { name: 'Aoi', price: 120 } },
    ],
    'move a section | change a value in it': [
      [{ move: '/hotel', in: '/food' }],
      [{ set: '/hotel/price', to: 120 }],
      { food: { lunch: 'ramen', hotel: { name: 'Aoi', price: 120 } } },
    ],
    'rename a field | change its value': [
      [{ rename: '/budget', to: 'limit' }],
      [{ set: '/budget', to: 4500 }],
      { limit: 4500 },
    ],
    'rename a section | move it': [
      [{ rename: '/hotel', to: 'stay' }],
      [{ move: '/hotel', in: '/food' }],
      { food: { lunch: 'ramen', stay: { name: 'Aoi', price: 90 } } },
    ],
    'add the same tag': [[{ add: 'food', in: '/tags' }], [{ add: 'food', in: '/tags' }]],
    'add the same section with other fields': [
      [{ add: { size: 's' }, in: '', name: 'car' }],
      [{ add: { price: 50 }, in: '', name: 'car' }],
      { car: { size: 's', price: 50 } },
    ],
    'add a note | change another note': [
      [{ add: { text: 'Call' }, in: '/notes' }],
      [{ set: '/notes/0/text', to: 'Reserve' }],
    ],
  };
  it.each(Object.entries(pairs))('%s', (_, [ours, theirs, wanted]) => {
    const one = merge(ours, theirs);
    const two = merge(theirs, ours);
    if (!one.ok || !two.ok) throw new Error(JSON.stringify([one, two]));
    expect(bag(one.document)).toEqual(bag(two.document));
    if (wanted) return expect(one.document).toMatchObject(wanted as object);
    // What both wanted: one change after the other, in an order that works.
    const tries = [
      [ours, theirs],
      [theirs, ours],
    ].flatMap(([first, second]) => {
      const done = applySteps(trip, [...first!, ...second!]);
      return done.ok ? [JSON.stringify(bag(done.document))] : [];
    });
    const same = JSON.stringify(ours) === JSON.stringify(theirs);
    expect(same ? [JSON.stringify(bag(apply(trip, ours)))] : tries).toContain(
      JSON.stringify(bag(one.document))
    );
  });
});

describe('a question when the sides want different things', () => {
  const clashes: Record<string, [Step[], Step[], string, YValue, YValue]> = {
    'two budgets': [
      [{ set: '/budget', to: 4500 }],
      [{ set: '/budget', to: 5000 }],
      'value /budget',
      { budget: 4500 },
      { budget: 5000 },
    ],
    'remove a day | change it': [
      [{ remove: '/hotel' }],
      [{ set: '/hotel/price', to: 120 }],
      'existence /hotel',
      {},
      { hotel: { name: 'Aoi', price: 120 } },
    ],
    'two names': [
      [{ rename: '/hotel', to: 'stay' }],
      [{ rename: '/hotel', to: 'inn' }],
      'name /hotel',
      { stay: trip.hotel },
      { inn: trip.hotel },
    ],
    'two sections': [
      [{ move: '/budget', in: '/hotel' }],
      [{ move: '/budget', in: '/food' }],
      'section /budget',
      { hotel: { ...trip.hotel, budget: 4000 } },
      { food: { ...trip.food, budget: 4000 } },
    ],
    'two orders': [
      [{ move: day('04-12'), before: day('04-10') }],
      [{ move: day('04-10'), after: day('04-11') }],
      'order /days',
      { days: [trip.days[2]!, trip.days[0]!, trip.days[1]!] },
      { days: [trip.days[1]!, trip.days[0]!, trip.days[2]!] },
    ],
    'each into the other': [
      [{ move: '/hotel', in: '/food' }],
      [{ move: '/food', in: '/hotel' }],
      'section /hotel',
      { food: { ...trip.food, hotel: trip.hotel } },
      { hotel: { ...trip.hotel, food: trip.food } },
    ],
    'trade two cities | correct one': [
      trade,
      [{ set: `${day('04-10')}/city`, to: 'Uji' }],
      `value ${day('04-10')}/city`,
      { days: apply(trip, trade) && (apply(trip, trade) as typeof trip).days },
      {
        days: [
          { ...trip.days[0]!, city: 'Uji' },
          { ...trip.days[1]!, city: 'Kyoto' },
          trip.days[2]!,
        ],
      },
    ],
    'two different things get one name': [
      [{ rename: '/hotel', to: 'stay' }],
      [{ rename: '/food', to: 'stay' }],
      'name /food',
      { stay: trip.hotel, food: trip.food },
      { stay: trip.food, hotel: trip.hotel },
    ],
    'two days get one date': [
      [{ rename: day('04-10'), to: '04-20' }],
      [{ rename: day('04-11'), to: '04-20' }],
      `name ${day('04-11')}`,
      { days: [{ ...trip.days[0]!, date: '04-20' }, trip.days[1]!, trip.days[2]!] },
      { days: [trip.days[0]!, { ...trip.days[1]!, date: '04-20' }, trip.days[2]!] },
    ],
    'a section becomes a text | change in it': [
      [{ set: '/hotel', to: 'Aoi' }],
      [{ add: 4, in: '/hotel', name: 'stars' }],
      'value /hotel',
      { hotel: 'Aoi' },
      { hotel: { ...trip.hotel, stars: 4 } },
    ],
    'a list without names changes on both sides': [
      [{ remove: '/notes/0' }],
      [{ set: '/notes/1/text', to: 'Wash' }],
      'value /notes',
      { notes: [{ text: 'Pack' }] },
      { notes: [{ text: 'Book' }, { text: 'Wash' }] },
    ],
  };
  it.each(Object.entries(clashes))('%s', (_, [ours, theirs, id, mine, other]) => {
    const asked = merge(ours, theirs);
    expect(asked).toMatchObject({ ok: false, questions: [{ id }] });
    for (const [side, wanted] of [
      ['ours', mine],
      ['theirs', other],
    ] as const) {
      const done = merge(ours, theirs, { answers: { [id]: side } });
      expect(done).toMatchObject({ ok: true, document: wanted });
    }
    expect('questions' in asked && asked.questions).toHaveLength(1);
  });
  it('shows what each side wants', () => {
    const asked = merge([{ remove: day('04-10') }], [{ set: `${day('04-10')}/n`, to: 2 }]);
    expect(asked).toEqual({
      ok: false,
      questions: [
        {
          id: `existence ${day('04-10')}`,
          fact: 'existence',
          place: day('04-10'),
          base: trip.days[0],
          theirs: { ...trip.days[0], n: 2 },
        },
      ],
    });
  });
});

it('picks one commit of a branch without the commits before it', () => {
  const done = mergeSteps({
    document: trip,
    itemKey,
    before: [{ rename: '/hotel', to: 'stay' }],
    theirs: [{ set: '/stay/price', to: 120 }],
    ours: [{ set: '/budget', to: 4500 }],
  });
  expect(done).toEqual({
    ok: true,
    document: { ...trip, budget: 4500, hotel: { name: 'Aoi', price: 120 } },
  });
});

it('says which side has a step that cannot be done', () => {
  expect(merge([], [{ remove: '/none' }])).toMatchObject({
    ok: false,
    error: { side: 'theirs', code: 'NOT_FOUND', step: 0 },
  });
});

describe('random changes', { timeout: 30_000 }, () => {
  /** Steps that work one after the other. */
  function change(seed: number, document: YValue, count: number): { steps: Step[]; end: YValue } {
    const steps: Step[] = [];
    let end = document;
    for (let index = 0; steps.length < count && index < count * 8; index++) {
      const [step] = randomSteps(seed * 100 + index, end, 1);
      // To replace the whole document leaves nothing to merge.
      if ('set' in step! && step.set === '') continue;
      const done = applySteps(end, [step!]);
      if (!done.ok) continue;
      steps.push(step!);
      end = done.document;
    }
    return { steps, end };
  }
  const key = { itemKey: () => 'id' };
  const keys = [{}, key];

  it('changes nothing when only one side has changes', () => {
    for (let seed = 0; seed < 500; seed++) {
      const document = maker(seed).fields(3);
      const { steps, end } = change(seed, document, 4);
      for (const more of keys)
        for (const [ours, theirs] of [
          [steps, []],
          [[], steps],
          [steps, steps],
        ] as [Step[], Step[]][]) {
          const done = mergeSteps({ document, ours, theirs, ...more });
          if (!done.ok || !sameValue(done.document, end))
            throw new Error(JSON.stringify({ seed, more, document, ours, theirs, end, done }));
        }
    }
  });

  it('gives both sides the same answer, and keeps every new value', () => {
    let clean = 0;
    let asked = 0;
    for (let seed = 0; seed < 800; seed++) {
      const document = maker(seed).fields(3);
      const ours = change(seed + 10_000, document, 3);
      const theirs = change(seed + 20_000, document, 3);
      for (const more of keys) {
        const one = mergeSteps({ document, ours: ours.steps, theirs: theirs.steps, ...more });
        const two = mergeSteps({ document, ours: theirs.steps, theirs: ours.steps, ...more });
        const fail = (why: string) => {
          throw new Error(
            JSON.stringify({ why, seed, key: 'itemKey' in more, document, ours, theirs, one, two })
          );
        };
        if (one.ok !== two.ok) fail('one side asks');
        if (!one.ok || !two.ok) {
          asked++;
          continue;
        }
        clean++;
        if (!sameValue(bag(one.document), bag(two.document))) fail('other content');
        // A value that one side wrote and that was not there before must arrive.
        const before = new Set(singles(document));
        const result = new Set(singles(one.document));
        for (const value of [...singles(ours.end), ...singles(theirs.end)])
          if (!before.has(value) && !result.has(value)) fail(`lost ${value}`);
      }
    }
    expect(Math.min(clean, asked)).toBeGreaterThan(150);
  });

  it('finishes when every question has an answer', () => {
    for (let seed = 0; seed < 800; seed++) {
      const document = maker(seed).fields(3);
      const ours = change(seed + 10_000, document, 3).steps;
      const theirs = change(seed + 20_000, document, 3).steps;
      const { next } = maker(seed + 5);
      for (const more of keys) {
        const answers: Record<string, Side> = {};
        let done = mergeSteps({ document, ours, theirs, ...more });
        for (let round = 0; 'questions' in done; round++) {
          const open = done.questions.filter(({ id }) => !answers[id]);
          if (!open.length || round > 30)
            throw new Error(JSON.stringify({ seed, more, document, ours, theirs, answers, done }));
          for (const { id } of open) answers[id] = next() < 0.5 ? 'ours' : 'theirs';
          done = mergeSteps({ document, ours, theirs, answers, ...more });
        }
        if (!done.ok) throw new Error(JSON.stringify({ seed, done }));
      }
    }
  });
});
