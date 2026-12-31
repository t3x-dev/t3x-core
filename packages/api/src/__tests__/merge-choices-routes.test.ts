/** biome-ignore-all lint/suspicious/noExplicitAny: compact API contract assertions */

import type { Relation, SemanticContent, SlotValue, TreeNode } from '@t3x-dev/core';
import type { AnyDB } from '@t3x-dev/storage';
import { findBranchByName, insertBranch, insertProject } from '@t3x-dev/storage';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { getRepositorySemanticCommit } from '../lib/repository-state-transition';
import { pullRequestRoutes } from '../routes/pull-requests.openapi';
import { setupTestDB, testData } from './setup';
import { commitSemanticFixture } from './transition-fixture';

let mockDB: AnyDB;
let cleanup: () => Promise<void>;
vi.mock('../lib/db', () => ({
  getDB: vi.fn(() => Promise.resolve(mockDB)),
  closeDB: vi.fn(() => Promise.resolve()),
}));
beforeAll(async () => {
  ({ db: mockDB, cleanup } = await setupTestDB());
});
afterAll(() => cleanup());

const app = new Hono();
app.route('/', pullRequestRoutes);

const node = (
  key: string,
  slots: Record<string, SlotValue> = {},
  children: TreeNode[] = []
): TreeNode => ({ key, slots, children });
const plan = (
  slots: Record<string, SlotValue>,
  children: TreeNode[] = [],
  relations: Relation[] = []
): SemanticContent => ({ trees: [node('trip', slots, children)], relations });

async function openPullRequest(
  name: string,
  base: SemanticContent,
  sam: SemanticContent,
  main: SemanticContent
) {
  const { projectId } = await insertProject(mockDB, testData.project({ name }));
  const commit = (refName: string, content: SemanticContent) =>
    commitSemanticFixture(mockDB, { projectId, refName, content, intent: name });
  await commit('main', base);
  await insertBranch(mockDB, { projectId, name: 'sam', parentBranch: 'main' });
  const source = await commit('sam', sam);
  const target = await commit('main', main);
  const heads = {
    expected_source_commit_id: source.commitDigest,
    expected_target_commit_id: target.commitDigest,
  };
  const call = async (method: string, path = '', body?: unknown) => {
    const response = await app.request(`/v1/projects/${projectId}/pull-requests${path}`, {
      method,
      ...(body === undefined
        ? {}
        : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
    });
    return { status: response.status, ...((await response.json()) as any) };
  };
  const opened = await call('POST', '', {
    ...heads,
    title: name,
    source_branch: 'sam',
    target_branch: 'main',
  });
  expect(opened.status).toBe(201);
  const number = opened.data.number;
  const rerun = () => call('POST', `/${number}/checks/rerun`);
  expect((await rerun()).status).toBe(200);
  const review = async () => (await call('GET', `/${number}/merge-review`)).data;
  return {
    call,
    commit,
    rerun,
    review,
    async save(choices: Record<string, unknown>, extra = {}) {
      const { draft_id, decision_revision } = await review();
      return call('PATCH', `/${number}/merge-review`, {
        draft_id,
        expected_decision_revision: decision_revision,
        decisions: { choices, ...extra },
      });
    },
    merge: (decisions?: unknown) =>
      call('POST', `/${number}/merge`, {
        ...heads,
        strategy: 'deterministic_merge',
        ...(decisions === undefined ? {} : { decisions }),
      }),
    async main() {
      const head = (await findBranchByName(mockDB, projectId, 'main'))!.headCommitHash!;
      return (await getRepositorySemanticCommit(mockDB, head, projectId))!.semanticContent;
    },
  };
}
const idOf = (review: any, match: (change: any) => boolean) => review.changes.find(match).id;

it('merges one choice per change, saved first', async () => {
  const pr = await openPullRequest(
    'Hotel changes',
    plan({ hotel: 'Hana', price: 120, packing: ['map'], pricing: { a: 1, b: 1 } }),
    plan({
      hotel: 'Gojo',
      price: 95,
      packing: ['map', 'rain jacket', 'second suitcase'],
      pricing: { a: 2, b: 2 },
    }),
    plan({ hotel: 'Ryokan', price: 120, packing: ['map', 'camera'], pricing: { a: 1, b: 1 } })
  );
  const review = await pr.review();
  expect(
    review.changes.map((item: any) => [item.path, item.kind, item.from, item.conflict])
  ).toEqual([
    ['/hotel', 'updated', 'both', true],
    ['/packing', 'added', 'source', false],
    ['/packing', 'added', 'source', false],
    ['/packing', 'added', 'target', false],
    ['/price', 'updated', 'source', false],
    ['/pricing/a', 'updated', 'source', false],
    ['/pricing/b', 'updated', 'source', false],
  ]);
  expect(review.choices).toBeNull();

  const open = await pr.merge();
  expect([open.status, open.error.code]).toEqual([409, 'PULL_REQUEST_NOT_READY']);

  const suitcase = idOf(review, (item) => item.source === 'second suitcase');
  // Only a conflict takes an answer. The author changes anything else with a new commit.
  for (const choice of ['target', { value: 'one suitcase' }])
    expect(await pr.save({ [suitcase]: choice })).toMatchObject({
      status: 409,
      error: { code: 'INVALID_MERGE_CHOICE', details: { places: ['trip/packing'] } },
    });
  expect((await pr.save({ [suitcase]: 'source' })).status).toBe(200);
  expect((await pr.rerun()).data.status).toBe('blocked');
  const choices = {
    [suitcase]: 'source',
    [idOf(review, (item) => item.path === '/hotel')]: { value: 'Gojo Guesthouse' },
  };
  expect((await pr.save(choices)).status).toBe(200);
  expect(await pr.review()).toMatchObject({ choices });
  expect((await pr.rerun()).data.status).toBe('ready');
  const merged = await pr.merge();
  expect(merged.status).toBe(200);
  // Activity can tell what somebody looked at and how a conflict was answered.
  expect(merged.data.activity.find((event: any) => event.type === 'merged').details).toMatchObject({
    choices,
  });
  expect((await pr.main()).trees[0].slots).toEqual({
    hotel: 'Gojo Guesthouse',
    price: 95,
    packing: ['map', 'rain jacket', 'second suitcase', 'camera'],
    pricing: { a: 2, b: 2 },
  });
});

it('is ready without a choice when nothing clashes, and never leaves a section out', async () => {
  const base = plan({ price: 1 }, [node('food', { place: 'ramen' })]);
  const sam = plan({ price: 2 }, [node('train', { seat: 'window' }, [node('car', { n: 2 })])]);
  const pr = await openPullRequest(
    'Sections',
    base,
    sam,
    plan({ price: 1, days: 3 }, base.trees[0].children)
  );
  const { changes } = await pr.review();
  expect(changes.map((item: any) => [item.node, item.kind, item.from])).toEqual([
    ['trip', 'added', 'target'],
    ['trip', 'updated', 'source'],
    ['trip/train', 'added', 'source'],
    ['trip/food', 'removed', 'source'],
  ]);
  const perSection = {
    conflictResolutions: {},
    keepFromSource: ['trip/train'],
    keepFromTarget: [],
    keepRelationsFromSource: true,
    keepRelationsFromTarget: true,
  };
  for (const decisions of [
    { choices: { [changes[2].id]: 'target', [changes[3].id]: 'target' } },
    { choices: {}, keepRelationsFromSource: false },
    { ...perSection, keepFromSource: [] },
    { ...perSection, keepRelationsFromTarget: false },
  ])
    expect(await pr.merge(decisions)).toMatchObject({
      status: 409,
      error: { code: 'INVALID_MERGE_CHOICE' },
    });
  expect((await pr.merge()).status).toBe(200);
  expect((await pr.main()).trees).toEqual(plan({ price: 2, days: 3 }, sam.trees[0].children).trees);
});

it('settles a removed section that the other branch changed', async () => {
  const base = plan({}, [node('food', { place: 'ramen' }, [node('note', { text: 'a' })])]);
  const main = plan({}, [
    node('food', { place: 'ramen' }, [node('note', { text: 'b' }), node('extra', { text: 'c' })]),
  ]);
  const pr = await openPullRequest('Removed section', base, plan({ days: 2 }), main);
  const { changes } = await pr.review();
  const [removed] = changes.filter((item: any) => item.conflict);
  expect(removed).toMatchObject({ node: 'trip/food', kind: 'removed', from: 'both' });
  expect((await pr.save({})).status).toBe(200);
  expect((await pr.rerun()).data.status).toBe('blocked');
  expect((await pr.save({ [removed.id]: 'target' })).status).toBe(200);
  expect((await pr.rerun()).data.status).toBe('ready');
  expect((await pr.merge()).status).toBe(200);
  expect((await pr.main()).trees).toEqual(plan({ days: 2 }, main.trees[0].children).trees);
});

it('refuses unknown choices, mixed decisions, and a section without its relation', async () => {
  const pr = await openPullRequest(
    'Relations',
    plan({ a: 1 }),
    plan(
      { a: 1 },
      [node('train', { seat: 'window' })],
      [{ from: 'trip', to: 'trip/train', type: 'depends' }]
    ),
    plan({ a: 1, b: 1 })
  );
  const unknown = await pr.save({ nothing: 'source' });
  expect([unknown.status, unknown.error.code]).toEqual([409, 'INVALID_MERGE_CHOICE']);
  expect((await pr.save({}, { conflictResolutions: {} })).status).toBe(400);
  const train = idOf(await pr.review(), (item) => item.node === 'trip/train');
  expect(await pr.save({ [train]: 'target' })).toMatchObject({
    status: 409,
    error: { code: 'INVALID_MERGE_RELATION', details: { path: 'trip/train' } },
  });
  expect(await pr.merge({ choices: { [train]: 'target' } })).toMatchObject({
    status: 409,
    error: { code: 'INVALID_MERGE_RELATION', details: { path: 'trip/train' } },
  });
  expect(await pr.save({}, { keepRelationsFromSource: false })).toMatchObject({
    status: 409,
    error: { code: 'INVALID_MERGE_CHOICE' },
  });
});

it('asks per section only about real clashes, and never replaces saved choices', async () => {
  const pr = await openPullRequest(
    'Per section',
    plan({ hotel: 'Hana', price: 120, packing: ['map'] }),
    plan({ hotel: 'Gojo', price: 95, packing: ['map', 'jacket'] }),
    plan({ hotel: 'Ryokan', price: 120, packing: ['map', 'camera'] })
  );
  const review = await pr.review();
  expect(review.nodes[0].slots.map((slot: any) => [slot.key, slot.conflict, slot.merged])).toEqual([
    ['hotel', true, undefined],
    ['packing', false, ['map', 'jacket', 'camera']],
    ['price', false, 95],
  ]);
  const perSection = {
    conflictResolutions: { trip: 'source' },
    keepFromSource: [],
    keepFromTarget: [],
    keepRelationsFromSource: true,
    keepRelationsFromTarget: true,
  };
  const choices = {
    [idOf(review, (item) => item.path === '/hotel')]: 'source',
    [idOf(review, (item) => item.path === '/price')]: 'source',
  };
  expect((await pr.save(choices)).status).toBe(200);
  expect(await pr.merge(perSection)).toMatchObject({
    status: 409,
    error: { code: 'INVALID_MERGE_CHOICE' },
  });
  expect((await pr.rerun()).data.status).toBe('ready');
  expect((await pr.merge()).status).toBe(200);
  expect((await pr.main()).trees[0].slots).toEqual({
    hotel: 'Gojo',
    price: 95,
    packing: ['map', 'jacket', 'camera'],
  });
});

it('lets two people add to one list without a decision per section', async () => {
  const pr = await openPullRequest(
    'Lists only',
    plan({ packing: ['map'] }),
    plan({ packing: ['map', 'jacket'] }),
    plan({ packing: ['map', 'camera'] })
  );
  expect((await pr.review()).nodes[0].status).toBe('auto');
  const merged = await pr.merge({
    conflictResolutions: {},
    keepFromSource: [],
    keepFromTarget: [],
    keepRelationsFromSource: true,
    keepRelationsFromTarget: true,
  });
  expect(merged.status).toBe(200);
  expect((await pr.main()).trees[0].slots).toEqual({ packing: ['map', 'jacket', 'camera'] });
});

it('keeps the answers to changes that are still the same after a branch moved', async () => {
  const base = { hotel: 'Hana', price: 120, days: 2, note: 'a' };
  const sam = { hotel: 'Gojo', price: 95, days: 3, note: 'b' };
  const main = { ...base, hotel: 'Ryokan' };
  const pr = await openPullRequest('Moved branch', plan(base), plan(sam), plan(main));
  const review = await pr.review();
  const id = (path: string) => idOf(review, (item) => item.path === path);
  const saved = await pr.save({ [id('/hotel')]: 'target', [id('/price')]: 'source' });
  expect(saved.status).toBe(200);

  // The price changed on main, so somebody has to look again. The hotel keeps its answer.
  await pr.commit('main', plan({ ...main, price: 130 }));
  // A merge of the old versions is refused, and it does not lose the answers.
  expect((await pr.merge()).status).toBe(409);
  expect((await pr.rerun()).data.status).toBe('blocked');
  expect((await pr.review()).choices).toEqual({ [id('/hotel')]: 'target' });

  // The same rule holds when the other branch moves.
  await pr.commit('sam', plan({ ...sam, note: 'c' }));
  await pr.rerun();
  expect((await pr.review()).choices).toEqual({ [id('/hotel')]: 'target' });
});
