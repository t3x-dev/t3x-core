import { describe, expect, it } from 'vitest';
import { normalizeYSchemaObject, SCHEMA_RULE_GUIDE, validateTree } from '../src/index';

/** The principles in the README, each one as something that the package does. */
const read = (slots: Record<string, unknown>, more: Record<string, unknown> = {}) =>
  normalizeYSchemaObject({
    yschema: '0.1',
    name: 'test/trip',
    nodes: { trip: { slots } },
    relationTypes: {},
    rules: [],
    ...more,
  });
const check = (schema: ReturnType<typeof read>, trip: Record<string, unknown>) => {
  const { errors, gaps, warnings = [] } = validateTree({ schema, tree: { trip } });
  return { stops: errors.length + gaps.length, warns: warnings.length };
};
const text = { type: 'string' };

describe('principles of YSchema', () => {
  it('checks rules and never checks meaning', () => {
    const schema = read({
      goal: { ...text, synonyms: ['aim'], examples: ['See Kyoto'], mentioned: ['why we go'] },
    });
    expect(check(schema, { goal: 'Anything else' })).toEqual({ stops: 0, warns: 0 });
  });

  it('holds all rules of a field, each on its own', () => {
    const schema = read({ code: { ...text, minLength: 3, pattern: '^[A-Z]+$' } });
    expect(check(schema, { code: 'ABC' }).stops).toBe(0);
    expect(check(schema, { code: 'AB' }).stops).toBe(1);
    expect(check(schema, { code: 'abc' }).stops).toBe(1);
    expect(check(schema, { code: 'ab' }).stops).toBe(2);
  });

  it('keeps "or" inside one rule', () => {
    const schema = read(
      { status: { enum: ['idea', 'booked', 'paid'] }, reference: text },
      {
        rules: [
          {
            id: 'reference',
            kind: 'needed_when',
            at: 'trip',
            field: 'reference',
            when: 'status',
            is: ['booked', 'paid'],
          },
        ],
      }
    );
    expect(check(schema, { status: 'idea' }).stops).toBe(0);
    expect(check(schema, { status: 'booked' }).stops).toBe(1);
    expect(check(schema, { status: 'paid' }).stops).toBe(1);
  });

  it.each(['anyOf', 'oneOf', 'allOf', 'not'])('refuses a tree of rules with %s', (word) => {
    expect(() => read({ goal: { ...text, [word]: [{ minLength: 3 }] } })).toThrow(word);
    expect(SCHEMA_RULE_GUIDE).toContain(word);
  });

  it('lets one limit be an error and a warning', () => {
    const schema = read({ goal: { ...text, maxWords: 4, warn: { maxWords: 2 } } });
    expect(check(schema, { goal: 'See Kyoto' })).toEqual({ stops: 0, warns: 0 });
    expect(check(schema, { goal: 'See old Kyoto' })).toEqual({ stops: 0, warns: 1 });
    expect(check(schema, { goal: 'See the old Kyoto now' }).stops).toBe(1);
  });

  it('says "one of two fields" with an own function', () => {
    const schema = read(
      { email: text, phone: text, name: text },
      {
        functions: {
          reachable: {
            says: 'A contact has an email or a phone number',
            takes: ['name', 'email', 'phone'],
            check: {
              or: [
                { '!': { var: 'name' } },
                { '!!': { var: 'email' } },
                { '!!': { var: 'phone' } },
              ],
            },
            examples: { fits: [['Mia', 'a', null]], breaks: [['Mia', '', '']] },
          },
        },
        rules: [
          {
            id: 'contact',
            kind: 'condition',
            at: 'trip',
            check: 'reachable',
            fields: ['name', 'email', 'phone'],
          },
        ],
      }
    );
    expect(check(schema, { name: 'Mia', phone: '1' }).stops).toBe(0);
    expect(check(schema, { name: 'Mia' }).stops).toBe(1);
  });

  it('takes other fields unless a section says no', () => {
    expect(check(read({ goal: text }), { note: 'x' })).toEqual({ stops: 0, warns: 1 });
    expect(check(read({ goal: text }, { mode: 'strict' }), { note: 'x' }).stops).toBe(1);
  });
});
