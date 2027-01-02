import { type DraftActionLedger, parseDraftActionLedger } from '@t3x-dev/application';
import { readRequestNote, requestNoteReferences } from '@t3x-dev/core';
import {
  findRequestNotes,
  getTransitionRefHead,
  getVerifiedTransitionCommitGraph,
  insertBranch,
  insertProject,
  upsertWorkspaceDraft,
} from '@t3x-dev/storage';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { commitReadFields } from '../lib/commit-reading';
import { keepDraftRequestNotes } from '../lib/request-notes';
import {
  initializeWorkspaceAuthoring,
  publishWorkspaceAuthoringAction,
  readWorkspaceAuthoring,
  workspaceAuthoringState,
} from '../lib/workspace-authoring';
import { prepareWorkspaceAuthoringReview } from '../lib/workspace-authoring-review';
import {
  decideWorkspaceTransition,
  resolveWorkspaceTransitionContext,
} from '../lib/workspace-transition';
import { setupTestDB } from './setup';

const ann = { kind: 'human' as const, id: 'human:ann' };
const app = { kind: 'agent' as const, id: 'agent:app', delegator: ann };
let setup: Awaited<ReturnType<typeof setupTestDB>>;
let projectId: string;
let sequence = 0;

beforeAll(async () => {
  setup = await setupTestDB();
  projectId = (await insertProject(setup.db, { name: 'Request notes' })).projectId;
});
afterAll(async () => {
  await setup?.cleanup();
});

async function openWorkspace(workspaceId: string) {
  await insertBranch(setup.db, { projectId, name: workspaceId });
  const draft = await upsertWorkspaceDraft(setup.db, {
    project_id: projectId,
    workspace_id: workspaceId,
    title: workspaceId,
    target_branch: workspaceId,
    workspace_state: {
      targetBranch: workspaceId,
      yopsDraft: { operations: [] },
      schemaBindings: [],
    },
  });
  await initializeWorkspaceAuthoring(setup.db, {
    projectId,
    workspaceId,
    expectedWorkspaceRevision: draft.revision,
    expectedRefHead: null,
    actionId: `init:${workspaceId}`,
    actor: ann,
  });
}

const current = async (workspaceId: string) => {
  const view = await readWorkspaceAuthoring(setup.db, { projectId, workspaceId });
  return {
    expectedRevision: view.compositionRevision,
    expectedWorkspaceRevision: view.workspaceRevision,
    expectedRefHead: view.basis.refHead,
  };
};

async function edit(workspaceId: string, operations: unknown[], quote?: string) {
  const actionId = `edit:${sequence++}`;
  await publishWorkspaceAuthoringAction(setup.db, {
    projectId,
    workspaceId,
    actionId,
    actor: quote ? app : ann,
    channel: quote ? 'mcp' : 'manual',
    operations: operations as never,
    ...(quote ? { source: { quote, url: 'https://claude.ai/chat/1' } } : {}),
    ...(await current(workspaceId)),
  });
  return actionId;
}

const review = async (workspaceId: string) =>
  prepareWorkspaceAuthoringReview({
    db: setup.db,
    projectId,
    workspaceId,
    requestId: `review:${sequence++}`,
    actor: ann,
    ...(await current(workspaceId)),
  });

async function commit(workspaceId: string) {
  const { view } = await review(workspaceId);
  await decideWorkspaceTransition(setup.db, {
    projectId,
    workspaceId,
    transitionId: view.transitionId,
    actor: ann,
    policyBinding: null,
    outcome: 'accepted',
    precondition: view.precondition,
  });
  const { head } = await getTransitionRefHead(setup.db, { projectId, refName: workspaceId });
  const graph = await getVerifiedTransitionCommitGraph(setup.db, projectId, head!);
  const references = requestNoteReferences(graph!.proposal);
  const digests = references.map(({ digest }) => digest);
  const kept = await findRequestNotes(setup.db, projectId, digests);
  return {
    graph: graph!,
    references,
    digests,
    notes: kept.map(({ actionId, note, digest }) => ({
      actionId,
      note: readRequestNote(note, digest),
    })),
  };
}

it('keeps the words of each edit that stands, and only their digest in the commit', async () => {
  await openWorkspace('asked');
  await edit('asked', [{ add: { budget: 5000 }, in: '', name: 'trip' }]);
  const undone = await edit('asked', [{ set: '/trip/budget', to: 4800 }], 'Maybe 4,800');
  const asked = await edit('asked', [{ set: '/trip/budget', to: 4500 }], 'Make it 4,500');

  const { graph, references, digests, notes } = await commit('asked');
  expect(references.map(({ edit }) => edit)).toEqual([3]);
  expect(digests).toHaveLength(1);
  expect(notes.map(({ actionId }) => actionId)).toEqual([asked]);
  expect(notes[0]!.actionId).not.toBe(undone);
  expect(notes[0]!.note).toMatchObject({
    sources: [{ text: 'Make it 4,500', uri: 'https://claude.ai/chat/1' }],
    from: { kind: 'agent', id: 'agent:app' },
    for: ann,
  });
  expect(JSON.stringify([graph.commit, graph.proposal, graph.decision])).not.toContain('Make it');
  // The name of the commit still comes from what it changed.
  const { message } = await commitReadFields(setup.db, projectId, graph, null);
  expect(message).toBeNull();
});

it('names the same notes when the same draft is prepared again', async () => {
  await openWorkspace('again');
  await edit('again', [{ add: 'Lisbon', in: '', name: 'city' }], 'Let us go to Lisbon');
  const [first, second] = [await review('again'), await review('again')];
  expect(second.view.transition.claims.proposal).toEqual(first.view.transition.claims.proposal);
});

it('asks for no words when a person edits by hand', async () => {
  await openWorkspace('by_hand');
  await edit('by_hand', [{ add: 'Porto', in: '', name: 'city' }]);
  const { graph, digests } = await commit('by_hand');
  expect(digests).toEqual([]);
  expect(graph.proposal.predicate.intent).toEqual({ mode: 'unspecified' });
});

it('points to a chat message that was not quoted, without copying it', async () => {
  const uri = (kind: string) => `t3x://projects/${projectId}/${kind}`;
  const turn = {
    uri: uri('conversations/c/turns/sha256%3Aabc'),
    mediaType: 'text/plain',
    digest: 'sha256:1',
  };
  const page = { uri: uri('materials/m'), mediaType: 'text/plain', digest: 'sha256:2' };
  await openWorkspace('chat');
  const actionId = await edit('chat', [{ add: 120, in: '', name: 'fee' }]);
  const { workspace } = await resolveWorkspaceTransitionContext(setup.db, {
    projectId,
    workspaceId: 'chat',
  });
  const ledger = parseDraftActionLedger(workspaceAuthoringState(workspace).ledger);
  const spoken = {
    ...ledger,
    actions: ledger.actions.map((action) => ({
      ...action,
      channel: 'assistant',
      generation: {
        preparation: {
          context: { sources: [turn, page] },
          bindings: [
            {
              evidence: [
                {
                  resource: page,
                  locator: { scheme: 't3x.text-quote/v1', value: { quote: 'Fee: 120' } },
                },
              ],
            },
          ],
        },
      },
    })),
  } as unknown as DraftActionLedger;
  const references = await keepDraftRequestNotes(
    setup.db,
    { projectId, workspaceId: 'chat' },
    spoken
  );
  const [kept] = await findRequestNotes(
    setup.db,
    projectId,
    references.map(({ digest }) => digest)
  );
  expect(kept!.actionId).toBe(actionId);
  expect(readRequestNote(kept!.note, kept!.digest)!.sources).toEqual([
    { uri: turn.uri, digest: 'sha256:1' },
    { text: 'Fee: 120', uri: page.uri, digest: 'sha256:2', check: 'found' },
  ]);
});
