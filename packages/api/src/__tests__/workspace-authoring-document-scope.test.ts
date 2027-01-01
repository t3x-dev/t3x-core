import {
  DraftAuthoringConflictError,
  drafts,
  findWorkspaceDraft,
  getTransitionRefHead,
  insertBranch,
  insertProject,
  upsertWorkspaceDraft,
} from '@t3x-dev/storage';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  initializeWorkspaceAuthoring,
  publishWorkspaceAuthoringAction,
  readWorkspaceAuthoring,
} from '../lib/workspace-authoring';
import { prepareWorkspaceAuthoringReview } from '../lib/workspace-authoring-review';
import { decideWorkspaceTransition } from '../lib/workspace-transition';
import { setupTestDB } from './setup';

const actor = { kind: 'human' as const, id: 'human:document-scope' };
const document = { overview: { title: 'Plan' } };
let setup: Awaited<ReturnType<typeof setupTestDB>>;
let projectId: string;
let sequence = 0;

beforeAll(async () => {
  setup = await setupTestDB();
  projectId = (await insertProject(setup.db, { name: 'Document scope' })).projectId;
});
afterAll(async () => {
  await setup?.cleanup();
});

const starter = [{ canonicalName: 't3x/document', version: 'v1', mode: 'pinned' }];
async function openWorkspace(workspaceId: string, schemaBindings: unknown[] = starter) {
  await insertBranch(setup.db, { projectId, name: workspaceId });
  const draft = await upsertWorkspaceDraft(setup.db, {
    project_id: projectId,
    workspace_id: workspaceId,
    title: workspaceId,
    target_branch: workspaceId,
    workspace_state: {
      targetBranch: workspaceId,
      yopsDraft: { operations: [] },
      schemaBindings,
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

async function edit(workspaceId: string, values: Record<string, unknown>) {
  const view = await readWorkspaceAuthoring(setup.db, { projectId, workspaceId });
  await publishWorkspaceAuthoringAction(setup.db, {
    projectId,
    workspaceId,
    actionId: `edit:${sequence++}`,
    actor,
    channel: 'manual',
    operations: Object.entries(values).map(([path, value]) => ({ set: { path, value } })) as never,
    expectedRevision: view.compositionRevision,
    expectedWorkspaceRevision: view.workspaceRevision,
    expectedRefHead: view.basis.refHead,
  });
}

async function review(workspaceId: string) {
  const view = await readWorkspaceAuthoring(setup.db, { projectId, workspaceId });
  return prepareWorkspaceAuthoringReview({
    db: setup.db,
    projectId,
    workspaceId,
    requestId: `review:${sequence++}`,
    actor,
    expectedRevision: view.compositionRevision,
    expectedWorkspaceRevision: view.workspaceRevision,
    expectedRefHead: view.basis.refHead,
  });
}

async function decide(
  workspaceId: string,
  outcome: 'accepted' | 'overridden',
  decisionReason?: string
) {
  const prepared = await review(workspaceId);
  return decideWorkspaceTransition(setup.db, {
    projectId,
    workspaceId,
    transitionId: prepared.view.transitionId,
    actor,
    policyBinding: null,
    outcome,
    ...(decisionReason ? { decisionReason } : {}),
    precondition: prepared.view.precondition,
  });
}

describe('strict schema covers the whole reviewed document', () => {
  it('blocks a new section outside the schema root until it is removed', async () => {
    await openWorkspace('new_section');
    await edit('new_section', { document, junk: { note: 'outside the schema' } });
    await expect(decide('new_section', 'accepted')).rejects.toMatchObject({
      failures: [expect.objectContaining({ code: 'VALIDATION_FAILED' })],
    });

    const view = await readWorkspaceAuthoring(setup.db, {
      projectId,
      workspaceId: 'new_section',
    });
    await publishWorkspaceAuthoringAction(setup.db, {
      projectId,
      workspaceId: 'new_section',
      actionId: 'remove-junk',
      actor,
      channel: 'manual',
      operations: [{ unset: { path: 'junk' } }] as never,
      expectedRevision: view.compositionRevision,
      expectedWorkspaceRevision: view.workspaceRevision,
      expectedRefHead: view.basis.refHead,
    });
    expect((await decide('new_section', 'accepted')).commit).toBeTruthy();
  });

  it('keeps a document that already has an outside section editable', async () => {
    await openWorkspace('older_document', []);
    await edit('older_document', { document, legacy: { note: 'already in history' } });
    await decide('older_document', 'accepted');
    const draft = await findWorkspaceDraft(setup.db, projectId, 'older_document');
    await setup.db
      .update(drafts)
      .set({ workspaceStateJson: { ...draft!.workspace_state, schemaBindings: starter } })
      .where(eq(drafts.id, draft!.id));
    await edit('older_document', { 'document/overview/title': 'Updated plan' });
    expect((await decide('older_document', 'accepted')).commit).toBeTruthy();

    await edit('older_document', { another: { note: 'new' } });
    await expect(decide('older_document', 'accepted')).rejects.toMatchObject({
      failures: [expect.objectContaining({ code: 'VALIDATION_FAILED' })],
    });
  });
});

it('commits only the content a review showed, never a later edit', async () => {
  const workspaceId = 'edited_after_review';
  await openWorkspace(workspaceId);
  await edit(workspaceId, { document });
  const prepared = await review(workspaceId);
  await edit(workspaceId, { 'document/overview/title': 'Not reviewed' });
  const current = await readWorkspaceAuthoring(setup.db, { projectId, workspaceId });
  const approve = (transitionId: string, precondition: typeof prepared.view.precondition) =>
    decideWorkspaceTransition(setup.db, {
      projectId,
      workspaceId,
      transitionId,
      actor,
      policyBinding: null,
      outcome: 'accepted',
      precondition,
    });
  const head = async () =>
    (await getTransitionRefHead(setup.db, { projectId, refName: workspaceId })).head;

  await expect(
    approve(prepared.view.transitionId, prepared.view.precondition)
  ).rejects.toBeInstanceOf(DraftAuthoringConflictError);
  // Naming the newer draft version does not make the older review current.
  await expect(
    approve(prepared.view.transitionId, {
      ...prepared.view.precondition,
      workspaceRevision: current.workspaceRevision,
    })
  ).rejects.toBeInstanceOf(DraftAuthoringConflictError);
  expect(await head()).toBeNull();

  const next = await review(workspaceId);
  const { commit } = await approve(next.view.transitionId, next.view.precondition);
  expect(commit).toBeTruthy();
  const committed = await getTransitionRefHead(setup.db, { projectId, refName: workspaceId });
  expect(committed.format === 'empty' ? null : committed.state.value).toMatchObject({
    document: { overview: { title: 'Not reviewed' } },
  });
});

describe('a project that starts from files', () => {
  const files = { 'workflow.yaml': { checks: ['tests'] }, app: { 'web.yaml': { port: 80 } } };
  const schemaOf = async (workspaceId: string) =>
    (await readWorkspaceAuthoring(setup.db, { projectId, workspaceId })).currentSchema;

  it('accepts any file and commits it without a Schema choice', async () => {
    await openWorkspace('from_files', []);
    await edit('from_files', { files });
    expect(await schemaOf('from_files')).toMatchObject({
      status: 'bound',
      bindings: [{ canonicalName: 't3x/files', version: 'v1' }],
    });
    expect((await decide('from_files', 'accepted')).commit).toBeTruthy();
    await edit('from_files', { 'files/app/db.yaml': { port: 5432 } });
    expect((await decide('from_files', 'accepted')).commit).toBeTruthy();
  });

  it('never guesses a Schema for other content or replaces a chosen one', async () => {
    await openWorkspace('other_content', []);
    await edit('other_content', { notes: { text: 'hello' } });
    await edit('other_content', { files });
    expect((await schemaOf('other_content')).status).toBe('unbound');
    await openWorkspace('chosen');
    await edit('chosen', { files });
    expect(await schemaOf('chosen')).toMatchObject({
      bindings: [{ canonicalName: 't3x/document' }],
    });
  });
});
