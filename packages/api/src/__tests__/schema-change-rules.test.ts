import type { AssistantSchemaSettingsInput } from '@t3x-dev/api-client';
import { expect, it } from 'vitest';
import { compileConfirmedSchemaChange, schemaChangeTarget } from '../lib/schema-change-contract';

const date = { type: 'string', format: 'date' };
const base = {
  yschema: '0.1',
  name: 'test/trip',
  nodes: {
    trip: { slots: { start: date, end: date, rest_day: date, goal: { type: 'string' } } },
  },
  relationTypes: {},
  rules: [],
};
const rest = {
  says: 'A trip of more than 14 days needs a rest day',
  takes: ['from', 'to', 'rest'],
  check: {
    or: [
      { '<=': [{ days_between: [{ var: 'from' }, { var: 'to' }] }, 14] },
      { '!!': { var: 'rest' } },
    ],
  },
  examples: {
    fits: [['2027-04-01', '2027-04-05', null]],
    breaks: [['2027-04-01', '2027-04-30', '']],
  },
};
const rule = (
  definition: Record<string, unknown>,
  settings: Partial<AssistantSchemaSettingsInput> = {}
): AssistantSchemaSettingsInput => ({
  action: 'add_rule',
  nodePath: '',
  name: 'long_trip',
  definition,
  intent: 'Ask for a rest day on a long trip',
  ...settings,
});
const own = {
  kind: 'condition',
  at: 'trip',
  check: 'rest_on_long_trip',
  fields: ['start', 'end', 'rest_day'],
  function: rest,
};

it('adds a rule and its own function as one change', async () => {
  const change = schemaChangeTarget(base, rule(own));
  expect(change.schema.functions).toEqual({ rest_on_long_trip: rest });
  expect((change.schema.rules as unknown[])[0]).not.toHaveProperty('function');
  // The person who decides sees the function with the rule.
  expect(change.proposedDefinition).toMatchObject({ id: 'long_trip', function: rest });
  await expect(compileConfirmedSchemaChange(base, rule(own))).resolves.toBeTruthy();
});

it('shows the function of a rule that changes, and leaves it out for another check', () => {
  const { schema } = schemaChangeTarget(base, rule(own));
  const warn = schemaChangeTarget(schema, rule({ level: 'warn' }, { action: 'edit_rule' }));
  expect(warn.currentDefinition).toMatchObject({ function: rest });
  expect(warn.proposedDefinition).toMatchObject({ level: 'warn', function: rest });
  const other = schemaChangeTarget(
    schema,
    rule({ check: 'on_or_after', fields: ['end', 'start'] }, { action: 'edit_rule' })
  );
  expect(other.proposedDefinition).toMatchObject({ check: 'on_or_after' });
  expect(other.proposedDefinition).not.toHaveProperty('function');
  expect(other.schema.functions).toEqual({ rest_on_long_trip: rest });
});

it('refuses a function without examples, with a wrong example, or under a name in use', async () => {
  const { examples: _examples, ...bare } = rest;
  expect(() => schemaChangeTarget(base, rule({ ...own, function: bare }))).toThrow(
    /needs examples/
  );
  const wrong = { ...rest, examples: { ...rest.examples, breaks: rest.examples.fits } };
  await expect(
    compileConfirmedSchemaChange(base, rule({ ...own, function: wrong }))
  ).rejects.toThrow(/INVALID_SCHEMA/);
  const { schema } = schemaChangeTarget(base, rule(own));
  expect(() =>
    schemaChangeTarget(
      schema,
      rule({ ...own, function: { ...rest, says: 'Another rule' } }, { name: 'second' })
    )
  ).toThrow(/another rule uses the function/);
});

it('takes a limit that only warns, and the meaning of a field', () => {
  const change = schemaChangeTarget(
    base,
    rule(
      { maxWords: 12, warn: { maxWords: 6 }, synonyms: ['aim'], mentioned: ['why we go'] },
      { action: 'edit_slot', nodePath: 'trip', name: 'goal' }
    )
  );
  expect(change.proposedDefinition).toEqual({
    type: 'string',
    maxWords: 12,
    warn: { maxWords: 6 },
    synonyms: ['aim'],
    mentioned: ['why we go'],
  });
});

it('lets rules follow a renamed field, and a confirmed card replaces the whole definition', () => {
  const dates = { kind: 'condition', at: 'trip', check: 'on_or_after', fields: ['end', 'start'] };
  const { schema } = schemaChangeTarget(base, rule(dates));
  const part = { nodePath: 'trip', name: 'end' };
  const renamed = schemaChangeTarget(
    schema,
    rule({}, { ...part, action: 'rename_slot', newName: 'last_day' })
  );
  expect(renamed.proposedDefinition).toEqual(date);
  expect((renamed.schema.rules as unknown[])[0]).toMatchObject({ fields: ['last_day', 'start'] });
  expect(() => schemaChangeTarget(schema, rule({}, { ...part, action: 'remove_slot' }))).toThrow(
    /rule long_trip reads this field/
  );
  const edit = { action: 'edit_slot', nodePath: 'trip', name: 'goal' } as const;
  const described = schemaChangeTarget(base, rule({ description: 'Why' }, edit));
  expect(described.proposedDefinition).toEqual({ type: 'string', description: 'Why' });
  const whole = rule({ type: 'string' }, { ...edit, definitionMode: 'replace', required: true });
  const replaced = schemaChangeTarget(described.schema, whole);
  expect(replaced.proposedDefinition).toEqual({ type: 'string' });
  expect(replaced.schema.nodes).toMatchObject({ trip: { requiredSlots: ['goal'] } });
});
