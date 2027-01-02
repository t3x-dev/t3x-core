import {
  type AnyDB,
  createApiKey,
  createSession,
  createUser,
  insertPersonalNamespace,
  repositoryAgentDelegations,
  setAppsMayMerge,
} from '@t3x-dev/storage';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { issueAppConnection } from '../lib/mcp-connections';
import { issueRepositoryAgentDelegation } from '../lib/repository-agent-delegation';
import { ensureBuiltInYSchemaArtifacts } from '../lib/yschema-artifact-registry';
import { createTestRateLimitStore, setupTestDB } from './setup';

let db: AnyDB;
const authDisabled = process.env.AUTH_DISABLED;
vi.mock('../lib/db', () => ({ getDB: vi.fn(async () => db), closeDB: vi.fn() }));

import { createApp } from '../app';

const { app } = createApp({ skipLocalAuth: true, rateLimitStore: createTestRateLimitStore() });
const personKey = 't3xk_branch_work_0123456789abcdef';
let cleanup: () => Promise<void>;
let userId: string;

async function send(key: string, method: string, path: string, body?: unknown) {
  const response = await app.request(`/api/v1${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  return { status: response.status, ...(await response.json()) };
}
async function ask(key: string, method: string, path: string, body?: unknown) {
  const { status, data, error } = await send(key, method, path, body);
  expect({ path, status: status < 300, error }).toEqual({ path, status: true, error: undefined });
  return data;
}

beforeAll(async () => {
  delete process.env.AUTH_DISABLED;
  ({ db, cleanup } = await setupTestDB());
  await ensureBuiltInYSchemaArtifacts(db);
  userId = (await createUser(db, { email: 'branch@example.test', name: 'Branch' })).id;
  await createApiKey(db, { name: 'person', userId, keyValue: personKey });
  await insertPersonalNamespace(db, { slug: 'branch-work', ownerUserId: userId });
}, 60_000);

afterAll(async () => {
  if (authDisabled === undefined) delete process.env.AUTH_DISABLED;
  else process.env.AUTH_DISABLED = authDisabled;
  await cleanup();
});

async function connect(clientId: string, before = false) {
  const { credential, grant } = await issueAppConnection(db, {
    userId,
    clientId,
    agentName: clientId,
    projects: 'all',
    mode: 'commit',
    schemaWrite: true,
    days: 7,
  });
  // A connection from before this right existed.
  if (before)
    await db
      .update(repositoryAgentDelegations)
      .set({ branchWork: false })
      .where(eq(repositoryAgentDelegations.keyId, grant.id));
  return credential;
}

const project = async (name: string) =>
  (
    await ask(personKey, 'POST', '/projects', {
      name,
      template: { name: 't3x/care-checklist', version: '1.0.0', with_content: true },
    })
  ).project_id as string;

const heads = async (id: string) => {
  const { branches } = await ask(personKey, 'GET', `/branches?project_id=${id}`);
  return Object.fromEntries(
    branches.map((branch: { name: string; head_commit_hash: string }) => [
      branch.name,
      branch.head_commit_hash,
    ])
  ) as Record<string, string>;
};

/** One saved edit in the draft on a branch. */
async function edit(
  key: string,
  id: string,
  ref: string,
  value: string,
  path = 'care_checklist/items/walk/note'
) {
  const at = `/projects/${id}`;
  const { workspace_id } = await ask(key, 'POST', `${at}/workspaces`, {
    ref,
    expected_head: (await heads(id))[ref],
    request_id: crypto.randomUUID(),
  });
  const authoring = `${at}/workspaces/${encodeURIComponent(workspace_id)}/authoring`;
  const expected = async () => {
    const view = await ask(key, 'GET', authoring);
    return {
      request_id: crypto.randomUUID(),
      expected_workspace_revision: view.workspaceRevision,
      expected_revision: view.compositionRevision,
      expected_ref_head: view.basis.refHead,
    };
  };
  await ask(key, 'POST', `${authoring}/actions`, {
    ...(await expected()),
    operations: [{ set: { path, value } }],
  });
  return { at, authoring, expected };
}

/** One saved edit on a branch, and the answer to the app's own yes. */
async function decide(key: string, id: string, ref: string, value: string) {
  const { at, authoring, expected } = await edit(key, id, ref, value);
  const { view } = await ask(key, 'POST', `${authoring}/reviews`, await expected());
  const transition = `${at}/transitions/${view.transition_id}`;
  const decision = await send(key, 'POST', `${transition}/decisions`, {
    request_id: crypto.randomUUID(),
    outcome: 'accepted',
    precondition: view.precondition,
  });
  return {
    status: decision.status,
    message: decision.error?.message,
    commit: () =>
      ask(key, 'POST', `${transition}/commits`, {
        request_id: crypto.randomUUID(),
        decision_digest: decision.data.decision_digest,
        expected_head: view.precondition.ref_head,
      }),
  };
}

const merging = (pull: Record<string, string>) => ({
  expected_source_commit_id: pull.source_commit_id,
  expected_target_commit_id: pull.target_base_commit_id,
});

it('commits on its own branch, opens a pull request, and merges only where the owner lets it', async () => {
  const id = await project('Path');
  const key = await connect('claude');
  const credential = await ask(key, 'GET', `/auth/me/credential?project_id=${id}`);
  expect(credential.commits_on_branches).toBe(true);

  // Main takes its work through a pull request, also when apps may merge.
  expect((await decide(key, id, 'main', 'Straight to main')).status).toBe(403);

  await ask(key, 'POST', '/branches', { project_id: id, name: 'walks', parent_branch: 'main' });
  const change = await decide(key, id, 'walks', 'Check the lights');
  expect(change.status).toBe(200);
  await change.commit();
  const now = await heads(id);
  expect(now.walks).not.toBe(now.main);

  const pulls = `/projects/${id}/pull-requests`;
  const { number } = await ask(key, 'POST', pulls, {
    title: 'Lights',
    source_branch: 'walks',
    target_branch: 'main',
    expected_source_commit_id: now.walks,
    expected_target_commit_id: now.main,
  });
  const pull = await ask(key, 'GET', `${pulls}/${number}`);
  expect(pull).toMatchObject({ status: 'ready', author_kind: 'agent' });
  expect(pull.author_delegator_id).toContain(userId);

  await setAppsMayMerge(db, id, false);
  const refused = await send(key, 'POST', `${pulls}/${number}/merge`, merging(pull));
  expect(refused).toMatchObject({
    status: 403,
    error: { message: expect.stringContaining('AI apps may merge') },
  });
  await setAppsMayMerge(db, id, true);

  // A yes is for the version that was read.
  await (await decide(key, id, 'walks', 'Check the lights twice')).commit();
  expect((await send(key, 'POST', `${pulls}/${number}/merge`, merging(pull))).status).toBe(409);
  const fresh = await ask(key, 'POST', `${pulls}/${number}/checks/rerun`);
  const merged = await ask(key, 'POST', `${pulls}/${number}/merge`, merging(fresh));
  expect(merged.status).toBe('merged');
  expect((await heads(id)).main).toBe(merged.merge_commit_id);
  const entry = merged.activity.find(({ type }: { type: string }) => type === 'merged');
  expect(entry.details.actor).toMatchObject({ kind: 'agent', delegator: { kind: 'human' } });

  // The merged branch has done its work.
  const gone = { project_id: id, name: 'walks', expected_head: (await heads(id)).walks };
  expect((await send(key, 'DELETE', '/branches', gone)).status).toBe(200);
  // Rules, settings and the project itself stay with people.
  for (const [method, path] of [
    ['PUT', '/branches/rules'],
    ['PUT', `/projects/${id}`],
    ['DELETE', `/projects/${id}`],
  ] as const)
    expect((await send(key, method, path, { project_id: id })).status).toBe(403);
});

it('gives a connection from before no new right', async () => {
  const id = await project('Before');
  const key = await connect('older', true);
  const credential = await ask(key, 'GET', `/auth/me/credential?project_id=${id}`);
  expect(credential.commits_on_branches).toBe(false);
  expect(credential.transition_scopes).not.toContain('transition:decide:accept');
  await ask(key, 'POST', '/branches', { project_id: id, name: 'older', parent_branch: 'main' });
  expect((await decide(key, id, 'older', 'Not by itself')).status).toBe(403);
  expect((await send(key, 'POST', `/projects/${id}/pull-requests`, {})).status).toBe(403);
  for (const path of ['merge', 'close', 'reopen', 'comments'])
    expect((await send(key, 'POST', `/projects/${id}/pull-requests/1/${path}`, {})).status).toBe(
      403
    );

  // Turning the switch off and on again gives it nothing either.
  await setAppsMayMerge(db, id, false);
  await setAppsMayMerge(db, id, true);
  expect((await decide(key, id, 'main', 'Straight to main')).status).toBe(403);
  // Only the wish to let it commit straight to main does.
  await setAppsMayMerge(db, id, true, { straightToMain: true });
  expect((await decide(key, id, 'main', 'Allowed to')).status).toBe(200);
  await setAppsMayMerge(db, id, false);
  expect((await decide(key, id, 'main', 'No longer')).status).toBe(403);
});

it.each([
  ['main', 403],
  ['kept', 200],
])('an app that is kept to %s never commits straight to main', async (branch, status) => {
  const id = await project(`Only ${branch}`);
  await ask(personKey, 'POST', '/branches', {
    project_id: id,
    name: 'kept',
    parent_branch: 'main',
  });
  // The project still has the earlier right, from before branch work.
  await setAppsMayMerge(db, id, true, { straightToMain: true });
  const { credential } = await issueRepositoryAgentDelegation(db, {
    projectId: id,
    userId,
    clientId: `only-${branch}`,
    agentName: 'Kept to one branch',
    options: { branch, branchOnly: true, mode: 'commit', schemaWrite: true, days: 7 },
  });
  const about = await ask(credential, 'GET', '/auth/me/credential');
  expect(about.commits_on_branches).toBe(false);
  expect(about.transition_scopes.includes('transition:decide:accept')).toBe(status === 200);
  const before = await heads(id);
  const change = await decide(credential, id, branch, 'From the app');
  expect(change.status).toBe(status);
  if (status === 200) await change.commit();
  const after = await heads(id);
  expect(after.main).toBe(before.main);
  expect(after.kept !== before.kept).toBe(status === 200);
  expect((await send(credential, 'POST', `/projects/${id}/pull-requests/1/merge`, {})).status).toBe(
    403
  );
});

it('leaves a draft with edits of the person for the person to commit', async () => {
  const id = await project('Together');
  const key = await connect('claude');
  const session = `t3xs_${crypto.randomUUID()}`;
  await createSession(db, {
    rawToken: session,
    authMethod: 'local_password',
    expiresAt: new Date(Date.now() + 86_400_000),
    userId,
  });
  await ask(key, 'POST', '/branches', { project_id: id, name: 'both', parent_branch: 'main' });
  await edit(session, id, 'both', 'Typed by the person', 'care_checklist/items/walk/title');
  const mixed = await decide(key, id, 'both', 'From the app');
  expect(mixed).toMatchObject({
    status: 403,
    message: expect.stringContaining('changes outside the Agent’s own'),
  });
  const { both, main } = await heads(id);
  expect(both).toBe(main);
});
