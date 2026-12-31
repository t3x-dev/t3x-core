import {
  bindTransitionPolicy,
  createPullRequest,
  findBranchByName,
  findCurrentBranch,
  getTransitionCommit,
  insertBranch,
  insertProject,
  switchBranch,
  unbindTransitionPolicy,
  updatePullRequest,
  upsertWorkspaceDraft,
} from '@t3x-dev/storage';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { branchWorkspaceId } from '../lib/branch-workspace';
import { deleteBranchSafely } from '../lib/delete-branch';
import { moveDraftToBranch } from '../lib/move-draft-to-branch';
import { INDEPENDENT_REVIEW_REF_POLICY } from '../lib/transition-control-plane/applicable-policy';
import {
  initializeWorkspaceAuthoring,
  publishWorkspaceAuthoringAction,
  readWorkspaceAuthoring,
} from '../lib/workspace-authoring';
import { prepareWorkspaceAuthoringReview } from '../lib/workspace-authoring-review';
import { decideWorkspaceTransition } from '../lib/workspace-transition';
import { branchRoutes } from '../routes/branches.openapi';
import { setupTestDB } from './setup';

let setup: Awaited<ReturnType<typeof setupTestDB>>;
vi.mock('../lib/db', () => ({ getDB: async () => setup.db }));

const actor = { kind: 'human' as const, id: 'human:tidy' };
const app = new Hono().route('/', branchRoutes);
let projectId: string;
let sequence = 0;

beforeAll(async () => {
  setup = await setupTestDB();
  projectId = (await insertProject(setup.db, { name: 'Tidy branches' })).projectId;
  await insertBranch(setup.db, { projectId, name: 'main' });
  const workspaceId = branchWorkspaceId('main');
  const draft = await upsertWorkspaceDraft(setup.db, {
    project_id: projectId,
    workspace_id: workspaceId,
    title: 'main',
    target_branch: 'main',
    workspace_state: {
      targetBranch: 'main',
      yopsDraft: { operations: [] },
      schemaBindings: [{ canonicalName: 't3x/document', version: 'v1', mode: 'pinned' }],
    },
  });
  await initializeWorkspaceAuthoring(setup.db, {
    projectId,
    workspaceId,
    expectedWorkspaceRevision: draft.revision,
    expectedRefHead: null,
    actionId: 'init',
    actor,
  });
  await edit('main', 'document', { overview: { title: 'First' } });
  await commit('main');
});
afterAll(async () => {
  await setup?.cleanup();
});

const read = (branch: string) =>
  readWorkspaceAuthoring(setup.db, { projectId, workspaceId: branchWorkspaceId(branch) });
const head = async (branch: string) =>
  (await findBranchByName(setup.db, projectId, branch))?.headCommitHash;

async function basis(branch: string) {
  const view = await read(branch);
  return {
    projectId,
    workspaceId: branchWorkspaceId(branch),
    actor,
    expectedRevision: view.compositionRevision,
    expectedWorkspaceRevision: view.workspaceRevision,
    expectedRefHead: view.basis.refHead,
  };
}
async function edit(branch: string, path: string, value: unknown) {
  await publishWorkspaceAuthoringAction(setup.db, {
    ...(await basis(branch)),
    actionId: `edit:${sequence++}`,
    channel: 'manual',
    operations: [{ set: { path, value } }] as never,
  });
}
async function commit(branch: string) {
  const input = await basis(branch);
  const prepared = await prepareWorkspaceAuthoringReview({
    ...input,
    db: setup.db,
    requestId: `review:${sequence++}`,
  });
  await decideWorkspaceTransition(setup.db, {
    projectId,
    workspaceId: input.workspaceId,
    transitionId: prepared.view.transitionId,
    actor,
    policyBinding: null,
    outcome: 'accepted',
    precondition: prepared.view.precondition,
  });
}
async function send(method: string, body: Record<string, unknown>) {
  const response = await app.request('/v1/branches', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ project_id: projectId, ...body }),
  });
  return { status: response.status, ...(await response.json()) };
}
const create = (name: string, from: Record<string, unknown> = {}) =>
  send('POST', { name, parent_branch: 'main', ...from });
const remove = async (name: string, more: Record<string, unknown> = {}) =>
  send('DELETE', { name, expected_head: (await head(name)) ?? null, ...more });

it('deletes a branch that brings nothing of its own, and gives it back with its draft', async () => {
  await create('idea');
  await switchBranch(setup.db, projectId, 'idea');
  const was = await head('idea');
  const deleted = await remove('idea');
  expect(deleted).toMatchObject({
    status: 200,
    data: { name: 'idea', head_commit_hash: was, parent_branch: 'main' },
  });
  expect(await findBranchByName(setup.db, projectId, 'idea')).toBeNull();
  expect((await findCurrentBranch(setup.db, projectId))?.name).toBe('main');

  expect((await create('idea', { head_commit_hash: was })).status).toBe(201);
  expect(await head('idea')).toBe(was);
  await edit('idea', 'document/overview/title', 'Second');
  await commit('idea');
  expect(await head('idea')).not.toBe(was);
});

it('asks before commits are left on no branch, and keeps them', async () => {
  await create('alone');
  await edit('alone', 'document/overview/title', 'Only here');
  await commit('alone');
  const was = (await head('alone'))!;
  expect(await remove('alone')).toMatchObject({
    status: 409,
    error: { code: 'BRANCH_NOT_MERGED' },
  });
  expect(await head('alone')).toBe(was);
  expect((await remove('alone', { unmerged: true })).status).toBe(200);
  expect(await getTransitionCommit(setup.db, projectId, was)).toBeTruthy();
  expect((await create('alone', { head_commit_hash: was })).status).toBe(201);
  expect((await read('alone')).current).toEqual({ document: { overview: { title: 'Only here' } } });
});

it('stops while something still needs the branch', async () => {
  expect(await remove('main')).toMatchObject({ status: 409, error: { code: 'BRANCH_IS_MAIN' } });
  expect((await remove('nowhere')).status).toBe(404);

  await create('busy');
  expect(await remove('busy', { expected_head: 'sha256:older' })).toMatchObject({
    status: 409,
    error: { code: 'BRANCH_MOVED' },
  });
  await edit('busy', 'document/overview/title', 'Not committed');
  expect(await remove('busy', { unmerged: true })).toMatchObject({
    status: 409,
    error: { code: 'BRANCH_HAS_DRAFT', message: expect.stringContaining('Your draft') },
  });
  await expect(
    deleteBranchSafely(setup.db, {
      projectId,
      name: 'busy',
      expectedHead: (await head('busy'))!,
      unmerged: true,
      owner: { kind: 'human', id: 'user:else' },
    })
  ).rejects.toMatchObject({ code: 'BRANCH_HAS_DRAFT' });
  await commit('busy');
  // Its rule would go with the branch.
  await bindTransitionPolicy(setup.db, {
    projectId,
    refName: 'busy',
    uri: INDEPENDENT_REVIEW_REF_POLICY.resource.uri,
    policy: INDEPENDENT_REVIEW_REF_POLICY.policy,
    actor,
  });
  expect(await remove('busy', { unmerged: true })).toMatchObject({
    status: 409,
    error: { code: 'BRANCH_PROTECTED' },
  });
  await unbindTransitionPolicy(setup.db, projectId, 'busy');
  const pullRequest = await createPullRequest(setup.db, {
    projectId,
    title: 'Busy',
    sourceBranch: 'busy',
    targetBranch: 'main',
    sourceCommitHash: (await head('busy'))!,
    targetBaseCommitHash: (await head('main'))!,
    authorId: actor.id,
  });
  expect(await remove('busy', { unmerged: true })).toMatchObject({
    status: 409,
    error: {
      code: 'BRANCH_HAS_PULL_REQUEST',
      message: `Pull request #${pullRequest.number} still needs busy. Merge or close it first.`,
    },
  });
  await updatePullRequest(setup.db, pullRequest.pullRequestId, { status: 'closed' });
  expect((await remove('busy', { unmerged: true })).status).toBe(200);
});

it('never puts a draft in the place of the one that a deleted branch had', async () => {
  await create('gone');
  await remove('gone');
  await edit('main', 'document/overview/title', 'Moving');
  const request = { ...(await basis('main')), requestId: 'move', name: 'gone' };
  await expect(moveDraftToBranch(setup.db, request)).rejects.toThrow(
    'gone was the name of a deleted branch'
  );
  expect(await findBranchByName(setup.db, projectId, 'gone')).toBeNull();
  expect((await read('main')).current).toEqual({ document: { overview: { title: 'Moving' } } });
});
