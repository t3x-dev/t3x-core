import { afterAll, beforeAll, expect, it } from 'vitest';
import type { AnyDB } from '../adapters';
import {
  listProjectReviews,
  listProjectsWithOpenReviews,
  listWaitingReviews,
} from '../queries/project-reviews';
import { createPullRequest } from '../queries/pull-requests';
import { createTestDB } from './setup';

const PROJECT = 'proj_reviews';
const hash = (seed: string) => `sha256:${seed.repeat(64)}`;
const HEAD = hash('a');
let db: AnyDB;
let sql: Awaited<ReturnType<typeof createTestDB>>['sql'];
let cleanup: () => Promise<void>;

/** Seed only the columns the list reads; trusted writes have their own tests. */
async function review(input: {
  id: string;
  project?: string;
  workspace: string;
  at: string;
  transition?: string;
  refHead?: string;
  revision?: number;
  outcome?: string;
  commit?: string;
  operations?: object[];
  ledger?: object;
  basis?: object;
  schemaReview?: object;
  accept?: string;
}) {
  const transition = input.transition ?? `trn_${input.id}`;
  await sql.unsafe(
    `INSERT INTO transition_review_snapshots (snapshot_id, snapshot_digest, project_id, workspace_id,
       transition_id, review_digest, snapshot, change_projection, created_at)
     VALUES ($1, $1, $2, $3, $4, 'review', $5::text::jsonb, $6::text::jsonb, $7::text::timestamptz)`,
    [
      `rvs_${input.id}`,
      input.project ?? PROJECT,
      input.workspace,
      transition,
      JSON.stringify({
        schema: 't3x.application/review-snapshot/v1',
        review: {
          precondition: {
            refName: 'main',
            refHead: input.refHead ?? HEAD,
            workspaceRevision: input.revision,
          },
        },
        objects: { commit: input.commit ? { digest: input.commit } : undefined },
        transition: {
          decision: { outcome: input.outcome },
          change: { operations: input.operations },
        },
      }),
      JSON.stringify({
        schema: 't3x.application/change-projection/v1',
        status: 'reviewing',
        actions: { accept: { disposition: input.accept } },
      }),
      input.at,
    ]
  );
  if (input.ledger || input.schemaReview)
    await sql.unsafe(
      `INSERT INTO transition_proposal_preparations (transition_id, canonical_json, digest)
       VALUES ($1, $2, 'digest')`,
      [
        transition,
        JSON.stringify({
          ledger: input.ledger,
          basis: input.basis,
          schemaBindings: [],
          schemaReview: input.schemaReview,
        }),
      ]
    );
}

beforeAll(async () => {
  ({ db, sql, cleanup } = await createTestDB());
  await sql.unsafe(`SET session_replication_role = replica`);
  await sql.unsafe(
    `INSERT INTO projects (project_id, name, created_at) VALUES ('${PROJECT}', 'Reviews', NOW()), ('proj_other', 'Other', NOW())`
  );
  await sql.unsafe(
    `INSERT INTO branches (branch_id, project_id, name, head_commit_hash, created_at, updated_at)
     VALUES ('b_main', '${PROJECT}', 'main', '${HEAD}', NOW(), NOW()), ('b_work', '${PROJECT}', 'work', '${hash('b')}', NOW(), NOW())`
  );
});
afterAll(async () => cleanup());

it('separates what waits for a decision from what is done', async () => {
  await review({
    id: 'waiting',
    workspace: 'one',
    at: '2026-01-05T00:00:00Z',
    ledger: {
      actions: [
        { actor: { id: 'user:kim' } },
        { actor: { id: 'agent:api-key:ak_1', delegator: { id: 'user:dana' } } },
      ],
    },
  });
  await review({ id: 'replaced', workspace: 'one', at: '2026-01-04T00:00:00Z' });
  await review({
    id: 'outdated',
    workspace: 'two',
    at: '2026-01-03T00:00:00Z',
    refHead: hash('c'),
  });
  await review({
    id: 'rejected',
    workspace: 'three',
    at: '2026-01-02T00:00:00Z',
    outcome: 'rejected',
  });
  await review({ id: 'original', workspace: 'four', at: '2026-01-01T00:00:00Z' });
  await review({
    id: 'receipt',
    transition: 'trn_original',
    workspace: 'four',
    at: '2026-01-01T01:00:00Z',
    outcome: 'accepted',
    commit: hash('d'),
  });
  await review({ id: 'edited', workspace: 'five', at: '2025-12-31T00:00:00Z', revision: 2 });
  await sql.unsafe(
    `INSERT INTO drafts (id, project_id, workspace_id, title, revision, created_at, updated_at)
     VALUES ('d_five', '${PROJECT}', 'five', 'Five', 3, NOW(), NOW())`
  );
  const input = {
    projectId: PROJECT,
    description: '',
    sourceBranch: 'work',
    targetBranch: 'main',
    sourceCommitHash: hash('b'),
    targetBaseCommitHash: HEAD,
    authorId: 'user:kim',
  };
  await createPullRequest(db, { ...input, title: 'Closed' });
  await sql.unsafe(`UPDATE pull_requests SET status = 'closed', closed_at = NOW()`);
  await createPullRequest(db, { ...input, title: 'Ready', status: 'ready' });
  await createPullRequest(db, {
    ...input,
    title: 'Moved',
    status: 'ready',
    sourceBranch: 'main',
    targetBranch: 'work',
  });

  const open = await listProjectReviews(db, { projectId: PROJECT, state: 'open', limit: 20 });
  expect(open.counts).toEqual({
    open: 4,
    done: 5,
    needs_decision: 1,
    blocked: 2,
    ready: 1,
  });
  // The closed pull request finished today. Older reviews are outside the window.
  expect(open.finished).toHaveLength(1);
  expect(open.reviews.map((item) => item.blocked)).toEqual([true, false, false, true]);
  expect(open.reviews.map((item) => [item.title ?? item.id, item.status])).toEqual([
    ['Moved', 'pr_outdated'],
    ['Ready', 'pr_ready'],
    ['draft:trn_waiting', 'waiting'],
    ['draft:trn_edited', 'draft_changed'],
  ]);
  expect(open.reviews[3].same_changes).toBe(false);
  expect(open.reviews[2]).toMatchObject({
    kind: 'draft',
    branch: 'main',
    workspace_id: 'one',
    actor_id: 'agent:api-key:ak_1',
    delegator_id: 'user:dana',
    updated_at: '2026-01-05T00:00:00.000000Z',
  });
  // Each number leads to exactly the reviews it counts, and keeps the other numbers.
  for (const need of ['needs_decision', 'blocked', 'ready'] as const) {
    const page = await listProjectReviews(db, {
      projectId: PROJECT,
      state: 'open',
      need,
      limit: 20,
    });
    expect(page.reviews).toHaveLength(open.counts[need]);
    expect(page.counts).toEqual(open.counts);
  }
  const done = await listProjectReviews(db, { projectId: PROJECT, state: 'done', limit: 20 });
  expect(done.reviews.map((item) => [item.title ?? item.id, item.status])).toEqual([
    ['Closed', 'pr_closed'],
    ['draft:trn_replaced', 'replaced'],
    ['draft:trn_outdated', 'outdated'],
    ['draft:trn_rejected', 'rejected'],
    ['draft:trn_original', 'committed'],
  ]);

  const [first] = done.reviews.slice(1);
  const older = await listProjectReviews(db, {
    projectId: PROJECT,
    state: 'done',
    limit: 1,
    before: { updatedAt: first.updated_at, id: first.id },
  });
  expect(older.reviews.map((item) => item.id)).toEqual(['draft:trn_outdated']);
  expect(
    await listProjectReviews(db, { projectId: 'proj_other', state: 'open', limit: 5 })
  ).toEqual({
    reviews: [],
    counts: { open: 0, done: 0, needs_decision: 0, blocked: 0, ready: 0 },
    finished: [],
  });
});

it('marks a Draft that its checks do not allow as blocked, with the content it changes', async () => {
  const content = { baseContent: { total: 1 }, draftContent: { total: 2 } };
  await review({
    id: 'stopped',
    workspace: 'six',
    at: '2026-02-01T00:00:00Z',
    accept: 'denied',
    schemaReview: content,
  });
  await review({ id: 'fine', workspace: 'seven', at: '2026-02-02T00:00:00Z', accept: 'allowed' });
  const { reviews, counts } = await listProjectReviews(db, {
    projectId: PROJECT,
    state: 'open',
    limit: 20,
  });
  const find = (id: string) => reviews.find((item) => item.id === `draft:trn_${id}`);
  expect(find('stopped')).toMatchObject({
    status: 'waiting',
    blocked: true,
    content: { base: { total: 1 }, draft: { total: 2 } },
  });
  expect(find('fine')).toMatchObject({ blocked: false, content: null });
  expect(counts).toMatchObject({ needs_decision: 2, blocked: 3 });
});

it('returns the items that kept their identity at another place', async () => {
  const lineage = [
    { nodeId: 'node:list', path: 'now/list', fromRevision: 0, toRevision: 1 },
    { nodeId: 'node:list', path: 'later/list', fromRevision: 1, toRevision: null },
    { nodeId: 'node:same', path: 'same', fromRevision: 0, toRevision: null },
    { nodeId: 'node:later@1:0', path: 'later', fromRevision: 1, toRevision: 2 },
    { nodeId: 'node:later@1:0', path: 'next', fromRevision: 2, toRevision: null },
  ];
  const move = { move: { from: 'now/list', to: 'later/list' } };
  await review({
    id: 'moved',
    workspace: 'moving',
    at: '2026-02-03T00:00:00Z',
    ledger: { lineage, actions: [{ operations: [move] }] },
    schemaReview: { baseContent: { now: { list: null } }, draftContent: {} },
  });
  const { reviews } = await listProjectReviews(db, {
    projectId: PROJECT,
    state: 'open',
    limit: 20,
  });
  expect(reviews.find(({ workspace_id }) => workspace_id === 'moving')?.content).toEqual({
    base: { now: { list: null } },
    draft: {},
    relocated: [{ from: 'now/list', to: 'later/list' }],
  });
});

it('finds reviews by kind, number and the words that a person sees', async () => {
  const at = 'content/trees/[key=candidate]/children/[key=trip]/children/[key=day_2]/slots/hotel';
  await review({
    id: 'hotel',
    workspace: 'hotel',
    at: '2026-02-04T00:00:00Z',
    operations: [{ set: { path: at, value: { name: 'Park Inn', price: 240 } } }],
  });
  await sql.unsafe(
    `INSERT INTO repository_object_addresses (project_id, kind, object_id, number)
     VALUES ('${PROJECT}', 'review', 'rvs_hotel', 77)`
  );
  const find = async (input: { q?: string; kind?: 'draft' | 'pull-request' }) =>
    listProjectReviews(db, { projectId: PROJECT, state: 'open', limit: 50, ...input });
  const names = async (input: Parameters<typeof find>[0]) =>
    (await find(input)).reviews.map((item) => item.title ?? item.id);
  const hotel = ['draft:trn_hotel'];
  for (const q of ['day 2', 'day_2', 'HOTEL', 'park inn', '240', '77', '#77'])
    expect(await names({ q }), q).toEqual(hotel);
  // How the edit is stored is not something a person looks for.
  for (const q of ['candidate', 'children', '100%', '#240'])
    expect(await names({ q }), q).toEqual([]);
  expect(await names({ q: 'read' })).toEqual(['Ready']);
  expect(await names({ q: 'work', kind: 'draft' })).toEqual([]);

  const all = await find({});
  const pulls = await find({ kind: 'pull-request' });
  const drafts = await find({ kind: 'draft' });
  expect(pulls.reviews.every((item) => item.kind === 'pull-request')).toBe(true);
  expect(pulls.counts.open).toBe(pulls.reviews.length);
  expect(pulls.counts.open + drafts.counts.open).toBe(all.counts.open);
  expect(pulls.counts.done + drafts.counts.done).toBe(all.counts.done);
  const closed = await listProjectReviews(db, {
    projectId: PROJECT,
    state: 'done',
    kind: 'pull-request',
    limit: 50,
  });
  expect(closed.reviews.map((item) => item.title)).toEqual(['Closed']);
});

it('counts the open reviews of each listed project like its own review page does', async () => {
  const { counts } = await listProjectReviews(db, { projectId: PROJECT, state: 'open', limit: 1 });
  const { needs_decision, blocked, ready } = counts;
  expect(needs_decision + blocked + ready).toBeGreaterThan(0);
  // The project without reviews is only part of the total.
  expect(await listProjectsWithOpenReviews(db, {})).toEqual({
    total: 2,
    projects: [{ project_id: PROJECT, needs_decision, blocked, ready }],
  });
  expect(await listProjectsWithOpenReviews(db, { namespace_id: 'ns_none' })).toEqual({
    total: 0,
    projects: [],
  });
  const stranger = { principal_kind: 'human' as const, principal_id: 'user:stranger' };
  expect(await listProjectsWithOpenReviews(db, { authority: stranger })).toEqual({
    total: 0,
    projects: [],
  });
});

it('lists what a person can finish now across projects, newest first', async () => {
  const read = async (need: 'needs_decision' | 'ready') =>
    (await listProjectReviews(db, { projectId: PROJECT, state: 'open', need, limit: 50 })).reviews;
  const expected = [...(await read('needs_decision')), ...(await read('ready'))].sort((a, b) =>
    b.updated_at.localeCompare(a.updated_at)
  );
  expect(expected.length).toBeGreaterThan(1);
  const all = await listWaitingReviews(db, { limit: 50 });
  expect(all).toEqual({
    total: expected.length,
    reviews: expected.map((entry) => ({
      project_id: PROJECT,
      project_name: 'Reviews',
      ...entry,
    })),
  });
  expect(await listWaitingReviews(db, { limit: 1 })).toEqual({
    total: expected.length,
    reviews: all.reviews.slice(0, 1),
  });
  const stranger = { principal_kind: 'human' as const, principal_id: 'user:stranger' };
  expect(await listWaitingReviews(db, { authority: stranger, limit: 5 })).toEqual({
    total: 0,
    reviews: [],
  });
});

it('says when only something around the reviewed changes is new', async () => {
  const project = 'proj_around';
  await sql.unsafe(
    `INSERT INTO projects (project_id, name, created_at) VALUES ('${project}', 'Around', NOW())`
  );
  await sql.unsafe(
    `INSERT INTO branches (branch_id, project_id, name, head_commit_hash, created_at, updated_at)
     VALUES ('b_around', '${project}', 'main', '${HEAD}', NOW(), NOW())`
  );
  const ledger = { actions: [{ actor: { id: 'user:kim' } }], compositionRevision: 1 };
  const basis = { refName: 'main', refHead: HEAD };
  await review({
    id: 'around',
    project,
    workspace: 'main',
    at: '2026-01-05T00:00:00Z',
    revision: 2,
    ledger,
    basis,
  });
  const draft = async (state: object) => {
    await sql.unsafe(`DELETE FROM drafts WHERE project_id = '${project}'`);
    await sql.unsafe(
      `INSERT INTO drafts (id, project_id, workspace_id, title, revision, workspace_state_json, created_at, updated_at)
       VALUES ('d_around', $1, 'main', 'Main', 3, $2::text::jsonb, NOW(), NOW())`,
      [project, JSON.stringify(state)]
    );
    const { reviews } = await listProjectReviews(db, {
      projectId: project,
      state: 'open',
      limit: 5,
    });
    return reviews.map((item) => [item.status, item.same_changes]);
  };
  // A new chat is a new source of the draft. What was reviewed did not change.
  expect(
    await draft({
      authoringLedger: ledger,
      authoringBasis: basis,
      sourceBundle: [{ type: 'chat', id: 'chat:new' }],
    })
  ).toEqual([['draft_changed', true]]);
  expect(
    await draft({ authoringLedger: { ...ledger, compositionRevision: 2 }, authoringBasis: basis })
  ).toEqual([['draft_changed', false]]);
  expect(
    await draft({
      authoringLedger: ledger,
      authoringBasis: basis,
      schemaBindings: [{ schemaHash: 'other' }],
    })
  ).toEqual([['draft_changed', false]]);
});
