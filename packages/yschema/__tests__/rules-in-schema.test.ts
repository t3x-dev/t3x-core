import { describe, expect, it } from 'vitest';
import {
  compileYSchemaCompositionV2,
  generatePromptContract,
  movePartInRules,
  normalizeYSchemaObject,
  readRuleSchema,
  translateYSchema,
  validateTree,
} from '../src/index';

const date = { type: 'string', format: 'date' };
const definition = {
  yschema: '0.1',
  name: 'trip',
  nodes: {
    trip: {
      required: true,
      requiredSlots: ['start', 'end'],
      warn: { requiredSlots: ['goal'] },
      slots: {
        start: date,
        end: date,
        rest_day: date,
        goal: { type: 'string', maxWords: 20, warn: { maxWords: 4 }, synonyms: ['aim'] },
        status: { enum: ['to_book', 'booked'], choices: { booked: 'Paid' } },
        reference: { type: 'string', gapQuestion: 'What is the booking number?' },
        paid_by: { type: 'string' },
        hotel: { type: 'string' },
      },
    },
    hotels: {
      repeated: true,
      mentioned: ['a place to sleep'],
      slots: { nights: { type: 'integer' } },
    },
  },
  rules: [
    { id: 'order', kind: 'condition', at: 'trip', check: 'on_or_after', fields: ['end', 'start'] },
    {
      id: 'booked',
      kind: 'needed_when',
      at: 'trip',
      field: 'reference',
      when: 'status',
      is: ['booked'],
    },
    {
      id: 'paid',
      kind: 'needed_when',
      at: 'trip',
      field: 'paid_by',
      when: 'reference',
      level: 'warn',
    },
    {
      id: 'hotel',
      kind: 'condition',
      at: 'trip',
      check: 'points_to',
      fields: ['hotel', '/hotels'],
    },
    {
      id: 'rest',
      kind: 'condition',
      at: 'trip',
      check: 'long_trip',
      fields: ['start', 'end', 'rest_day'],
      level: 'warn',
    },
  ],
  functions: {
    long_trip: {
      says: 'A trip of more than 14 days needs a rest day.',
      takes: ['from', 'to', 'rest'],
      check: {
        or: [
          { '<=': [{ days_between: [{ var: 'from' }, { var: 'to' }] }, 14] },
          { '!!': { var: 'rest' } },
        ],
      },
    },
  },
};
const schema = normalizeYSchemaObject(definition);
const good = { start: '2027-04-10', end: '2027-04-12', goal: 'Rest' };
const check = (trip: object) => {
  const {
    valid,
    ready,
    errors,
    gaps,
    warnings = [],
  } = validateTree({
    schema,
    tree: { trip: { ...good, ...trip }, hotels: { gion: { nights: 2 } } },
  });
  const words = (list: { code: string; path: string }[]) =>
    list.map(({ code, path }) => `${code} ${path}`);
  return { valid, ready, stops: words([...errors, ...gaps]), tells: words(warnings) };
};

describe('rules and meaning in a project schema', () => {
  it('accepts what fits', () => {
    expect(check({ hotel: 'gion' })).toEqual({ valid: true, ready: true, stops: [], tells: [] });
  });

  it('stops a commit for a broken rule', () => {
    expect(check({ end: '2027-04-01' })).toMatchObject({
      valid: false,
      stops: ['RULE_BROKEN trip/end'],
    });
    expect(check({ hotel: 'nara' }).stops).toEqual(['RULE_BROKEN trip/hotel']);
    expect(check({ status: 'booked' })).toMatchObject({
      valid: true,
      ready: false,
      stops: ['REQUIRED_SLOT_MISSING trip/reference'],
    });
  });

  it('only tells about a rule that warns', () => {
    expect(
      check({ goal: 'See the late cherry blossom', reference: 'AB12', end: '2027-05-10' })
    ).toEqual({
      valid: true,
      ready: true,
      stops: [],
      tells: [
        'INVALID_LENGTH trip/goal',
        'REQUIRED_SLOT_MISSING trip/paid_by',
        'RULE_BROKEN trip/start',
      ],
    });
    const { ready, warnings } = validateTree({
      schema,
      tree: { trip: { start: '2027-04-10', end: '2027-04-12' } },
    });
    expect(ready).toBe(true);
    expect(warnings).toMatchObject([{ path: 'trip/goal', message: 'goal is required.' }]);
  });

  it('keeps two conditions of the same kind in one place', () => {
    const more = normalizeYSchemaObject({
      ...definition,
      rules: [
        ...definition.rules,
        { id: 'two', kind: 'needed_when', at: 'trip', field: 'hotel', when: 'rest_day' },
        { id: 'three', kind: 'needed_when', at: 'trip', field: 'paid_by', when: 'hotel' },
      ],
    });
    const { gaps } = validateTree({
      schema: more,
      tree: { trip: { ...good, status: 'booked', rest_day: '2027-04-11' } },
    });
    expect(gaps.map(({ path }) => path)).toEqual(['trip/hotel', 'trip/reference']);
  });

  it('gives the same definition when it is read again', () => {
    expect(normalizeYSchemaObject(schema)).toEqual(schema);
  });

  it('can be written as JSON Schema', () => {
    const { schema: written, left } = translateYSchema(schema);
    expect(left).toEqual([]);
    expect(readRuleSchema(written)).toEqual(written);
    expect(written.properties?.trip).toMatchObject({
      rules: [{ on_or_after: ['end', 'start'] }, { points_to: ['hotel', '/hotels'] }],
      if: { required: ['status'], properties: { status: { enum: ['booked'] } } },
      warn: { required: ['goal'], rules: [{ long_trip: ['start', 'end', 'rest_day'] }] },
    });
  });

  it('tells an AI the rules and the meaning', () => {
    const contract = generatePromptContract(schema);
    expect(contract.conditions).toHaveLength(5);
    expect(contract.functions).toEqual({
      long_trip: {
        says: 'A trip of more than 14 days needs a rest day.',
        takes: ['from', 'to', 'rest'],
      },
    });
    expect(contract.nodes[0].slots.find(({ key }) => key === 'goal')).toMatchObject({
      synonyms: ['aim'],
      warn: { maxWords: 4 },
    });
    expect(contract.nodes[1].mentioned).toEqual(['a place to sleep']);
  });

  it.each([
    [
      'an unknown field',
      { rules: [{ ...definition.rules[0], fields: ['end', 'begin'] }] },
      'begin',
    ],
    ['an unknown place', { rules: [{ ...definition.rules[0], at: 'journey' }] }, 'journey'],
    ['an unknown function', { functions: {} }, 'long_trip'],
    ['an unknown level', { rules: [{ ...definition.rules[0], level: 'maybe' }] }, 'level'],
    [
      'a field that is needed but unknown',
      { rules: [{ ...definition.rules[1], field: 'code' }] },
      'code',
    ],
  ])('refuses a rule with %s', (_, change, problem) => {
    expect(() => normalizeYSchemaObject({ ...definition, ...change })).toThrow(problem);
  });

  it('refuses the meaning of a value that is not allowed', () => {
    expect(() =>
      normalizeYSchemaObject({
        yschema: '0.1',
        name: 'x',
        nodes: { a: { slots: { b: { enum: ['one'], choices: { two: 'Second' } } } } },
      })
    ).toThrow('two');
  });

  it('follows a part that gets a new name or a new place', () => {
    const rules = normalizeYSchemaObject({
      yschema: '0.1',
      name: 'days',
      nodes: {
        days: { repeated: true, slots: { a: date, b: date } },
        trip: { slots: { a: date } },
      },
      rules: [
        { id: 'one', kind: 'condition', at: 'days/*', check: 'after', fields: ['b', 'a'] },
        { id: 'two', kind: 'needed_when', at: 'days/*', field: 'b', when: 'a' },
        { id: 'three', kind: 'condition', at: 'days/*', check: 'after', fields: ['a', '/trip/a'] },
      ],
    }).rules!;
    expect(movePartInRules(rules, 'days/a', 'days/start')).toMatchObject([
      { at: 'days/*', fields: ['b', 'start'] },
      { at: 'days/*', field: 'b', when: 'start' },
      { at: 'days/*', fields: ['start', '/trip/a'] },
    ]);
    expect(movePartInRules(rules, 'days', 'plan')).toMatchObject([
      { at: 'plan/*', fields: ['b', 'a'] },
      { at: 'plan/*', field: 'b', when: 'a' },
      { at: 'plan/*', fields: ['a', '/trip/a'] },
    ]);
    expect(movePartInRules(rules, 'trip/a', 'trip/end')[2]).toMatchObject({
      fields: ['a', '/trip/end'],
    });
  });

  it('keeps functions when parts of a schema are put together', async () => {
    const compile = (other: object) =>
      compileYSchemaCompositionV2({
        composition: {
          apiVersion: 't3x.dev/yschema-composition/v2',
          id: 'trip',
          revision: 1,
          status: 'draft',
          modules: [],
        },
        modules: [],
        localContribution: {
          apiVersion: 't3x.dev/yschema-local-contribution/v2',
          id: 'local',
          revision: 1,
          contribution: {
            nodes: schema.nodes,
            rules: schema.rules,
            functions: schema.functions,
            ...other,
          },
        },
      });
    const whole = await compile({});
    expect(whole.report.valid).toBe(true);
    expect(whole.schema.functions).toEqual(schema.functions);
    expect((await compile({ functions: {} })).report.valid).toBe(false);
  });
});
