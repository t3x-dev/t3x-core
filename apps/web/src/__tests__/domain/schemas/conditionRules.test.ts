import { normalizeYSchemaObject } from '@t3x-dev/yschema';
import {
  conditionFields,
  conditionPlaces,
  conditionSections,
  firstCondition,
  newFunction,
  pointsTo,
} from '@t3x-dev/yschema/edit';
import { describe, expect, it } from 'vitest';
import { conditionSentence } from '@/domain/schemas/conditionRules';
import { functionProblem } from '@/domain/schemas/fieldValidation';
import { type SchemaDefinition, schemaFieldRows } from '@/domain/schemas/schemaFieldEditing';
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

it('accepts an own function only when its examples come out right', () => {
  expect(functionProblem('filled', newFunction)).toBeUndefined();
  expect(functionProblem('filled', { ...newFunction, check: { run: 1 } })).toMatch(/run/);
  expect(
    functionProblem('filled', { ...newFunction, examples: { fits: [['']], breaks: [] } })
  ).toMatch(/^examples/);
});
