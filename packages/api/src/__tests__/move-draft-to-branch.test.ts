import {
  findBranchByName,
  getTransitionRefHead,
  insertBranch,
  insertProject,
  upsertWorkspaceDraft,
} from '@t3x-dev/storage';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { moveDraftToBranch } from '../lib/move-draft-to-branch';
import {
  initializeWorkspaceAuthoring,
  publishWorkspaceAuthoringAction,
  readWorkspaceAuthoring,
} from '../lib/workspace-authoring';
import { prepareWorkspaceAuthoringReview } from '../lib/workspace-authoring-review';
import { decideWorkspaceTransition } from '../lib/workspace-transition';
import { setupTestDB } from './setup';

const actor = { kind: 'human' as const, id: 'human:mover' };
const document = { overview: { title: 'Plan' } };
let setup: Awaited<ReturnType<typeof setupTestDB>>;
let projectId: string;
let sequence = 0;

beforeAll(async () => {
  setup = await setupTestDB();
  projectId = (await insertProject(setup.db, { name: 'Move a draft' })).projectId;
});
afterAll(async () => {
  await setup?.cleanup();
});

const read = (workspaceId: string) => readWorkspaceAuthoring(setup.db, { projectId, workspaceId });

async function open(workspaceId: string) {
  await insertBranch(setup.db, { projectId, name: workspaceId });
  const draft = await upsertWorkspaceDraft(setup.db, {
    project_id: projectId,
    workspace_id: workspaceId,
    title: workspaceId,
    target_branch: workspaceId,
    workspace_state: {
      targetBranch: workspaceId,
      yopsDraft: { operations: [] },
      schemaBindings: [{ canonicalName: 't3x/document', version: 'v1', mode: 'pinned' }],
    },
  });
  await initializeWorkspaceAuthoring(setup.db, {
    projectId,
    workspaceId,
    expectedWorkspaceRevision: draft.revision,
    expectedRefHead: null,
    actionId: `init:${workspaceId}`,
    actor,
  });
}

async function edit(workspaceId: string, path: string, value: unknown) {
  const view = await read(workspaceId);
  await publishWorkspaceAuthoringAction(setup.db, {
    projectId,
    workspaceId,
    actionId: `edit:${sequence++}`,
    actor,
    channel: 'manual',
    operations: [{ set: { path, value } }] as never,
    expectedRevision: view.compositionRevision,
    expectedWorkspaceRevision: view.workspaceRevision,
    expectedRefHead: view.basis.refHead,
  });
}

async function commit(workspaceId: string) {
  const view = await read(workspaceId);
  const prepared = await prepareWorkspaceAuthoringReview({
    db: setup.db,
    projectId,
    workspaceId,
    requestId: `review:${sequence++}`,
    actor,
    expectedRevision: view.compositionRevision,
    expectedWorkspaceRevision: view.workspaceRevision,
    expectedRefHead: view.basis.refHead,
  });
  return decideWorkspaceTransition(setup.db, {
    projectId,
    workspaceId,
    transitionId: prepared.view.transitionId,
    actor,
    policyBinding: null,
    outcome: 'accepted',
    precondition: prepared.view.precondition,
  });
}

async function move(workspaceId: string, name: string, requestId = `move:${sequence++}`) {
  const view = await read(workspaceId);
  return {
    projectId,
    workspaceId,
    requestId,
    name,
    actor,
    expectedWorkspaceRevision: view.workspaceRevision,
    expectedRevision: view.compositionRevision,
    expectedRefHead: view.basis.refHead,
  };
}

it('takes the edits to a new branch, leaves the first draft empty, and commits there', async () => {
  await open('first');
  await edit('first', 'document', document);
  await commit('first');
  await edit('first', 'document/overview/title', 'Better plan');
  const before = await getTransitionRefHead(setup.db, { projectId, refName: 'first' });
  const request = await move('first', 'better-plan');
  const moved = await moveDraftToBranch(setup.db, request);
  expect(moved.branch).toBe('better-plan');
  // The answer can get lost on its way, so the same request gives it again.
  expect(await moveDraftToBranch(setup.db, request)).toEqual(moved);
  await expect(moveDraftToBranch(setup.db, { ...request, name: 'something-else' })).rejects.toThrow(
    'already used'
  );

  const left = await read('first');
  expect(left.actions).toHaveLength(0);
  expect(left.current).toEqual({ document });
  const there = await read(moved.workspaceId);
  expect(there.current).toEqual({ document: { overview: { title: 'Better plan' } } });
  expect(there.actions.map((action) => action.actor)).toEqual([actor]);

  expect((await commit(moved.workspaceId)).commit).toBeTruthy();
  expect(await getTransitionRefHead(setup.db, { projectId, refName: 'first' })).toEqual(before);
  // The first draft goes on as usual.
  await edit('first', 'document/overview/title', 'Another plan');
  expect((await commit('first')).commit).toBeTruthy();
});

it('changes nothing when the name is taken, the draft is empty, or the draft moved on', async () => {
  await open('second');
  await expect(moveDraftToBranch(setup.db, await move('second', 'nothing'))).rejects.toThrow(
    'no changes'
  );
  await edit('second', 'document', document);
  await expect(moveDraftToBranch(setup.db, await move('second', 'first'))).rejects.toThrow(
    'exists already'
  );
  const stale = await move('second', 'too-late');
  await edit('second', 'document/overview/title', 'Newer');
  await expect(moveDraftToBranch(setup.db, stale)).rejects.toThrow();
  expect(await findBranchByName(setup.db, projectId, 'too-late')).toBeFalsy();
  expect((await read('second')).current).toEqual({ document: { overview: { title: 'Newer' } } });
});
