import { type DraftActionLedger, parseDraftActionLedger } from '@t3x-dev/application';
import { readRequestNote, requestNoteReferences } from '@t3x-dev/core';
import {
  changeSources,
  findRequestNotes,
  getTransitionRefHead,
  getVerifiedTransitionCommitGraph,
  insertBranch,
  insertProject,
  requestNotes,
  upsertWorkspaceDraft,
} from '@t3x-dev/storage';
import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { readCommitChanges } from '../lib/commit-changes';
import { commitReadFields } from '../lib/commit-reading';
import { readCommit } from '../lib/repository-reading';
import { removeCommittedWords } from '../lib/request-note-removal';
import { keepDraftRequestNotes } from '../lib/request-notes';
import { localDevelopmentRequestPrincipal, setRequestPrincipal } from '../lib/request-principal';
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
import { commitRoutes } from '../routes/commits.openapi';
import { placesHolding } from './helpers/places-holding';
import { setupTestDB } from './setup';

const runtime = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('../lib/db', () => ({ getDB: async () => runtime.db }));

const ann = { kind: 'human' as const, id: 'human:ann' };
const app = { kind: 'agent' as const, id: 'agent:app', delegator: ann };
let setup: Awaited<ReturnType<typeof setupTestDB>>;
let projectId: string;
let sequence = 0;

beforeAll(async () => {
  setup = await setupTestDB();
  runtime.db = setup.db;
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
      note: readRequestNote(note!, digest),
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
  expect(readRequestNote(kept!.note!, kept!.digest)!.sources).toEqual([
    { uri: turn.uri, digest: 'sha256:1' },
    { text: 'Fee: 120', uri: page.uri, digest: 'sha256:2', check: 'found' },
  ]);
});

it('notices when the saved words no longer match the commit', async () => {
  await openWorkspace('checked');
  const actionId = await edit('checked', [{ add: 4500, in: '', name: 'budget' }], 'At most 4,500');
  await edit('checked', [{ add: 'Kyoto', in: '', name: 'city' }]);
  const { digests } = await commit('checked');
  const { head } = await getTransitionRefHead(setup.db, { projectId, refName: 'checked' });
  const words = async () =>
    (await readCommitChanges(setup.db, projectId, head!))!.actions.map(
      ({ action }) => [action.sequence, action.words] as const
    );
  const told = () =>
    readCommit(setup.db, projectId, { commit: head!, from: 0, by: () => 'a person' });
  const source = and(eq(changeSources.projectId, projectId), eq(changeSources.actionId, actionId));
  // The edit by hand has no words, so nothing is said about it.
  expect(await words()).toEqual([
    [2, undefined],
    [1, 'same'],
  ]);
  expect(await told()).toMatchObject({
    asked: [
      {
        words: 'same',
        sources: [{ quote: 'At most 4,500', address: 'https://claude.ai/chat/1' }],
      },
    ],
  });

  await setup.db.update(changeSources).set({ quote: 'At most 5,400' }).where(source);
  expect((await words())[1]).toEqual([1, 'changed']);
  await setup.db.update(changeSources).set({ quote: 'At most 4,500' }).where(source);
  expect((await words())[1]).toEqual([1, 'same']);

  const note = eq(requestNotes.digest, digests[0]!);
  const [kept] = await setup.db.select().from(requestNotes).where(note);
  await setup.db
    .update(requestNotes)
    .set({ note: kept!.note!.replace('4,500', '5,400') })
    .where(note);
  expect((await words())[1]).toEqual([1, 'changed']);
  expect(await told()).toMatchObject({ asked: [{ words: 'changed' }] });

  await setup.db.delete(requestNotes).where(note);
  expect((await words())[1]).toEqual([1, 'missing']);
  expect(await told()).toMatchObject({ asked: [{ words: 'missing' }] });
});

it('removes the words of one edit for good, and the commit stays valid', async () => {
  await openWorkspace('removed');
  const secret = 'heron twenty-two';
  const first = await edit('removed', [{ add: 22, in: '', name: 'seats' }], `Ask for ${secret}`);
  await edit('removed', [{ add: 'Kyoto', in: '', name: 'city' }], 'Kyoto it is');
  const { digests } = await commit('removed');
  const { head } = await getTransitionRefHead(setup.db, { projectId, refName: 'removed' });
  const remove = (actorId: string, owner = false, actionId = first) =>
    removeCommittedWords(setup.db, { projectId, commit: head!, actionId }, { actorId, owner });
  const read = async (actorId = ann.id, owner = false) =>
    (await readCommitChanges(setup.db, projectId, head!, undefined, {
      actorId,
      owner,
    }))!.actions.map(({ action }) => action);

  expect(await placesHolding(setup.sql, secret)).not.toEqual([]);
  // The app wrote it for Ann. Another person can only when they own the project.
  expect((await read()).map(({ wordsRemovable }) => wordsRemovable)).toEqual([true, true]);
  expect((await read('human:ben'))[1]!.wordsRemovable).toBeUndefined();
  expect((await read('human:ben', true))[1]!.wordsRemovable).toBe(true);
  expect(await remove('human:ben')).toBe('forbidden');
  expect(await remove(ann.id, false, 'edit:unknown')).toBe('not_found');

  expect(await remove(ann.id)).toBe('removed');
  expect(await placesHolding(setup.sql, secret)).toEqual([]);
  const [other, gone] = await read();
  expect(other).toMatchObject({ words: 'same', wordsRemovable: true });
  expect(gone).toMatchObject({
    words: 'removed',
    wordsRemoval: { actorId: ann.id, removedAt: expect.any(String) },
    reportedSource: { quote: '', url: 'https://claude.ai/chat/1' },
  });
  expect(gone!.wordsRemovable).toBeUndefined();
  const graph = await getVerifiedTransitionCommitGraph(setup.db, projectId, head!);
  expect(requestNoteReferences(graph!.proposal).map(({ digest }) => digest)).toEqual(digests);
  const told = await readCommit(setup.db, projectId, {
    commit: head!,
    from: 0,
    by: () => 'a person',
  });
  expect(JSON.stringify(told)).not.toContain(secret);
  expect((told as { asked: { words: string }[] }).asked.map(({ words }) => words).sort()).toEqual([
    'removed',
    'same',
  ]);

  // A second removal changes nothing, so the first person and time stay.
  expect(await remove('human:ben', true)).toBe('removed');
  expect((await read())[1]!.wordsRemoval).toEqual(gone!.wordsRemoval);
});

it('lets a person remove words, and never an app', async () => {
  await openWorkspace('by_person');
  const actionId = await edit('by_person', [{ add: 1, in: '', name: 'bags' }], 'One bag');
  await commit('by_person');
  const { head } = await getTransitionRefHead(setup.db, { projectId, refName: 'by_person' });
  const path = `/v1/projects/${projectId}/commits/${head}`;
  const removal = `${path}/actions/${encodeURIComponent(actionId)}/words-removal`;
  const person = new Hono();
  person.use('*', async (c, next) => {
    setRequestPrincipal(c as never, localDevelopmentRequestPrincipal());
    await next();
  });
  person.route('/', commitRoutes);
  const words = async () => {
    const response = await person.request(`${path}/changes`);
    return (await response.json()).data.actions[0].action;
  };

  expect((await commitRoutes.request(removal, { method: 'POST' })).status).toBe(403);
  expect(await words()).toMatchObject({ words: 'same', wordsRemovable: true });
  expect((await person.request(removal, { method: 'POST' })).status).toBe(200);
  expect(await words()).toMatchObject({
    words: 'removed',
    wordsRemoval: { actorId: 'human:local-user' },
  });
  expect(
    (await person.request(removal.replace('edit%3A', 'other%3A'), { method: 'POST' })).status
  ).toBe(404);
});
