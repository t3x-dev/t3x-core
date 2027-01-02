import { describe, expect, it } from 'vitest';
import {
  betweenRules,
  copyPart,
  type Definition,
  editPart,
  editRule,
  editSchema,
  newBetweenRule,
  partRules,
  rulesFor,
  SCHEMA_ACTION_EXAMPLES,
  type SchemaAction,
  schemaParts,
  schemaProblem,
} from '../src/edit';
import { ruleDocs } from '../src/rule-docs';

const date = { type: 'string', format: 'date' };
const trip: Definition = {
  yschema: '0.1',
  name: 'trip',
  nodes: {
    trip: {
      requiredSlots: ['start'],
      warn: { requiredSlots: ['end'] },
      slots: {
        start: date,
        end: date,
        status: {
          type: 'string',
          enum: ['to_book', 'booked'],
          choices: { booked: 'It is paid', to_book: 'Still open' },
        },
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
      children: { notes: { slots: { text: { type: 'string' } } } },
    },
    days: { repeated: true, slots: { hotel: { type: 'string' }, guest: { type: 'string' } } },
    hotels: { repeated: true, slots: { nights: { type: 'integer' } } },
  },
  relationTypes: { stays_in: { from: 'days/*', to: 'hotels/*' } },
  rules: [
    { id: 'order', kind: 'condition', at: 'trip', check: 'on_or_after', fields: ['end', 'start'] },
    { id: 'paid', kind: 'needed_when', at: 'trip', field: 'code', when: 'status', is: ['booked'] },
    {
      id: 'stay',
      kind: 'condition',
      at: 'days/*',
      check: 'points_to',
      fields: ['hotel', '/hotels'],
    },
    { id: 'tone', description: 'Keep trip/start short.' },
  ],
};
const before = structuredClone(trip);

/** The new schema. Every result here is complete, because that is what the package promises. */
function done(action: SchemaAction | SchemaAction[], schema = trip) {
  const result = editSchema(schema, action);
  if (!result.ok) throw new Error(result.reason);
  expect(schemaProblem(result.schema)).toBeUndefined();
  return result.schema;
}
function reason(action: SchemaAction | SchemaAction[], schema = trip) {
  const result = editSchema(schema, action);
  return result.ok ? 'done' : result.reason;
}
const part = (schema: Definition, at: string) =>
  schemaParts(schema).find(({ semanticPath }) => semanticPath === at)!;
const rule = (schema: Definition, id: string) =>
  (schema.rules as Definition[]).find((item) => item.id === id);

it('starts from a complete schema and never changes it', () => {
  expect(schemaProblem(trip)).toBeUndefined();
  done({ action: 'add_value', at: 'trip/status', rule: 'enum', value: 'cancelled' });
  done({ action: 'rename_part', at: 'hotels', name: 'stays' });
  done({ action: 'set_level', id: 'order', level: 'warn' });
  expect(trip).toEqual(before);
});

describe('the values of a rule', () => {
  const at = 'trip/status';
  it('can be added and removed one by one', () => {
    const more = done({ action: 'add_value', at, rule: 'enum', value: 'cancelled' });
    expect(part(more, at).definition.enum).toEqual(['to_book', 'booked', 'cancelled']);
    expect(done({ action: 'add_value', at, rule: 'enum', value: 'booked' })).toEqual(trip);
    // Its meaning goes with it, otherwise the schema would explain a value that is not there.
    const fewer = done({ action: 'remove_value', at, rule: 'enum', value: 'to_book' });
    expect(part(fewer, at).definition).toMatchObject({
      enum: ['booked'],
      choices: { booked: 'It is paid' },
    });
    expect(part(fewer, at).definition.choices).not.toHaveProperty('to_book');
  });
  it('takes the rule away with its last value', () => {
    const none = done([
      { action: 'remove_value', at, rule: 'enum', value: 'to_book' },
      { action: 'remove_value', at, rule: 'enum', value: 'booked' },
    ]);
    expect(part(none, at).definition).toEqual({ type: 'string' });
  });
  it('can be added and removed in Needed when too', () => {
    const more = done({ action: 'add_value', id: 'paid', value: 'to_book' });
    expect(rule(more, 'paid')).toMatchObject({ is: ['booked', 'to_book'] });
    const none = done({ action: 'remove_value', id: 'paid', value: 'booked' });
    expect(rule(none, 'paid')).not.toHaveProperty('is');
    expect(reason({ action: 'add_value', id: 'order', value: 'x' })).toMatch(/needed_when/);
  });
  it('says what it cannot do', () => {
    expect(reason({ action: 'remove_value', at, rule: 'enum', value: 'x' })).toBe(
      '"x" is not one of the values.'
    );
    expect(reason({ action: 'add_value', at, rule: 'maxWords', value: 3 })).toMatch(/one value/);
  });
});

describe('a rule on a field or section', () => {
  const at = 'trip/code';
  it('can be added, changed, switched and removed', () => {
    const set = done({ action: 'set_rule', at, rule: 'maxLength', value: 8 });
    expect(part(set, at).definition).toEqual({ type: 'string', maxLength: 8 });
    const warned = done({ action: 'set_level', at, rule: 'maxLength', level: 'warn' }, set);
    expect(part(warned, at).definition).toEqual({ type: 'string', warn: { maxLength: 8 } });
    const both = done({ action: 'set_rule', at, rule: 'maxLength', value: 20 }, warned);
    expect(part(both, at).definition).toMatchObject({ maxLength: 20, warn: { maxLength: 8 } });
    expect(reason({ action: 'set_level', at, rule: 'maxLength', level: 'error' }, both)).toMatch(
      /Remove one of them first/
    );
    const one = done({ action: 'remove_rule', at, rule: 'maxLength', level: 'error' }, both);
    expect(one).toEqual(warned);
    expect(done({ action: 'remove_rule', at, rule: 'maxLength' }, both)).toEqual(trip);
  });
  it('is required in the same words on a field and on a section', () => {
    const trips = (schema: Definition) => part(schema, 'trip').definition;
    const error = done({ action: 'set_level', at: 'trip/end', rule: 'required', level: 'error' });
    expect(trips(error).requiredSlots).toEqual(['start', 'end']);
    expect(trips(error)).not.toHaveProperty('warn');
    const warn = done({ action: 'set_level', at: 'trip/start', rule: 'required', level: 'warn' });
    expect(trips(warn)).not.toHaveProperty('requiredSlots');
    expect(trips(warn).warn).toEqual({ requiredSlots: ['end', 'start'] });
    const none = done({ action: 'remove_rule', at: 'trip/end', rule: 'required' });
    expect(part(none, 'trip/end').expected).toBeUndefined();
    const section = done({ action: 'set_rule', at: 'days', rule: 'required', value: true });
    expect(part(section, 'days').definition.required).toBe(true);
    const softer = done(
      { action: 'set_level', at: 'days', rule: 'required', level: 'warn' },
      section
    );
    expect(part(softer, 'days').definition.warn).toEqual({ required: true });
    expect(part(softer, 'days').definition).not.toHaveProperty('required');
  });
  it('has to fit the type and the place', () => {
    expect(reason({ action: 'set_rule', at, rule: 'minimum', value: 1 })).toBe(
      'The rule minimum does not fit the type string.'
    );
    expect(reason({ action: 'set_rule', at, rule: 'repeated', value: true })).toMatch(/sections/);
    expect(reason({ action: 'set_rule', at, rule: 'size', value: 1 })).toMatch(/no rule/);
    expect(
      reason({ action: 'set_rule', at, rule: 'provenanceRequired', value: true, level: 'warn' })
    ).toMatch(/always an error/);
    expect(rulesFor('slot', { type: 'integer' })).toContain('minimum');
    expect(rulesFor('slot', { type: 'integer' })).not.toContain('pattern');
    expect(rulesFor('node', {})).toEqual(['required', 'repeated']);
  });
  it('has a page in the guide', () => {
    for (const name of Object.keys(partRules)) expect(ruleDocs).toHaveProperty(name);
  });
  it('takes another type, with a checked format or without', () => {
    const typed = done({ action: 'set_type', at, type: 'string:date' });
    expect(part(typed, at).definition).toEqual(date);
    const plain = done({ action: 'set_type', at, type: 'string' }, typed);
    expect(part(plain, at).definition).toEqual({ type: 'string' });
    expect(reason({ action: 'set_type', at, type: 'string:moon' })).toMatch(/no type/);
  });
  it('may be unfinished only in a draft', () => {
    const action: SchemaAction = { action: 'set_rule', at, rule: 'maxWords', value: 'many' };
    expect(reason(action)).toMatch(/maxWords/);
    expect(editSchema(trip, action, { draft: true }).ok).toBe(true);
  });
});

describe('a section or field', () => {
  it('can be added with its definition, or empty with a free name', () => {
    const named = done({
      action: 'add_part',
      kind: 'slot',
      in: 'days',
      name: 'lunch',
      definition: { type: 'string', maxWords: 5 },
      required: 'warn',
    });
    expect(part(named, 'days/lunch')).toMatchObject({ expected: true, required: false });
    const twice = done([
      { action: 'add_part', kind: 'slot', in: 'days' },
      { action: 'add_part', kind: 'slot', in: 'days' },
    ]);
    expect(part(twice, 'days/new_field_2')).toBeDefined();
    const section = editSchema(trip, { action: 'add_part', kind: 'node', required: 'error' });
    expect(section).toMatchObject({ ok: true, path: '["nodes","new_node"]' });
    expect(reason({ action: 'add_part', kind: 'node', in: 'days' })).toMatch(/repeated section/);
    expect(reason({ action: 'add_part', kind: 'slot' })).toMatch(/must stand in a section/);
  });
  it('keeps its place and its rules when it gets a new name', () => {
    const renamed = done({ action: 'rename_part', at: 'trip/end', name: 'finish' });
    expect(Object.keys(part(renamed, 'trip').definition.slots as object)).toEqual([
      'start',
      'finish',
      'status',
      'code',
      'people',
    ]);
    expect(part(renamed, 'trip/finish').expected).toBe(true);
    expect(rule(renamed, 'order')).toMatchObject({ fields: ['finish', 'start'] });
  });
  it('takes the relations along', () => {
    const stays = done({ action: 'rename_part', at: 'hotels', name: 'stays' });
    expect(stays.relationTypes).toEqual({ stays_in: { from: 'days/*', to: 'stays/*' } });
    expect(rule(stays, 'stay')).toMatchObject({ fields: ['hotel', '/stays'] });
    const moved = done({ action: 'move_part', at: 'hotels', to: 'trip' });
    expect(moved.relationTypes).toEqual({ stays_in: { from: 'days/*', to: 'trip/hotels/*' } });
  });
  it('moves with its whole definition, and is as required as before', () => {
    const moved = done({ action: 'move_part', at: 'trip/end', to: 'trip/notes' });
    expect(part(moved, 'trip/notes/end')).toMatchObject({ definition: date, expected: true });
    expect(part(moved, 'trip').definition).not.toHaveProperty('warn');
    const back = done({ action: 'move_part', at: 'trip/notes', to: '' });
    expect(part(back, 'notes').definition).toEqual(part(trip, 'trip/notes').definition);
  });
  it('refuses a place that cannot hold it', () => {
    expect(reason({ action: 'move_part', at: 'trip', to: 'trip/notes' })).toMatch(/into itself/);
    expect(reason({ action: 'move_part', at: 'hotels', to: 'days' })).toMatch(/repeated section/);
    expect(reason({ action: 'move_part', at: 'trip/code', to: 'days' })).toMatch(/rule paid/);
    expect(reason({ action: 'move_part', at: 'trip/code', to: '' })).toMatch(/in a section/);
    expect(reason({ action: 'rename_part', at: 'trip/end', name: 'two words' })).toMatch(/letter/);
    expect(editSchema(trip, { action: 'rename_part', at: 'trip/end', name: 'start' })).toEqual({
      ok: false,
      code: 'name_taken',
      reason: 'This name is already in use.',
    });
  });
  it('cannot go while a rule or relation reads it', () => {
    expect(reason({ action: 'remove_part', at: 'trip/end' })).toBe(
      'The rule order reads this field. Change or remove that rule first.'
    );
    const free = done({ action: 'remove_between', id: 'stay' });
    expect(reason({ action: 'remove_part', at: 'hotels' }, free)).toMatch(/relation stays_in/);
    const gone = done([
      { action: 'remove_between', id: 'order' },
      { action: 'remove_part', at: 'trip/end' },
    ]);
    expect(part(gone, 'trip').definition).not.toHaveProperty('warn');
  });
  it('asks which one is meant when a section and a field have the same name', () => {
    const twins = { nodes: { a: { slots: { b: {} }, children: { b: { slots: {} } } } } };
    expect(new Set(schemaParts(twins).map(({ path }) => path)).size).toBe(3);
    const remove = { action: 'remove_part', at: 'a/b' } as const;
    expect(reason(remove, twins)).toMatch(/Say which kind/);
    const result = editSchema(twins, { ...remove, kind: 'slot' }, { draft: true });
    expect(result).toMatchObject({ schema: { nodes: { a: { children: { b: {} } } } } });
  });
  it('can be copied from another schema', () => {
    const plan = { yschema: '0.1', name: 'plan', nodes: { plan: { slots: {} } } };
    const copied = copyPart(plan, trip, { at: 'trip/notes', to: 'plan' });
    expect(copied.ok && part(copied.schema, 'plan/notes').definition).toEqual(
      part(trip, 'trip/notes').definition
    );
    expect(copyPart(plan, trip, { at: 'trip/end', to: 'plan' })).toMatchObject({ ok: false });
  });
});

describe('a rule between fields', () => {
  it('can be added for every kind, and the schema accepts it', () => {
    const schema = done({
      action: 'set_function',
      name: 'filled',
      value: {
        says: 'The value is filled in.',
        takes: ['value'],
        check: { '!!': { var: 'value' } },
        examples: { fits: [['a']], breaks: [['']] },
      },
    });
    for (const kind of betweenRules) {
      const made = newBetweenRule(kind, part(schema, 'trip/end'), schemaParts(schema), schema);
      if (typeof made === 'string') throw new Error(made);
      const next = done({ action: 'add_between', rule: made }, schema);
      expect(next.rules).toHaveLength(5);
      if (kind === 'own_function')
        expect(reason({ action: 'remove_function', name: 'filled' }, next)).toMatch(/uses this/);
    }
    expect(done({ action: 'remove_function', name: 'filled' }, schema)).toEqual(trip);
  });
  it('can ask another question, and keeps the fields that still fit', () => {
    const same = done({ action: 'set_check', id: 'order', check: 'same_as' });
    expect(rule(same, 'order')).toMatchObject({ check: 'same_as', fields: ['end', 'start'] });
    const needed = done({ action: 'set_check', id: 'order', check: 'needed_when' });
    expect(rule(needed, 'order')).toEqual({
      id: 'order',
      kind: 'needed_when',
      at: 'trip',
      field: 'end',
      when: 'start',
    });
    const points = done({ action: 'set_check', id: 'order', check: 'points_to' });
    expect(rule(points, 'order')).toMatchObject({ fields: ['end', 'people', 'name'] });
  });
  it('can read other fields in another section', () => {
    const other = done({ action: 'set_field', id: 'paid', position: 1, field: 'end' });
    // The values belonged to the status.
    expect(rule(other, 'paid')).not.toHaveProperty('is');
    const days = done([
      { action: 'set_check', id: 'order', check: 'same_as' },
      { action: 'set_section', id: 'order', section: 'days/*' },
    ]);
    expect(rule(days, 'order')).toMatchObject({ at: 'days/*', fields: ['hotel', 'guest'] });
  });
  it('is an error or a warning', () => {
    const warned = done({ action: 'set_level', id: 'order', level: 'warn' });
    expect(rule(warned, 'order')).toMatchObject({ level: 'warn' });
    expect(done({ action: 'set_level', id: 'order', level: 'error' }, warned)).toEqual(trip);
  });
  it('can be found by its position while its id is not written yet', () => {
    const next = done({ action: 'set_between', id: 3, rule: { id: 'voice' } });
    expect(rule(next, 'voice')).toEqual({ id: 'voice' });
    expect(reason({ action: 'remove_between', id: 'nobody' })).toBe('There is no rule nobody.');
  });
});

it('does all changes or none', () => {
  const result = editSchema(trip, [
    { action: 'rename_part', at: 'trip/end', name: 'finish' },
    { action: 'remove_part', at: 'trip/nothing' },
  ]);
  expect(result).toEqual({ ok: false, reason: 'The schema has no trip/nothing.' });
});

it('changes relations and how strict the schema is', () => {
  const named = done({ action: 'rename_relation', name: 'stays_in', to: 'sleeps_in' });
  expect(Object.keys(named.relationTypes as object)).toEqual(['sleeps_in']);
  expect(done({ action: 'set_mode', mode: 'strict' }).mode).toBe('strict');
  const section = done({ action: 'set_other_fields', at: 'trip', mode: 'strict' });
  expect(part(section, 'trip').definition.mode).toBe('strict');
});

it('changes a proposed field or rule that has no schema around it', () => {
  expect(
    editPart('slot', { type: 'string' }, { action: 'add_value', rule: 'enum', value: 'a' })
  ).toEqual({ ok: true, definition: { type: 'string', enum: ['a'] } });
  expect(editPart('node', {}, { action: 'set_type', type: 'string' }).ok).toBe(false);
  const condition = { id: 'a', kind: 'condition', check: 'same_as', fields: ['x', 'y'] };
  expect(editRule(condition, { action: 'set_field', position: 1, field: 'z' })).toEqual({
    ok: true,
    rule: { ...condition, fields: ['x', 'z'] },
  });
});

describe('what an AI sends', () => {
  it('can follow every example of the guide, in order', () => {
    const start = structuredClone(trip);
    const slots = part(start, 'trip').definition.slots as Definition;
    Object.assign(slots, { goal: { type: 'string' }, start: { type: 'string' } });
    start.rules = [];
    const after = done([...SCHEMA_ACTION_EXAMPLES] as SchemaAction[], start);
    expect(part(after, 'trip/most')).toMatchObject({
      required: true,
      definition: { type: 'number', minimum: 0, description: 'In yen' },
    });
    expect(part(after, 'budget')).toBeUndefined();
  });

  it('changes nothing with an action that does not exist', () => {
    const wrong = [
      { action: 'delete_value', at: 'trip/status', rule: 'enum', value: 'booked' },
      { action: 'delete_value', id: 'paid', value: 'booked' },
      { action: 'set_rule', id: 'paid', rule: 'enum', value: [] },
    ];
    for (const action of wrong)
      expect(reason(action as unknown as SchemaAction)).toMatch(/There is no action/);
  });

  it('changes several things of a part at once and keeps the rest', () => {
    const after = done({
      action: 'change_part',
      at: 'trip',
      definition: {
        description: 'The plan',
        slots: { code: { maxLength: 8 }, note: { type: 'string' } },
      },
      unset: ['warn'],
    });
    const now = part(after, 'trip').definition;
    expect(now).toMatchObject({ description: 'The plan', requiredSlots: ['start'] });
    expect(now).not.toHaveProperty('warn');
    expect(now.slots).toMatchObject({
      code: { type: 'string', maxLength: 8 },
      note: { type: 'string' },
      end: date,
    });
  });

  it('cannot add a second rule with the same id', () => {
    expect(reason({ action: 'add_between', rule: rule(trip, 'order')! })).toMatch(/already a rule/);
  });
});
