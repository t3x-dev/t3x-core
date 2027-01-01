import { describe, expect, it } from 'vitest';
import {
  checkRules,
  type RuleFunction,
  type RuleSchema,
  readRuleSchema,
  runRuleExamples,
  uncheckedFormats,
} from '../src/index';

const longTrip: RuleFunction = {
  says: 'A trip of more than 14 days needs a rest day.',
  takes: ['from', 'to', 'rest'],
  check: {
    or: [
      { '<=': [{ days_between: [{ var: 'from' }, { var: 'to' }] }, 14] },
      { '!!': { var: 'rest' } },
    ],
  },
  examples: {
    fits: [
      ['2027-04-10', '2027-04-12', null],
      ['2027-04-01', '2027-04-30', '2027-04-15'],
    ],
    breaks: [['2027-04-01', '2027-04-30', null]],
  },
};
const date = { type: 'string', format: 'date' } as const;
const trip = readRuleSchema({
  type: 'object',
  required: ['start', 'end', 'status'],
  additionalProperties: false,
  properties: {
    start: { ...date, semantic: { description: 'The first day', ask: 'When do you leave?' } },
    end: date,
    status: { enum: ['to_book', 'booked'], semantic: { choices: { booked: 'Paid' } } },
    reference: { type: 'string' },
    rest_day: date,
    goal: { type: 'string', warn: { maxWords: 4 } },
    hotel: { type: 'string' },
    hotels: {
      type: 'array',
      itemKey: 'name',
      items: { type: 'object', properties: { name: { type: 'string' } } },
    },
  },
  if: { properties: { status: { const: 'booked' } }, required: ['status'] },
  // biome-ignore lint/suspicious/noThenProperty: `then` is a word of JSON Schema.
  then: { required: ['reference'] },
  rules: [
    { on_or_after: ['end', 'start'] },
    { long_trip_rest: ['start', 'end', 'rest_day'] },
    { points_to: ['hotel', 'hotels', 'name'] },
  ],
  functions: { long_trip_rest: longTrip },
});
const good = { start: '2027-04-10', end: '2027-04-12', status: 'to_book' };
const found = (schema: RuleSchema, value: unknown) => {
  const { errors, warnings } = checkRules(schema, value);
  return [...errors, ...warnings].map(({ level, path, message }) => `${level} ${path}: ${message}`);
};

describe('conditions between fields', () => {
  it('accepts a document that fits', () => {
    expect(checkRules(trip, good)).toEqual({ fits: true, errors: [], warnings: [] });
  });

  it('compares two fields', () => {
    expect(found(trip, { ...good, end: '2027-04-01' })).toEqual([
      'error end: end must be on or after start (2027-04-10).',
    ]);
  });

  it('needs a field only in one case', () => {
    expect(found(trip, { ...good, status: 'booked' })).toEqual([
      'error reference: reference is required.',
    ]);
    expect(found(trip, { ...good, status: 'booked', reference: 'AB12' })).toEqual([]);
  });

  it('points to an item of a list', () => {
    const hotels = [{ name: 'Gion' }, { name: 'Nara' }];
    expect(found(trip, { ...good, hotels, hotel: 'Nara' })).toEqual([]);
    expect(found(trip, { ...good, hotels, hotel: 'Kobe' })).toEqual([
      'error hotel: hotel names Kobe, which is not in hotels.',
    ]);
  });

  it('points from inside a list to the names of a group at the top', () => {
    const schema = readRuleSchema({
      type: 'object',
      properties: {
        people: { type: 'object', additionalProperties: { type: 'object' } },
        tasks: {
          type: 'array',
          items: {
            type: 'object',
            properties: { owners: { type: 'array', items: { type: 'string' } } },
            rules: [{ points_to: ['owners', '/people'] }],
          },
        },
      },
    });
    expect(
      found(schema, { people: { mia: {}, leo: {} }, tasks: [{ owners: ['mia', 'sam'] }] })
    ).toEqual(['error tasks/0/owners/1: owners item 2 names sam, which is not in people.']);
  });

  it('wants every item to have its own name', () => {
    expect(found(trip, { ...good, hotels: [{ name: 'Gion' }, { name: 'Gion' }, {}] })).toEqual([
      'error hotels/1/name: name "Gion" is used twice, first in item 1.',
      'error hotels/2/name: name is required, because it names the item.',
    ]);
  });

  it('gives one message for one mistake', () => {
    expect(found(trip, { ...good, start: '2027-02-31' })).toEqual([
      'error start: start must be a valid date, such as 2027-04-10.',
    ]);
  });

  it.each([
    ['numbers', 9, 10, true],
    ['written numbers', '9.50', '10.0', true],
    ['money in one currency', '9.50 AUD', '10 AUD', true],
    [
      'the same moment in two time zones',
      '2027-04-10T09:00:00+09:00',
      '2027-04-10T00:00:00Z',
      true,
    ],
    ['the wrong order', 11, 10, false],
    ['money in two currencies', '9 AUD', '10 USD', false],
  ])('compares %s', (_, low, high, fits) => {
    expect(checkRules({ rules: [{ at_most: ['low', 'high'] }] }, { low, high }).fits).toBe(fits);
  });
});

describe('a rule that only warns', () => {
  it('tells about the value and never stops it', () => {
    const result = checkRules(trip, { ...good, goal: 'See the cherry blossom without rushing' });
    expect(result.fits).toBe(true);
    expect(result.warnings).toMatchObject([
      { level: 'warn', word: 'maxWords', path: 'goal', message: 'goal must have at most 4 words.' },
    ]);
  });

  it('can stand beside an error for the same word', () => {
    const schema = readRuleSchema({
      type: 'object',
      properties: { price: { type: 'number', maximum: 100, warn: { maximum: 80 } } },
    });
    expect(found(schema, { price: 90 })).toEqual(['warn price: price must be at most 80.']);
    expect(found(schema, { price: 110 })).toEqual([
      'error price: price must be at most 100.',
      'warn price: price must be at most 80.',
    ]);
  });

  it('works for a missing field, an extra field, a condition and an own function', () => {
    const schema = readRuleSchema({
      type: 'object',
      properties: { start: date, end: date, rest: date, goal: { type: 'string' } },
      warn: {
        required: ['goal'],
        additionalProperties: false,
        if: { required: ['rest'] },
        // biome-ignore lint/suspicious/noThenProperty: `then` is a word of JSON Schema.
        then: { required: ['end'] },
        rules: [{ on_or_after: ['end', 'start'] }, { long_trip_rest: ['start', 'end', 'rest'] }],
      },
      functions: { long_trip_rest: longTrip },
    });
    expect(found(schema, { start: '2027-04-10', rest: '2027-04-11', phone: '1' })).toEqual([
      'warn goal: goal is required.',
      'warn phone: phone is not a field of this schema.',
      'warn end: end is required.',
    ]);
    expect(found(schema, { goal: 'x', start: '2027-04-10', end: '2027-04-01' })).toEqual([
      'warn end: end must be on or after start (2027-04-10).',
    ]);
    expect(found(schema, { goal: 'x', start: '2027-04-10', end: '2027-05-10' })).toEqual([
      'warn start: A trip of more than 14 days needs a rest day.',
    ]);
  });
});

describe('own functions', () => {
  const own = (check: unknown, takes = ['a', 'b']) =>
    readRuleSchema({
      functions: { mine: { says: 'Mine.', takes, check } },
      rules: [{ mine: takes }],
    });

  it('runs on the values of its fields', () => {
    expect(found(trip, { ...good, end: '2027-04-30' })).toEqual([
      'error start: A trip of more than 14 days needs a rest day.',
    ]);
    expect(found(trip, { ...good, end: '2027-04-30', rest_day: '2027-04-20' })).toEqual([]);
  });

  it('holds when a value is missing, as a CHECK in a database does', () => {
    expect(checkRules(own({ '<': [{ var: 'a' }, { var: 'b' }] }), { a: 5 }).fits).toBe(true);
    expect(checkRules(own({ '<': [{ var: 'a' }, { var: 'b' }] }), { a: 5, b: 1 }).fits).toBe(false);
  });

  it('adds up a list, without the noise of binary numbers', () => {
    const total = own({ '==': [{ sum: [{ var: 'a' }, 'price'] }, { var: 'b' }] });
    expect(checkRules(total, { a: [{ price: 0.1 }, { price: 0.2 }], b: 0.3 }).fits).toBe(true);
    expect(checkRules(total, { a: [{ price: 0.1 }], b: 0.3 }).fits).toBe(false);
  });

  it('runs its examples', () => {
    expect(runRuleExamples(longTrip).every(({ correct }) => correct)).toBe(true);
    expect(() =>
      readRuleSchema({
        functions: {
          long_trip_rest: {
            ...longTrip,
            examples: { fits: [], breaks: [['2027-04-10', '2027-04-12', null]] },
          },
        },
      })
    ).toThrow('does not break the rule');
  });

  it.each([
    ['an unknown operation', { eval: ['a'] }, 'unknown operation "eval"'],
    ['a value that it does not take', { var: 'c' }, 'not in takes'],
    ['too many values', { '<': [1, 2, 3] }, 'it takes 2'],
    ['two operations in one pair of braces', { '!': 1, '!!': 1 }, 'exactly one operation'],
    [
      'an endless expression',
      Array.from({ length: 30 }).reduce<unknown>((inner) => ({ '!': inner }), true),
      'nested too deep',
    ],
  ])('refuses %s', (_, check, problem) => {
    expect(() => own(check)).toThrow(problem);
  });

  it('cannot reach what every object has', () => {
    expect(() => own({ constructor: ['a'] })).toThrow('unknown operation');
    expect(checkRules(own({ '!': { var: 'a/constructor' } }), { a: {} }).fits).toBe(true);
  });
});

describe('reading a schema', () => {
  it.each([
    ['an unknown word', { maxWord: 3 }, 'maxWord: is not a word that T3X checks'],
    ['a word of JSON Schema that T3X does not check', { oneOf: [] }, 'oneOf: is not a word'],
    [
      'a limit without an effect',
      { properties: { goal: { type: 'string', minimum: 3 } } },
      'properties/goal/minimum: has no effect on the type string',
    ],
    ['limits that no value fits', { minLength: 4, maxLength: 2 }, 'cannot be more than maxLength'],
    [
      'a condition about an unknown field',
      { properties: { end: {} }, rules: [{ after: ['end', 'begin'] }] },
      'names the unknown field "begin"',
    ],
    ['an unknown condition', { rules: [{ near: ['a', 'b'] }] }, 'is not a condition'],
    ['a broken pattern', { pattern: '(' }, 'must be a pattern that works'],
    ['the meaning of an unknown choice', { enum: ['a'], semantic: { choices: { b: 'B' } } }, '"b"'],
    ['functions inside a part', { properties: { a: { functions: {} } } }, 'stands at the top'],
    [
      'a required field that is not allowed',
      { properties: {}, required: ['a'], additionalProperties: false },
      '"a"',
    ],
  ])('refuses %s', (_, schema, problem) => {
    expect(() => readRuleSchema(schema)).toThrow(problem);
  });

  it('keeps the meaning in one place', () => {
    expect(readRuleSchema({ type: 'string', description: 'The goal', examples: ['Rest'] })).toEqual(
      {
        type: 'string',
        semantic: { description: 'The goal', examples: ['Rest'] },
      }
    );
  });

  it('gives the same schema when it reads its own result', () => {
    expect(readRuleSchema(trip)).toEqual(trip);
  });

  it('names the formats that it does not check', () => {
    expect(
      uncheckedFormats({ properties: { a: { format: 'iri' }, b: { format: 'date' } } })
    ).toEqual(['a']);
  });
});
