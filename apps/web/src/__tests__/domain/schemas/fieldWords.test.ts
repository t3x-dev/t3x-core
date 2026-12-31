import { expect, it } from 'vitest';
import {
  fieldSummary,
  ruleWords,
  schemaFieldChanges,
  schemaRowChanges,
  typeWords,
} from '@/domain/schemas/fieldWords';
import { schemaFieldRows } from '@/domain/schemas/schemaFieldEditing';

it.each([
  [{ type: 'string' }, 'Text', []],
  [{ type: 'string', enum: ['todo', 'done'] }, 'Text', ['todo or done']],
  [{ type: 'integer', minimum: 1, maximum: 5 }, 'Whole number', ['1 to 5']],
  [{ type: 'number', minimum: 0 }, 'Number', ['At least 0']],
  [{ type: 'array', maxLength: 3 }, 'List', ['Up to 3 items']],
  [
    { type: 'string', maxLength: 80, maxWords: 9 },
    'Text',
    ['Up to 80 characters', 'Up to 9 words'],
  ],
  [{ const: false, provenanceRequired: true }, 'Any value', ['Always false', 'Needs a source']],
])('says %j in plain words', (definition, type, rules) => {
  expect(typeWords({ kind: 'slot', definition })).toBe(type);
  expect(ruleWords({ definition })).toEqual(rules);
});

it('says whether a section holds one item or many', () => {
  expect(typeWords({ kind: 'node', definition: { repeated: true } })).toBe('Many items');
  expect(typeWords({ kind: 'node', definition: {} })).toBe('One item');
});

it('marks a row by its own change, not by the fields inside it', () => {
  const committed = {
    nodes: {
      task: {
        slots: { title: { type: 'string' }, due: { type: 'string' } },
        requiredSlots: ['title'],
      },
      note: { slots: { body: { type: 'string' } } },
    },
  };
  const draft = {
    nodes: {
      task: {
        slots: { title: { type: 'string' }, owner: { type: 'string' } },
        requiredSlots: [],
      },
      note: { slots: { body: { type: 'string' } }, required: false },
    },
  };
  const { rows, all } = schemaRowChanges(schemaFieldRows(draft), committed);
  expect([...rows.values()].map(({ kind, before }) => [kind, before?.name])).toEqual([
    ['edited', expect.any(String)],
    ['added', undefined],
  ]);
  expect(all.map(({ kind, crumbs }) => `${kind} ${crumbs.join('/')}`)).toEqual([
    'edited task/title',
    'added task/owner',
    'removed task/due',
  ]);
  // The order in which a rule was written down is not a change.
  const [a, b] = [
    { type: 'string', minLength: 1 },
    { minLength: 1, type: 'string' },
  ].map((name) => ({ nodes: { task: { slots: { name } } } }));
  expect(schemaRowChanges(schemaFieldRows(a!), b).rows.size).toBe(0);
  // A branch without a commit has nothing to compare with.
  expect(schemaRowChanges(schemaFieldRows(draft), null).all).toEqual([]);
});

it('says everything a field allows on one line', () => {
  const [, title] = schemaFieldRows({
    nodes: {
      task: {
        slots: { title: { type: 'string', maxLength: 80, description: 'Short name' } },
        requiredSlots: ['title'],
      },
    },
  });
  expect(fieldSummary(title)).toBe('Text · Required · Up to 80 characters · Short name');
  expect(fieldSummary({ ...title, required: false })).toContain('Text · Optional');
});

it('lists one change for each field, then relations and shared rules', () => {
  const before = {
    nodes: { task: { slots: { cost: { type: 'number', minimum: 0 }, due: { type: 'string' } } } },
  };
  const after = {
    nodes: {
      task: { slots: { cost: { type: 'integer', minimum: 0 }, owner: { type: 'string' } } },
    },
    relationTypes: { blocks: { from: 'task', to: 'task' } },
  };
  const changes = schemaFieldChanges(before, after);
  expect(changes.slice(0, 3)).toEqual([
    {
      path: 'task/cost',
      kind: 'edited',
      before: 'Number · Optional · At least 0',
      after: 'Whole number · Optional · At least 0',
    },
    { path: 'task/owner', kind: 'added', before: undefined, after: 'Text · Optional' },
    { path: 'task/due', kind: 'removed', before: 'Text · Optional' },
  ]);
  const others = changes.slice(3);
  expect(others.length).toBeGreaterThan(0);
  for (const change of others)
    expect(change).toMatchObject({
      kind: 'added',
      path: expect.stringMatching(/^relationTypes/),
      before: undefined,
    });
  expect(schemaFieldChanges(after, after)).toEqual([]);
});

it('lists only what a person wrote when a project gets its first Schema', () => {
  const first = {
    yschema: '0.1',
    name: 'studio:sha256:f164',
    strict: false,
    relationTypes: {},
    nodes: { trip: { slots: {} } },
  };
  expect(schemaFieldChanges({}, first).map(({ path }) => path)).toEqual(['trip']);
  expect(
    schemaFieldChanges(first, { ...first, name: 'acme/trip', strict: true }).map(({ path }) => path)
  ).toEqual(['name', 'strict']);
});
