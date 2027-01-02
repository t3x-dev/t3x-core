import { normalizeYSchemaObject } from '@t3x-dev/yschema';
import { ruleDocs } from '@t3x-dev/yschema/docs';
import { describe, expect, it } from 'vitest';
import { betweenRules, newBetweenRule, ruleExamples } from '@/domain/schemas/ruleGuide';
import { limitNames } from '@/domain/schemas/ruleNames';
import { schemaFieldRows } from '@/domain/schemas/schemaFieldEditing';
import { replaceSharedRule, sharedRules } from '@/domain/schemas/schemaRules';

const date = { type: 'string', format: 'date' };
const trip = {
  yschema: '0.1',
  name: 'trip',
  nodes: {
    trip: {
      slots: {
        start: date,
        end: date,
        status: { enum: ['to_book', 'booked'] },
        hotel: { type: 'string' },
        people: { type: 'integer' },
      },
    },
    hotels: { repeated: true, slots: { nights: { type: 'integer' } } },
  },
  functions: {
    filled: {
      says: 'The value is filled in.',
      takes: ['value'],
      check: { '!!': { var: 'value' } },
      examples: { fits: [['a']], breaks: [['']] },
    },
  },
};
const rows = schemaFieldRows(trip);
const make = (kind: (typeof betweenRules)[number], path: string, schema: object = trip) =>
  newBetweenRule(
    kind,
    rows.find(({ semanticPath }) => semanticPath === path)!,
    schema === trip ? rows : schemaFieldRows(schema as typeof trip),
    schema as typeof trip
  );

describe('the guide on the Schema page', () => {
  it('uses the same name for a limit as every other page', () => {
    for (const [key, name] of Object.entries(limitNames)) expect(ruleDocs[key].name).toBe(name);
  });

  it('shows the values of an example without the section around them', () => {
    expect(ruleExamples(ruleDocs.enum).fits).toEqual([{ status: 'booked' }]);
    // A section without values is still worth showing.
    expect(ruleExamples(ruleDocs.required).breaks).toEqual([{ trip: {} }]);
  });

  it('starts a rule between fields that the schema accepts', () => {
    expect(make('compare', 'trip/end')).toMatchObject({
      check: 'on_or_after',
      fields: ['end', 'start'],
    });
    expect(make('needed_when', 'trip/hotel')).toMatchObject({ when: 'status', is: ['to_book'] });
    for (const kind of betweenRules) {
      const path = kind === 'compare' ? 'trip/end' : 'trip/hotel';
      const rule = make(kind, path);
      expect(typeof rule).toBe('object');
      const next = replaceSharedRule(trip, sharedRules(trip).length, rule as object);
      expect(() => normalizeYSchemaObject(next)).not.toThrow();
    }
  });

  it('says why a rule cannot be added yet', () => {
    expect(make('compare', 'trip/people')).toBe(
      'The section needs another field of the same type.'
    );
    const { functions: _functions, ...bare } = trip;
    expect(make('own_function', 'trip/hotel', bare)).toBe(
      'Write the function in the Rules tab first.'
    );
  });
});
