import type { ApiKey } from '@t3x-dev/core';
import {
  type AnyDB,
  branches,
  createApiKey,
  createPostgresCollaborationLifecycleUnitOfWork,
  getTransitionPolicyBinding,
  insertPersonalNamespace,
  insertProject,
  namespaceMemberships,
  projectGrants,
  upsertWorkspaceDraft,
  users,
} from '@t3x-dev/storage';
import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupTestDB } from './setup';

let mockDB: AnyDB;
vi.mock('../lib/db', () => ({ getDB: vi.fn(() => Promise.resolve(mockDB)), closeDB: vi.fn() }));

import { isOwnProposal } from '../lib/own-proposal';
import { delegatedRefPolicy } from '../lib/repository-agent-delegation';
import { needsPullRequest, protectAfterFirstCommit } from '../lib/shared-main';
import {
  INDEPENDENT_REVIEW_REF_POLICY,
  isPullRequestRule,
} from '../lib/transition-control-plane/applicable-policy';
import { WORKSPACE_AUTHORING_REVIEW_ACTOR } from '../lib/workspace-authoring-actor';
import { branchRoutes } from '../routes/branches.openapi';
import { collaborationCommandRoutes } from '../routes/collaboration-commands.openapi';
import { transitionPolicyBindingRoutes } from '../routes/transition-policy-bindings.openapi';

const OWNER = 'user_shared_main_owner';
let caller = OWNER;
const app = new Hono();
app.use('*', async (c, next) => {
  const apiKey: ApiKey = {
    id: 'ak_shared_main',
    user_id: caller,
    project_id: null,
    principal_kind: 'human',
    transition_scopes: [],
    key_prefix: 'test',
    name: 'test',
  };
  c.set('apiKey', apiKey);
  return next();
});
app.route('/', collaborationCommandRoutes);
app.route('/', branchRoutes);
app.route('/', transitionPolicyBindingRoutes);

let cleanup: () => Promise<void>;
let namespaceId: string;
let run = 0;

async function send(method: string, path: string, body?: unknown) {
  const response = await app.request(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  expect(response.status, await response.clone().text()).toBeLessThan(300);
  return (await response.json()).data;
}
async function project(committed = true) {
  const { projectId } = await insertProject(mockDB, {
    name: `Shared ${crypto.randomUUID()}`,
    ownerId: OWNER,
    namespaceId,
  });
  await send('GET', `/v1/branches?project_id=${projectId}`);
  if (committed) await commit(projectId);
  return projectId;
}
const commit = (projectId: string) =>
  mockDB
    .update(branches)
    .set({ headCommitHash: `sha256:${'a'.repeat(64)}` })
    .where(and(eq(branches.projectId, projectId), eq(branches.name, 'main')));
const person = (name: string) => ({ kind: 'human', principal_id: `user_shared_main_${name}` });
const guest = (id: string, name: string, role = 'editor', expires_at: string | null = null) =>
  send('PUT', `/v1/projects/${id}/guests`, { principal: person(name), role, expires_at });
const member = (name: string, role = 'editor') =>
  send('PUT', `/v1/namespaces/${namespaceId}/members`, { principal: person(name), role });
const rule = (id: string, branch = 'main') => getTransitionPolicyBinding(mockDB, id, branch);

describe('main in a project that several people edit', () => {
  beforeAll(async () => {
    const setup = await setupTestDB();
    mockDB = setup.db;
    cleanup = setup.cleanup;
    await mockDB.insert(users).values(
      ['owner', 'second', 'third'].map((name) => ({
        id: `user_shared_main_${name}`,
        emailVerified: true,
      }))
    );
  });
  beforeEach(async () => {
    const account = await insertPersonalNamespace(mockDB, { slug: `shared-main-${++run}` });
    namespaceId = account.namespaceId;
    await createPostgresCollaborationLifecycleUnitOfWork(mockDB).transaction(async (tx) => {
      await tx.lockNamespace(namespaceId);
      await tx.upsertNamespaceMembership({
        namespaceId,
        principal: { kind: 'human', principal_id: OWNER },
        role: 'admin',
      });
    });
    await mockDB
      .update(namespaceMemberships)
      .set({ role: 'owner' })
      .where(eq(namespaceMemberships.namespaceId, namespaceId));
  });
  afterAll(async () => cleanup());

  it('asks for a pull request, not for another person, from the second editor on', async () => {
    const id = await project();
    const other = await project();
    await guest(id, 'second', 'viewer');
    expect(await rule(id)).toBeNull();
    await guest(id, 'second');
    expect((await rule(id))?.policy.authorization.allowSelfApproval).toBe(true);
    expect(await needsPullRequest(mockDB, { projectId: id, refName: 'main' })).toBe(true);
    expect(await needsPullRequest(mockDB, { projectId: other, refName: 'main' })).toBe(false);
    expect(await rule(other)).toBeNull();
    const [main] = (await send('GET', `/v1/branches?project_id=${id}`)).branches;
    expect(main.rules.commit).toEqual({
      require_pull_request: true,
      require_independent_review: false,
      source: 'preset',
    });
  });

  it('protects every project of an account that gets a second editor', async () => {
    const ids = [await project(), await project()];
    const empty = await project(false);
    await member('second');
    for (const id of ids) expect(await rule(id)).not.toBeNull();
    // Nobody could make the first commit otherwise.
    expect(await rule(empty)).toBeNull();
    await commit(empty);
    await protectAfterFirstCommit(mockDB, empty, 'main');
    expect(await rule(empty)).not.toBeNull();
  });

  it('keeps the choice of an owner when more people come', async () => {
    const id = await project();
    await guest(id, 'second');
    await send('PUT', '/v1/branches/rules', {
      project_id: id,
      branch_name: 'main',
      rules: { commit: { require_pull_request: false } },
    });
    expect(await rule(id)).toBeNull();
    await guest(id, 'second', 'admin');
    await guest(id, 'third');
    expect(await rule(id)).toBeNull();
  });

  it('keeps the rule on its own branch when an owner asked for it', async () => {
    const id = await project();
    await send('PUT', '/v1/branches/rules', {
      project_id: id,
      branch_name: 'main',
      rules: { commit: { require_independent_review: true } },
    });
    await mockDB.update(branches).set({ headCommitHash: null }).where(eq(branches.projectId, id));
    const branch = await send('POST', '/v1/branches', {
      project_id: id,
      name: 'feature',
      parent_branch: 'main',
    });
    expect(branch.rules.commit).toEqual({
      require_pull_request: false,
      require_independent_review: false,
      source: 'default',
    });
  });

  it('still asks for a pull request when an owner no longer asks for another reviewer', async () => {
    const id = await project();
    await guest(id, 'second');
    const ask = (require_independent_review: boolean) =>
      send('PUT', '/v1/branches/rules', {
        project_id: id,
        branch_name: 'main',
        rules: { commit: { require_independent_review } },
      });
    expect((await ask(true)).rules.commit.require_independent_review).toBe(true);
    expect((await rule(id))?.policy.authorization.allowSelfApproval).toBe(false);
    expect((await ask(false)).rules.commit).toMatchObject({
      require_pull_request: true,
      require_independent_review: false,
    });
    expect(isPullRequestRule(await rule(id))).toBe(true);
  });

  it('lets the first commit in, which has no branch to come from', async () => {
    const id = await project(false);
    await send('PUT', '/v1/branches/rules', {
      project_id: id,
      branch_name: 'main',
      rules: { commit: { require_pull_request: true } },
    });
    const main = { projectId: id, refName: 'main' };
    expect(await needsPullRequest(mockDB, main)).toBe(false);
    await commit(id);
    expect(await needsPullRequest(mockDB, main)).toBe(true);
  });

  it('lets an editor read the rule but not change it', async () => {
    const id = await project();
    await guest(id, 'second');
    const change = () =>
      app.request('/v1/branches/rules', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project_id: id,
          branch_name: 'main',
          rules: { commit: { require_pull_request: false } },
        }),
      });
    caller = 'user_shared_main_second';
    try {
      expect((await change()).status).toBe(403);
    } finally {
      caller = OWNER;
    }
    expect(await rule(id)).not.toBeNull();
    expect((await change()).status).toBe(200);
  });

  it('takes changes through a pull request where another reviewer is asked for', async () => {
    const id = await project();
    await send('PUT', '/v1/branches/rules', {
      project_id: id,
      branch_name: 'main',
      rules: { commit: { require_independent_review: true } },
    });
    expect(await needsPullRequest(mockDB, { projectId: id, refName: 'main' })).toBe(true);
  });

  it('gives an editor no other way to change the rule', async () => {
    const id = await project();
    await guest(id, 'second');
    const path = `/v1/projects/${id}/transition-policy-binding`;
    caller = 'user_shared_main_second';
    try {
      const removed = await app.request(`${path}?ref_name=main`, { method: 'DELETE' });
      expect(removed.status).toBe(403);
      const changed = await app.request(path, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ref_name: 'main',
          uri: 't3x://policies/mine/v1',
          policy: INDEPENDENT_REVIEW_REF_POLICY.policy,
        }),
      });
      expect(changed.status).toBe(403);
    } finally {
      caller = OWNER;
    }
    expect(await rule(id)).not.toBeNull();
  });

  it('rests while nobody else can edit, but never a rule that an owner chose', async () => {
    const [left, expired, chosen] = [await project(), await project(), await project()];
    await send('PUT', '/v1/branches/rules', {
      project_id: chosen,
      branch_name: 'main',
      rules: { commit: { require_independent_review: true } },
    });
    for (const id of [left, expired, chosen]) {
      await guest(id, 'second');
      const [grant] = await mockDB
        .select({ id: projectGrants.grantId })
        .from(projectGrants)
        .where(eq(projectGrants.projectId, id));
      const grant_id = grant?.id as string;
      expect(await rule(id)).not.toBeNull();
      if (id === expired)
        await mockDB
          .update(projectGrants)
          .set({ createdAt: new Date(Date.now() - 5000), expiresAt: new Date(Date.now() - 1000) })
          .where(eq(projectGrants.grantId, grant_id));
      else
        expect(
          (await app.request(`/v1/projects/${id}/guests/${grant_id}`, { method: 'DELETE' })).status
        ).toBe(200);
    }
    expect(await rule(left)).toBeNull();
    expect(await rule(expired)).toBeNull();
    expect(await rule(chosen)).not.toBeNull();
    const [main] = (await send('GET', `/v1/branches?project_id=${left}`)).branches;
    expect(main.rules.commit.require_pull_request).toBe(false);
    await guest(left, 'third');
    expect(await rule(left)).not.toBeNull();
  });

  it("does not take a person's own AI as another reviewer", async () => {
    const id = await project();
    const key = await createApiKey(mockDB, {
      name: 'My AI',
      keyValue: `t3xk_${crypto.randomUUID()}`,
      projectId: id,
      userId: OWNER,
      principalKind: 'agent',
      delegatorUserId: OWNER,
    });
    await upsertWorkspaceDraft(mockDB, {
      project_id: id,
      workspace_id: 'draft-with-ai-text',
      title: 'Draft',
      target_branch: 'main',
      owner: { kind: 'human', id: OWNER },
      workspace: {},
    } as Parameters<typeof upsertWorkspaceDraft>[1]);
    const owner = { kind: 'human' as const, id: `user:${OWNER}` };
    const second = { kind: 'human' as const, id: 'user:user_shared_main_second' };
    const app = { kind: 'agent' as const, id: `agent:api-key:${key.id}` };
    const own = (proposer: typeof owner | typeof app, decider: typeof owner | typeof app) =>
      isOwnProposal(mockDB, {
        projectId: id,
        refName: 'main',
        workspaceId: 'draft-with-ai-text',
        proposer,
        decider,
        policy: INDEPENDENT_REVIEW_REF_POLICY.policy,
      });
    const draft = WORKSPACE_AUTHORING_REVIEW_ACTOR as unknown as typeof app;
    // Alone, nobody else could check it.
    expect(await own(app, owner)).toBe(false);
    expect(await own(draft, owner)).toBe(false);
    await guest(id, 'second');
    expect(await own(app, owner)).toBe(true);
    expect(await own(draft, owner)).toBe(true);
    expect(await own(owner, app)).toBe(true);
    expect(await own(app, second)).toBe(false);
    expect(await own(draft, second)).toBe(false);
  });

  it('leaves a new branch open and gives a machine no new right', async () => {
    const id = await project();
    await guest(id, 'second');
    const main = await rule(id);
    const as = (kind: string, actor: string) =>
      delegatedRefPolicy(mockDB, id, 'main', { kind, id: actor }, main);
    expect(await as('human', OWNER)).toBe(main);
    expect(await as('agent', 'agent:api-key:ak_manual')).toBeNull();
    expect(await as('service', 'service:some-tool')).toBeNull();
    // A branch without commits is enough here: the commit above only exists in the branch table.
    await mockDB.update(branches).set({ headCommitHash: null }).where(eq(branches.projectId, id));
    const branch = await send('POST', '/v1/branches', {
      project_id: id,
      name: 'feature',
      parent_branch: 'main',
    });
    expect(branch.rules.commit.require_pull_request).toBe(false);
  });
});
