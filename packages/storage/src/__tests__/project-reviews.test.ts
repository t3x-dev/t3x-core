import { afterAll, beforeAll, expect, it } from 'vitest';
import type { AnyDB } from '../adapters';
import { listProjectReviews } from '../queries/project-reviews';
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
  workspace: string;
  at: string;
  transition?: string;
  refHead?: string;
  revision?: number;
  outcome?: string;
  commit?: string;
  ledger?: object;
}) {
  const transition = input.transition ?? `trn_${input.id}`;
  await sql.unsafe(
    `INSERT INTO transition_review_snapshots (snapshot_id, snapshot_digest, project_id, workspace_id,
       transition_id, review_digest, snapshot, change_projection, created_at)
     VALUES ($1, $1, $2, $3, $4, 'review', $5::text::jsonb, $6::text::jsonb, $7::text::timestamptz)`,
    [
      `rvs_${input.id}`,
      PROJECT,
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
        transition: { decision: { outcome: input.outcome } },
      }),
      JSON.stringify({ schema: 't3x.application/change-projection/v1', status: 'reviewing' }),
      input.at,
    ]
  );
  if (input.ledger)
    await sql.unsafe(
      `INSERT INTO transition_proposal_preparations (transition_id, canonical_json, digest)
       VALUES ($1, $2, 'digest')`,
      [transition, JSON.stringify({ ledger: input.ledger })]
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
  expect(open.counts).toEqual({ open: 4, done: 5 });
  expect(open.reviews.map((item) => [item.title ?? item.id, item.status])).toEqual([
    ['Moved', 'pr_outdated'],
    ['Ready', 'pr_ready'],
    ['draft:trn_waiting', 'waiting'],
    ['draft:trn_edited', 'draft_changed'],
  ]);
  expect(open.reviews[2]).toMatchObject({
    kind: 'draft',
    branch: 'main',
    workspace_id: 'one',
    actor_id: 'agent:api-key:ak_1',
    delegator_id: 'user:dana',
    updated_at: '2026-01-05T00:00:00.000000Z',
  });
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
    counts: { open: 0, done: 0 },
  });
});
