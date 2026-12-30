import { createRepositorySemanticState, yvalueToTrees } from '@t3x-dev/core';
import { applyYOps } from '@t3x-dev/yops';
import { expect, it } from 'vitest';
import { addField, deleteFile, moveFile, restoreFile } from '@/domain/workspaces/draftFiles';
import { addedInDraft, followDraft, placeActions } from '@/domain/workspaces/draftNodes';
import { type DraftYOp, isSemanticEnvelope } from '@/domain/workspaces/draftStructure';
import { contentThatDoesNotFit } from '@/domain/workspaces/fileFit';
import { readProjectFiles } from '@/domain/workspaces/projectFiles';

const files = {
  'app.yaml': { port: 80 },
  prices: { 'bread.yaml': { rye: 5, days: ['Mon'] }, old: { 'cake.yaml': { plum: 3 } } },
};
const plain = { files };
const rooted = { shop: files };
const trees = createRepositorySemanticState({
  trees: yvalueToTrees({ shop: files } as never),
  relations: [],
} as never).value;

type Plan = { operations: DraftYOp[]; next: unknown } | { reason: string };
/** The recorded operations must lead to the content that the schema check looked at. */
function run(
  document: unknown,
  rootKey: string,
  plan: (read: ReturnType<typeof readProjectFiles>) => Plan
) {
  const read = readProjectFiles(document, rootKey);
  const planned = plan(read);
  if ('reason' in planned) throw new Error(planned.reason);
  // The server places the same paths where a template project stores them.
  const shown = isSemanticEnvelope(document) ? rooted : document;
  const result = applyYOps(shown as never, read.toDraft(planned.operations) as never);
  if (!result.ok) throw new Error(JSON.stringify(result));
  const after = planned.next;
  expect(result.doc).toEqual(read.wrap(after));
  return (rootKey ? (after as Record<string, unknown>)[rootKey] : after) as typeof files;
}
const kinds = [
  ['files', plain, '', [] as string[]],
  ['a chosen schema', rooted, 'shop', ['shop']],
  ['a template', trees, 'shop', [] as string[]],
] as const;

it.each(kinds)('moves, renames and deletes in a project with %s', (name, document, key, root) => {
  const rootKey = name === 'a template' ? '' : key;
  const cake = [...root, 'prices', 'old', 'cake.yaml'];
  // Only the names that hold something else stay behind.
  expect(run(document, rootKey, (read) => moveFile(read, cake, 'sweets/plum.yaml'))).toEqual({
    'app.yaml': files['app.yaml'],
    prices: { 'bread.yaml': files.prices['bread.yaml'] },
    sweets: { 'plum.yaml': { plum: 3 } },
  });
  expect(
    run(document, rootKey, (read) => moveFile(read, [...root, 'prices'], 'shop/list'))
  ).toEqual({
    'app.yaml': files['app.yaml'],
    shop: { list: files.prices },
  });
  expect(run(document, rootKey, (read) => deleteFile(read, cake)).prices).toEqual({
    'bread.yaml': files.prices['bread.yaml'],
  });
});

it('puts a deleted file back with the folders around it', () => {
  const document = { files: { 'app.yaml': {} } };
  const keys = ['prices', 'old', 'cake.yaml'];
  expect(run(document, '', (read) => restoreFile(read.document, keys, { plum: 3 }))).toEqual({
    'app.yaml': {},
    prices: { old: { 'cake.yaml': { plum: 3 } } },
  });
  expect(restoreFile(files, keys, {})).toHaveProperty('reason');
});

it('keeps the name that holds the project when its last file goes', () => {
  const read = readProjectFiles({ shop: { 'app.yaml': {} } }, 'shop');
  expect(deleteFile(read, ['shop', 'app.yaml']).next).toEqual({ shop: {} });
});

it.each([
  ['', 'whole path'],
  ['../x.yaml', 'whole path'],
  ['bread', 'Keep .yaml'],
  ['a.yaml/bread.yaml', 'folder cannot end'],
  ['app.yaml', 'already exists'],
])('says why a file cannot go to "%s"', (target, reason) => {
  const read = readProjectFiles(plain, '');
  const plan = moveFile(read, ['prices', 'bread.yaml'], target);
  expect(plan).toEqual({ reason: expect.stringContaining(reason) });
});

it('does not put a folder into itself or name it like a file', () => {
  const read = readProjectFiles(plain, '');
  expect(moveFile(read, ['prices'], 'prices/new')).toHaveProperty('reason');
  expect(moveFile(read, ['prices'], 'prices.yaml')).toHaveProperty('reason');
});

it('says when the schema needs what is deleted', () => {
  const read = readProjectFiles(plain, '');
  const schema = {
    status: 'bound',
    definition: {
      yschema: '0.1',
      name: 'shop',
      nodes: { 'app.yaml': { required: true, slots: { port: { type: 'number' } } } },
    },
  } as never;
  expect(contentThatDoesNotFit(deleteFile(read, ['app.yaml']).next, read, schema)).toBeTruthy();
  const other = deleteFile(read, ['prices', 'old', 'cake.yaml']).next;
  expect(contentThatDoesNotFit(other, read, schema)).toBeUndefined();
});

it('follows a value to its new place, one move after another', () => {
  const moves = [
    { from: 'prices', to: 'shop/prices' },
    { from: 'shop/prices/bread.yaml', to: 'bread.yaml' },
  ];
  expect(followDraft(moves, 'prices/bread/yaml/rye')).toEqual({ address: 'bread/yaml/rye' });
  expect(followDraft(moves, 'prices/bread/yaml')).toEqual({
    address: 'bread/yaml',
    movedTo: 'bread.yaml',
  });
  expect(followDraft(moves, 'files/prices/old')).toEqual({ address: 'files/shop/prices/old' });
  expect(followDraft(moves, 'app/yaml')).toEqual({ address: 'app/yaml' });
});

it.each(
  kinds
)('adds, moves and deletes a field in a project with %s', (name, document, key, root) => {
  const rootKey = name === 'a template' ? '' : key;
  const bread = [...root, 'prices', 'bread.yaml'];
  const now = (plan: (read: ReturnType<typeof readProjectFiles>) => Plan) =>
    run(document, rootKey, plan).prices as Record<string, unknown>;
  expect(now((read) => addField(read.document, bread, 'white/small', 2))['bread.yaml']).toEqual({
    ...files.prices['bread.yaml'],
    white: { small: 2 },
  });
  const moved = run(document, rootKey, (read) =>
    moveFile(read, [...bread, 'rye'], 'app.yaml/prices/rye')
  );
  expect(moved).toEqual({
    'app.yaml': { port: 80, prices: { rye: 5 } },
    prices: { ...files.prices, 'bread.yaml': { days: ['Mon'] } },
  });
  // The file stays, also when its last field goes.
  expect(
    now((read) => deleteFile(read, [...root, 'prices', 'old', 'cake.yaml', 'plum'])).old
  ).toEqual({ 'cake.yaml': {} });
});

it.each([
  ['', 'Write a name'],
  ['rye', 'rye already exists here'],
  ['rye/dark', 'Another value'],
  ['new.yaml', 'cannot end like a file'],
])('says why a field cannot be called "%s"', (name, reason) => {
  expect(addField(files, ['prices', 'bread.yaml'], name, 1)).toEqual({
    reason: expect.stringContaining(reason),
  });
});

it.each([
  ['rye', 'Start with the name of a file'],
  ['new.yaml/rye', 'Start with the name of a file'],
  ['prices/bread.yaml', 'name of the field after the file'],
  ['prices/bread.yaml/days', 'already exists'],
])('says why a field cannot go to "%s"', (target, reason) => {
  const read = readProjectFiles(plain, '');
  expect(moveFile(read, ['prices', 'bread.yaml', 'rye'], target)).toEqual({
    reason: expect.stringContaining(reason),
  });
});

it('offers what can be done with a file, a folder and a field', () => {
  const at = { inList: false, onlyRoot: true, filesOnly: true };
  const offer = (depth: number, names: string[], value: unknown, more = {}) =>
    placeActions({ depth, key: names.at(-1)! }, value, { ...at, names, ...more });
  const all = ['add', 'move', 'delete'];
  expect(offer(0, ['shop'], files)).toEqual([]);
  expect(offer(1, ['shop', 'prices'], files.prices)).toEqual(['move', 'delete']);
  expect(offer(1, ['shop', 'app.yaml'], { port: 80 })).toEqual(all);
  expect(offer(2, ['shop', 'app.yaml', 'port'], 80)).toEqual(['move', 'delete']);
  expect(offer(3, ['shop', 'app.yaml', 'days', '0'], 'Mon', { inList: true })).toEqual([]);
  // A project without files keeps its fields under its own name.
  expect(offer(0, ['shop'], { port: 80 }, { filesOnly: false })).toEqual(['add']);
  expect(offer(0, ['shop'], { a: 1 }, { filesOnly: false, onlyRoot: false })).toEqual(all);
});

it('lists what only the draft holds, without what was moved there', () => {
  const committed = { rye: 5 };
  const draft = { rye: 6, white: 2, plum: 3 };
  const moves = [{ to: 'prices/bread.yaml/plum' }];
  expect(addedInDraft(committed, draft, 'prices/bread/yaml', moves)).toEqual([
    { key: 'white', address: 'prices/bread/yaml/white', value: 2 },
  ]);
  expect(addedInDraft(committed, draft, 'shop/prices/bread/yaml', moves)).toHaveLength(1);
  expect(addedInDraft([1], [1, 2], 'days', [])).toEqual([]);
});
