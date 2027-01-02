import { type AnyDB, createApiKey, createUser, insertPersonalNamespace } from '@t3x-dev/storage';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { ensureBuiltInYSchemaArtifacts } from '../lib/yschema-artifact-registry';
import { createTestRateLimitStore, setupTestDB } from './setup';

let db: AnyDB;
const authDisabled = process.env.AUTH_DISABLED;
vi.mock('../lib/db', () => ({ getDB: vi.fn(async () => db), closeDB: vi.fn() }));

import { createApp } from '../app';

const { app } = createApp({ skipLocalAuth: true, rateLimitStore: createTestRateLimitStore() });
const key = 't3xk_comment_source_0123456789abcdef';
let cleanup: () => Promise<void>;

async function send(method: string, path: string, body?: unknown) {
  const response = await app.request(`/api/v1${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  return { status: response.status, ...(await response.json()) };
}
async function ask(method: string, path: string, body?: unknown) {
  const { status, data, error } = await send(method, path, body);
  expect({ path, status: status < 300, error }).toEqual({ path, status: true, error: undefined });
  return data;
}

beforeAll(async () => {
  delete process.env.AUTH_DISABLED;
  ({ db, cleanup } = await setupTestDB());
  await ensureBuiltInYSchemaArtifacts(db);
  const { id: userId } = await createUser(db, { email: 'words@example.test', name: 'Words' });
  await createApiKey(db, {
    name: 'words',
    userId,
    keyValue: key,
    transitionScopes: [
      'transition:inspect',
      'transition:propose',
      'transition:verify',
      'transition:decide:accept',
      'transition:commit:create',
      'transition:ref:advance',
    ],
  });
  await insertPersonalNamespace(db, { slug: 'comment-source', ownerUserId: userId });
}, 60_000);

afterAll(async () => {
  if (authDisabled === undefined) delete process.env.AUTH_DISABLED;
  else process.env.AUTH_DISABLED = authDisabled;
  await cleanup();
});

const DRAFT = 'workspace_branch:ideas';

/** One edit in the draft of the branch, and the commit of it. */
async function commit(
  project: string,
  name: string,
  source?: unknown,
  earlier: { value: string; source?: unknown }[] = []
) {
  const at = `/projects/${project}`;
  const authoring = `${at}/workspaces/${encodeURIComponent(DRAFT)}/authoring`;
  const expected = async () => {
    const view = await ask('GET', authoring);
    return {
      request_id: crypto.randomUUID(),
      expected_workspace_revision: view.workspaceRevision,
      expected_revision: view.compositionRevision,
      expected_ref_head: view.basis.refHead,
    };
  };
  const note = 'care_checklist/items/walk/note';
  for (const { value, source: from } of earlier)
    await ask('POST', `${authoring}/actions`, {
      ...(await expected()),
      operations: [{ set: { path: note, value } }],
      ...(from ? { source: from } : {}),
    });
  const saved = await send('POST', `${authoring}/actions`, {
    ...(await expected()),
    operations: [{ set: { path: earlier.length ? 'care_checklist/title' : note, value: name } }],
    ...(source ? { source } : {}),
  });
  if (saved.status >= 300) return saved;
  const { view } = await ask('POST', `${authoring}/reviews`, await expected());
  const transition = `${at}/transitions/${view.transition_id}`;
  const decision = await ask('POST', `${transition}/decisions`, {
    request_id: crypto.randomUUID(),
    outcome: 'accepted',
    precondition: view.precondition,
  });
  return ask('POST', `${transition}/commits`, {
    request_id: crypto.randomUUID(),
    decision_digest: decision.decision_digest,
    expected_head: view.precondition.ref_head,
  });
}

it('names a comment as the source of a change, and shows the commit beside the comment', async () => {
  const { project_id: project } = await ask('POST', '/projects', {
    name: 'Care',
    template: { name: 't3x/care-checklist', version: '1.0.0', with_content: true },
  });
  await ask('POST', '/branches', { project_id: project, name: 'ideas', parent_branch: 'main' });
  const { branches } = await ask('GET', `/branches?project_id=${project}`);
  const { workspaces } = await ask('GET', `/projects/${project}/workspaces`);
  const draft = workspaces.find(({ id }: { id: string }) => id === DRAFT);
  if (!draft.hasAuthoring)
    await ask('POST', `/projects/${project}/workspaces/${encodeURIComponent(DRAFT)}/authoring`, {
      request_id: crypto.randomUUID(),
      expected_workspace_revision: draft.revision,
      expected_ref_head: branches[0].head_commit_hash,
    });
  const first = await commit(project, 'Check the tyres');
  const { number } = await ask('POST', `/projects/${project}/pull-requests`, {
    source_branch: 'ideas',
    target_branch: 'main',
    expected_source_commit_id: first.commit_digest,
    expected_target_commit_id: branches[0].head_commit_hash,
    title: 'Tyres',
  });
  const request = `/projects/${project}/pull-requests/${number}`;
  const waiting = async () =>
    (await ask('GET', `/projects/${project}/pull-request-comments?branch=ideas`)).comments;
  await ask('POST', `${request}/comments`, { body: 'Please add the brakes too.' });
  const [comment] = await waiting();
  expect(comment).toMatchObject({ answered: null, resolved: null });

  const at = { pull_request_number: number, id: comment.id };
  const quote = 'add the brakes';
  for (const wrong of [
    { quote: 'add the lights', comment: at },
    { quote, comment: { ...at, id: 'pract_unknown' } },
    { quote, comment: at, url: 'https://example.com' },
  ])
    expect((await commit(project, 'Check the brakes', wrong)).status).toBe(400);
  expect(await waiting()).toHaveLength(1);

  const { commit_digest: digest } = await commit(project, 'Check the brakes', {
    quote,
    comment: at,
  });
  const changes = await ask(
    'GET',
    `/projects/${project}/commits/${encodeURIComponent(digest)}/changes`
  );
  expect(changes.actions[0].action.reportedSource).toMatchObject({
    quote,
    url: `t3x://projects/${project}/pull-requests/${number}/comments/${comment.id}`,
  });
  expect(changes.actions[0].action.words).toBe('same');
  const { comments, activity } = await ask('GET', request);
  expect(comments[0]).toMatchObject({ answered: { commit: digest }, resolved: null });
  expect(activity.filter(({ type }: { type: string }) => type === 'comment_answered')).toHaveLength(
    1
  );
  // Nobody has to answer it a second time.
  expect(await waiting()).toEqual([]);

  // Opened again, it waits for another answer.
  const resolution = (resolved: boolean) =>
    ask('POST', `${request}/comments/${comment.id}/resolution`, { resolved });
  await resolution(true);
  await resolution(false);
  expect(await waiting()).toMatchObject([{ id: comment.id, answered: null, resolved: null }]);

  // A change that was taken back in the draft is not in the commit, so it answers nothing.
  const back = await commit(project, 'Before the walk', undefined, [
    { value: 'Check the brakes twice', source: { quote, comment: at } },
    { value: 'Check the brakes' },
  ]);
  expect(back.status).toBeUndefined();
  expect(await waiting()).toHaveLength(1);
});
