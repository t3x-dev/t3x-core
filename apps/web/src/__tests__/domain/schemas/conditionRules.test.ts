import { normalizeYSchemaObject } from '@t3x-dev/yschema';
import { describe, expect, it } from 'vitest';
import {
  conditionFields,
  conditionPlaces,
  conditionSections,
  conditionSentence,
  firstCondition,
  newFunction,
  pointsTo,
} from '@/domain/schemas/conditionRules';
import { functionProblem } from '@/domain/schemas/fieldValidation';
import {
  changeSchemaField,
  moveSchemaField,
  type SchemaDefinition,
  schemaFieldRows,
} from '@/domain/schemas/schemaFieldEditing';
import { rulePaths } from '@/domain/schemas/schemaRules';

const date = { type: 'string', format: 'date' };
const rules = [
  { id: 'order', kind: 'condition', at: 'trip', check: 'on_or_after', fields: ['end', 'start'] },
  { id: 'paid', kind: 'needed_when', at: 'trip', field: 'code', when: 'status', is: ['paid'] },
  { id: 'stay', kind: 'condition', at: 'days/*', check: 'points_to', fields: ['hotel', '/hotels'] },
  {
    id: 'guest',
    kind: 'condition',
    at: 'days/*',
    check: 'points_to',
    fields: ['guest', '/trip/people', 'name'],
  },
];
const definition: SchemaDefinition = {
  yschema: '0.1',
  name: 'Trip',
  nodes: {
    trip: {
      requiredSlots: ['start'],
      warn: { requiredSlots: ['end'] },
      slots: {
        start: date,
        end: date,
        status: { type: 'string', enum: ['open', 'paid'] },
        code: { type: 'string' },
        people: {
          type: 'array',
          itemKey: 'name',
          items: {
            type: 'object',
            properties: { name: { type: 'string' } },
            requiredProperties: ['name'],
          },
        },
      },
    },
    days: { repeated: true, slots: { hotel: { type: 'string' }, guest: { type: 'string' } } },
    hotels: { repeated: true, slots: { nights: { type: 'integer' } } },
  },
  rules,
};
const rows = schemaFieldRows(definition);
const row = (path: string) => rows.find(({ semanticPath }) => semanticPath === path)!;
const ruleOf = (schema: SchemaDefinition, id: string) =>
  (schema.rules as SchemaDefinition[]).find((rule) => rule.id === id);

describe('conditions between fields', () => {
  it('reads as one sentence', () => {
    expect(rules.map((rule) => conditionSentence(rule))).toEqual([
      'end must be on or after start',
      'code is needed when status is paid',
      'hotel must name one of hotels',
      'guest must name one of trip/people',
    ]);
    expect(conditionSentence({ kind: 'condition', check: 'own' }, { own: newFunction })).toBe(
      newFunction.says
    );
  });

  it('knows the places that it reads', () => {
    expect(rules.map(conditionPlaces)).toEqual([
      ['trip/end', 'trip/start'],
      ['trip/code', 'trip/status'],
      ['days/hotel', 'hotels'],
      ['days/guest', 'trip/people'],
    ]);
    expect(rulePaths(rules[3]!, rows)).toEqual(['days/guest', 'trip/people']);
  });

  it('offers only fields that the engine can read', () => {
    expect(conditionSections(rows).map(({ value }) => value)).toEqual([
      'trip',
      'days/*',
      'hotels/*',
    ]);
    const { inside, elsewhere, lists } = conditionFields(rows, 'days/*');
    expect(inside.map(({ value }) => value)).toEqual(['hotel', 'guest']);
    // A field of one of many hotels does not say which hotel.
    expect(elsewhere.map(({ value }) => value)).not.toContain('/hotels/nights');
    expect(lists.map(({ value }) => value)).toEqual(['/trip/people', '/days', '/hotels']);
    expect(pointsTo('guest', lists[0])).toEqual(['guest', '/trip/people', 'name']);
    for (const list of lists.slice(0, 1).concat(lists.slice(2)))
      expect(() =>
        normalizeYSchemaObject({
          ...definition,
          rules: [
            {
              id: 'p',
              kind: 'condition',
              at: 'days/*',
              check: 'points_to',
              fields: pointsTo('guest', list),
            },
          ],
        })
      ).not.toThrow();
  });

  it('starts with a condition that the schema accepts', () => {
    const first = firstCondition(rows)!;
    expect(() =>
      normalizeYSchemaObject({ ...definition, rules: [{ id: 'new', ...first }] })
    ).not.toThrow();
  });
});

describe('a field that a condition reads', () => {
  it('can get a new name, and the condition follows', () => {
    const next = changeSchemaField(definition, row('trip/end'), 'finish', date);
    expect(ruleOf(next, 'order')).toMatchObject({ fields: ['finish', 'start'] });
    expect((next.nodes as Record<string, SchemaDefinition>).trip!.warn).toEqual({
      requiredSlots: ['finish'],
    });
    expect(() => normalizeYSchemaObject(next)).not.toThrow();
    const section = changeSchemaField(definition, row('hotels'), 'stays', row('hotels').definition);
    expect(ruleOf(section, 'stay')).toMatchObject({ fields: ['hotel', '/stays'] });
    expect(() => normalizeYSchemaObject(section)).not.toThrow();
  });

  it('can move, when the condition can still be asked', () => {
    const next = moveSchemaField(definition, row('trip/people'), row('hotels'), 'people');
    expect(ruleOf(next, 'guest')).toBeDefined();
    expect(() => moveSchemaField(definition, row('trip/code'), row('days'))).toThrow(/rule paid/);
  });

  it('cannot be deleted before the rule changes', () => {
    expect(() => changeSchemaField(definition, row('trip/end'), 'end', undefined)).toThrow(
      'The rule order reads this field. Change or remove that rule first.'
    );
    expect(() => changeSchemaField(definition, row('hotels'), 'hotels', undefined)).toThrow(
      /rule stay/
    );
  });

  it('is required, only expected, or neither', () => {
    const trip = (schema: SchemaDefinition) =>
      (schema.nodes as Record<string, SchemaDefinition>).trip!;
    expect(row('trip/end').expected).toBe(true);
    const required = changeSchemaField(definition, row('trip/end'), 'end', date, true);
    expect(trip(required).requiredSlots).toEqual(['start', 'end']);
    expect(trip(required).warn).toBeUndefined();
    const expected = changeSchemaField(definition, row('trip/start'), 'start', date, false, true);
    expect(trip(expected).requiredSlots).toBeUndefined();
    expect(trip(expected).warn).toEqual({ requiredSlots: ['end', 'start'] });
  });
});

it('accepts an own function only when its examples come out right', () => {
  expect(functionProblem('filled', newFunction)).toBeUndefined();
  expect(functionProblem('filled', { ...newFunction, check: { run: 1 } })).toMatch(/run/);
  expect(
    functionProblem('filled', { ...newFunction, examples: { fits: [['']], breaks: [] } })
  ).toMatch(/^examples/);
});
