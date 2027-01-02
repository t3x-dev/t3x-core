import { expect, it } from 'vitest';
import { filesThatDoNotFit, isSchemaFile, valueThatDoesNotFit } from '@/domain/workspaces/fileFit';
import { readProjectFiles } from '@/domain/workspaces/projectFiles';

const budget = {
  slots: { currency: { type: 'string', pattern: '^[A-Z]{3}$' }, limit: { type: 'number' } },
  requiredSlots: ['currency', 'limit'],
};
const schema = (nodes: object, mode?: string) =>
  ({ status: 'bound', definition: { yschema: '0.1', name: 'trip', mode, nodes } }) as never;
const bad = { currency: 'yen', limit: 1 };
const trip = readProjectFiles(
  {
    domain: 't3x.dev/semantic-content',
    version: 1,
    content: {
      trees: [
        {
          key: 'trip_plan',
          slots: {},
          children: [{ key: 'budget.yaml', slots: { currency: 'AUD', limit: 1 }, children: [] }],
        },
      ],
      relations: [],
    },
  },
  'trip_plan'
);

it('names the reason in a project from a template, whose schema describes the inside', () => {
  const nodes = { 'budget.yaml': budget };
  const reasons = filesThatDoNotFit([{ path: 'budget.yaml', value: bad }], trip, schema(nodes));
  expect([...reasons]).toEqual([
    ['budget.yaml', 'currency is not written the way the schema asks.'],
  ]);
  const missing = [{ path: 'budget.yaml', value: { currency: 'AUD' } }];
  expect([...filesThatDoNotFit(missing, trip, schema(nodes)).values()]).toEqual([
    'limit is required.',
  ]);
});

it('finds files under the root of a chosen schema', () => {
  const project = readProjectFiles({ my_app: { 'a.yaml': { x: 1 } } }, 'my_app');
  const files = [{ path: 'my_app/budget.yaml', value: bad }];
  expect([...filesThatDoNotFit(files, project, schema({ 'budget.yaml': budget })).keys()]).toEqual([
    'my_app/budget.yaml',
  ]);
});

it('stays quiet about what the schema allows', () => {
  const nodes = { 'budget.yaml': budget };
  const extra = [{ path: 'notes.yaml', value: { a: 1 } }];
  expect(filesThatDoNotFit(extra, trip, schema(nodes)).size).toBe(0);
  expect(filesThatDoNotFit(extra, trip, schema(nodes, 'strict')).size).toBe(1);
  const wrong = [{ path: 'budget.yaml', value: bad }];
  expect(filesThatDoNotFit(wrong, trip, schema(nodes, 'free')).size).toBe(0);
  expect(filesThatDoNotFit(wrong, trip, undefined).size).toBe(0);
});

it('knows a T3X schema by what it holds, not by its name', () => {
  expect(isSchemaFile({ yschema: '0.1', name: 'a', nodes: {} })).toBe(true);
  expect(isSchemaFile({ $schema: 'https://example.com/a.json', type: 'object' })).toBe(false);
});

it('tells a value that stops a commit from one that only warns', () => {
  const definition = {
    yschema: '0.1',
    name: 'Trip',
    nodes: {
      trip: {
        slots: { goal: { type: 'string', maxWords: 6, warn: { maxWords: 2 } } },
      },
    },
  };
  const project = { document: { trip: { goal: 'Rest' } }, wrap: (document: unknown) => document };
  const schema = { status: 'bound', definition } as never;
  const fit = (goal: string) =>
    valueThatDoesNotFit(['trip', 'goal'], goal, project as never, schema);
  expect(fit('Rest')).toEqual({ stops: undefined, warns: undefined });
  expect(fit('See the cherry trees')).toMatchObject({
    stops: undefined,
    warns: expect.stringContaining('2 words'),
  });
  expect(fit('See all of the cherry trees in bloom').stops).toContain('6 words');
});
