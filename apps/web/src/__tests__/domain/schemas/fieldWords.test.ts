import { expect, it } from 'vitest';
import { fieldSummary, ruleWords, schemaRowChanges, typeWords } from '@/domain/schemas/fieldWords';
import { schemaFieldChanges } from '@/domain/schemas/schemaChanges';
import { schemaFieldRows } from '@/domain/schemas/schemaFieldEditing';

it.each([
  [{ type: 'string' }, 'Text', []],
  [{ type: 'string', enum: ['todo', 'done'] }, 'Text', ['Allowed values: todo, done']],
  [{ type: 'integer', minimum: 1, maximum: 5 }, 'Whole number', ['Minimum: 1', 'Maximum: 5']],
  [{ type: 'number', minimum: 0 }, 'Number', ['Minimum: 0']],
  [{ type: 'array', maxLength: 3 }, 'List', ['Maximum items: 3']],
  [
    { type: 'string', maxLength: 80, maxWords: 9 },
    'Text',
    ['Maximum length: 80', 'Maximum words: 9'],
  ],
  [
    { const: false, provenanceRequired: true },
    'Yes or no',
    ['Fixed value: false', 'Source required'],
  ],
])('says %j with the name of each rule', (definition, type, rules) => {
  expect(typeWords({ kind: 'slot', definition })).toBe(type);
  expect(ruleWords({ definition })).toEqual(rules);
});

it('says whether a section holds one item or many', () => {
  expect(typeWords({ kind: 'node', definition: { repeated: true } })).toBe('Repeated section');
  expect(typeWords({ kind: 'node', definition: {} })).toBe('Section');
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
  expect(fieldSummary(title)).toBe('Text · Required · Maximum length: 80 · Short name');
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
      before: 'Number · Optional · Minimum: 0',
      after: 'Whole number · Optional · Minimum: 0',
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

it('says a changed rule as one sentence, never as its parts', () => {
  const rule = { id: 'rest', kind: 'condition', at: 'trip', check: 'named', fields: ['start'] };
  const named = {
    says: 'A long trip needs a rest day',
    takes: ['from'],
    check: { '!!': { var: 'from' } },
    examples: { fits: [['a']], breaks: [['']] },
  };
  const base = { nodes: {}, rules: [rule], functions: { named } };
  const one = (before: object, after: object) => schemaFieldChanges(before, after);
  expect(one({ nodes: {} }, base)).toEqual([
    {
      path: 'rest',
      kind: 'added',
      before: undefined,
      after: 'Own function: A long trip needs a rest day · In trip',
    },
  ]);
  expect(one(base, { nodes: {} })).toMatchObject([{ path: 'rest', kind: 'removed' }]);
  expect(one(base, { ...base, rules: [{ ...rule, level: 'warn' }] })).toMatchObject([
    { kind: 'edited', after: 'Own function: A long trip needs a rest day (only warns) · In trip' },
  ]);
  expect(one(base, { ...base, rules: [{ ...rule, fields: ['end'] }] })).toMatchObject([
    { after: 'Own function: A long trip needs a rest day · In trip · Now reads trip/end' },
  ]);
  const check = { '!': { var: 'from' } };
  expect(one(base, { ...base, functions: { named: { ...named, check } } })).toMatchObject([
    {
      path: 'named',
      after: 'A long trip needs a rest day · It checks in another way now',
    },
  ]);
  const examples = { fits: [['b']], breaks: [['']] };
  expect(one(base, { ...base, functions: { named: { ...named, examples } } })).toMatchObject([
    { path: 'named', after: 'A long trip needs a rest day · Its examples changed' },
  ]);
});

it('calls a list of allowed values by its name, never by the values alone', () => {
  const definition = { enum: ['to_book', 'booked'] };
  expect(typeWords({ kind: 'slot', definition })).toBe('Text');
  expect(ruleWords({ definition })).toEqual(['Allowed values: to_book, booked']);
});
