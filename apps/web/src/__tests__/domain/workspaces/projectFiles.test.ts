import { createRepositorySemanticState, yvalueToTrees } from '@t3x-dev/core';
import { applySteps } from '@t3x-dev/yops';
import { expect, it } from 'vitest';
import { planFolder } from '@/domain/workspaces/draftFiles';
import { readProjectFiles } from '@/domain/workspaces/projectFiles';

const project = {
  trip: {
    'trip.yaml': { destination: 'Kyoto', travellers: ['Ann', 'Bo'], stay: { nights: 3 } },
    'notes.yaml': ['pack light'],
    'days off': { 'day/1.yaml': { place: 'Gion' } },
    'a/b': { 'c.yaml': { d: 1 } },
  },
};
const document = createRepositorySemanticState({
  trees: yvalueToTrees(project),
  relations: [],
}).value;

function add(files: Record<string, string>) {
  const shown = readProjectFiles(document, 'other');
  const plan = planFolder({
    files: Object.entries(files).map(([path, text]) => ({ path, text })),
    document: shown.document,
    folder: shown.rootKey,
  });
  // The server places the same paths where the project stores them.
  const result = applySteps(project, shown.toDraft(plan.operations));
  if (!result.ok) throw new Error(result.error.message);
  return { plan, project: result.document as unknown as typeof project };
}

it('adds and changes files in a project that started from a template', () => {
  const { plan, project: next } = add({
    'trip/trip.yaml': 'destination: Osaka\ntravellers: [Ann, Cy]\nstay: 4\nbudget: { limit: 10 }',
    'trip/notes.yaml': 'first: pack light',
    'trip/days off/extra one.yaml': 'place: Uji',
    'trip/app/web/site.yaml': 'port: 80',
    'trip/app/list.yaml': '- a\n- b: 1',
    'trip/days off/1.yaml': 'place: Nara',
    'trip/plain.yaml': '- one',
  });
  expect(plan.problems).toEqual([]);
  expect(plan.added).toContain('app/web/site.yaml');
  expect(next).toEqual({
    trip: {
      'trip.yaml': {
        destination: 'Osaka',
        travellers: ['Ann', 'Cy'],
        stay: 4,
        budget: { limit: 10 },
      },
      'notes.yaml': { first: 'pack light' },
      'days off': {
        'day/1.yaml': { place: 'Gion' },
        'extra one.yaml': { place: 'Uji' },
        '1.yaml': { place: 'Nara' },
      },
      'a/b': { 'c.yaml': { d: 1 } },
      app: { web: { 'site.yaml': { port: 80 } }, 'list.yaml': ['a', { b: 1 }] },
      'plain.yaml': ['one'],
    },
  });
});

it('replaces a file of fields by a list, and asks whether a file moved', () => {
  expect(add({ 'trip/trip.yaml': '- gone' }).project.trip['trip.yaml']).toEqual(['gone']);
  const moved = add({
    'trip/old/trip.yaml': 'destination: Kyoto\ntravellers: [Ann, Bo]\nstay: { nights: 3 }',
  });
  expect(moved.plan.questions).toEqual([{ from: 'trip.yaml', to: 'old/trip.yaml' }]);
  expect(moved.plan.added).toEqual(['old/trip.yaml']);
});

it('adds a file beside the names a project already has', () => {
  const several = createRepositorySemanticState({
    trees: yvalueToTrees({ app: { a: 1 }, web: { b: 2 } }),
    relations: [],
  }).value;
  const { toDraft } = readProjectFiles(several, 'app');
  const known = { set: '/web/b', to: 3 };
  expect(toDraft([known, { add: { 'x.yaml': { c: 3 } }, in: '', name: 'docs' }])).toEqual([
    known,
    { add: yvalueToTrees({ docs: { 'x.yaml': { c: 3 } } })[0], in: '/content/trees' },
  ]);
  expect(() => toDraft([{ add: [1], in: '', name: 'list.yaml' }])).toThrow('into a folder');
});

it('leaves out the name that holds plain files, and only that name', () => {
  const files = readProjectFiles({ files: { 'a.yaml': 1 } }, '');
  expect(files.document).toEqual({ 'a.yaml': 1 });
  expect(files.toDraft([{ remove: '/a.yaml' }])).toEqual([{ remove: '/files/a.yaml' }]);
  expect(readProjectFiles({ app: { a: 1 } }, 'app')).toMatchObject({
    document: { app: { a: 1 } },
    rootKey: 'app',
  });
});

it('puts the first files into an empty project', () => {
  const shown = readProjectFiles({}, '');
  const { operations } = planFolder({
    files: [{ path: 'shop/app/web.yaml', text: 'port: 80' }],
    document: shown.document,
    folder: shown.rootKey,
  });
  expect(applySteps({}, shown.toDraft(operations))).toMatchObject({
    ok: true,
    document: { files: { app: { 'web.yaml': { port: 80 } } } },
  });
  expect(shown.toDraft([])).toEqual([]);
});
