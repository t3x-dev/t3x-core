import { createClient } from '@t3x-dev/api-client';
import { createYOpsState } from '@t3x-dev/core';
import type { AnyDB } from '@t3x-dev/storage';
import {
  apiKeys,
  createApiKey,
  createPostgresCollaborationLifecycleUnitOfWork,
  createUser,
  findWorkspaceDraft,
  insertBranch,
  insertProject,
  revokeApiKey,
  upsertWorkspaceDraft,
} from '@t3x-dev/storage';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestRateLimitStore, setupTestDB } from './setup';

let testDb: AnyDB;
vi.mock('../lib/db', () => ({
  getDB: vi.fn(() => Promise.resolve(testDb)),
  closeDB: vi.fn(() => Promise.resolve()),
}));

import { createApp } from '../app';
import { replayEventsSince } from '../lib/event-replay';
import { createPrdStarterContent } from '../lib/project-starter';
import {
  commitRepositoryYOpsState,
  createRepositoryYOpsStateFromSemanticContent,
} from '../lib/repository-state-transition';
import { pinoLogger } from '../middleware/logger';

const keyA = 't3xk_workspace_test_a_0123456789abcdef';
const keyAMcp = 't3xk_workspace_test_a_mcp_0123456789ab';
const keyB = 't3xk_workspace_test_b_0123456789abcdef';

describe('principal-private Workspace boundary', () => {
  const originalAuthDisabled = process.env.AUTH_DISABLED;
  const { app } = createApp({
    skipLocalAuth: true,
    rateLimitStore: createTestRateLimitStore(),
    repositoryReadTiming: true,
  });
  let cleanup: () => Promise<void>;
  let projectId: string;
  let testAId: string;
  let testBId: string;
  let mcpKeyId: string;

  beforeAll(async () => {
    const setup = await setupTestDB();
    testDb = setup.db;
    cleanup = setup.cleanup;
    const testA = await createUser(testDb, {
      email: 'test-a@workspace.example.test',
      name: 'test-a',
    });
    const testB = await createUser(testDb, {
      email: 'test-b@workspace.example.test',
      name: 'test-b',
    });
    testAId = testA.id;
    testBId = testB.id;
    const project = await insertProject(testDb, {
      name: 'Two principal Workspace test',
      ownerId: testA.id,
    });
    projectId = project.projectId;
    if (!project.namespaceId) throw new Error('Test project has no canonical namespace');
    await insertBranch(testDb, { projectId, name: 'main' });
    await createPostgresCollaborationLifecycleUnitOfWork(testDb).transaction((tx) =>
      tx.upsertProjectGrant({
        namespaceId: project.namespaceId!,
        projectId,
        principal: { kind: 'human', principal_id: testB.id },
        role: 'editor',
        expiresAt: null,
      })
    );
    await createApiKey(testDb, {
      name: 'test-a Web',
      userId: testA.id,
      keyValue: keyA,
      transitionScopes: ['transition:inspect', 'transition:propose'],
    });
    mcpKeyId = (
      await createApiKey(testDb, {
        name: 'test-a MCP',
        userId: testA.id,
        keyValue: keyAMcp,
        principalKind: 'service',
        projectId,
        transitionScopes: ['transition:inspect', 'transition:propose'],
      })
    ).id;
    await createApiKey(testDb, {
      name: 'test-b Web',
      userId: testB.id,
      keyValue: keyB,
      transitionScopes: ['transition:inspect', 'transition:propose'],
    });
  });

  afterAll(async () => {
    if (originalAuthDisabled === undefined) delete process.env.AUTH_DISABLED;
    else process.env.AUTH_DISABLED = originalAuthDisabled;
    await cleanup();
  });

  beforeEach(() => {
    process.env.AUTH_DISABLED = 'false';
  });

  const request = (path: string, key: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    headers.set('Authorization', `Bearer ${key}`);
    return app.request(path, { ...init, headers });
  };

  const mcpApiClient = () =>
    createClient({
      baseUrl: 'http://t3x.test/api',
      headers: { Authorization: `Bearer ${keyAMcp}` },
      fetch: (input, init) => app.fetch(new Request(input, init)),
    });

  const saveWorkspace = (
    workspaceId: string,
    key: string,
    title: string,
    targetBranch = 'main',
    operations: unknown[] = []
  ) =>
    request(`/api/v1/projects/${projectId}/workspaces/${workspaceId}`, key, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        workspace: {
          id: workspaceId,
          projectId,
          title,
          status: 'draft',
          targetBranch,
          sourceBundle: [],
          schemaBindings: [],
          yopsDraft: { id: `draft:${workspaceId}`, operations },
          outputTargets: [],
        },
      }),
    });

  it('lets test-a and test-b own distinct private Workspaces on the same ref', async () => {
    expect((await saveWorkspace('workspace-a', keyA, 'A private draft')).status).toBe(200);
    expect((await saveWorkspace('workspace-b', keyB, 'B private draft')).status).toBe(200);

    const storedA = await findWorkspaceDraft(testDb, projectId, 'workspace-a');
    const storedB = await findWorkspaceDraft(testDb, projectId, 'workspace-b');
    expect(storedA).toMatchObject({
      owner_principal_kind: 'human',
      owner_principal_id: testAId,
      target_branch: 'main',
    });
    expect(storedB).toMatchObject({
      owner_principal_kind: 'human',
      owner_principal_id: testBId,
      target_branch: 'main',
    });

    const listA = await (await request(`/api/v1/projects/${projectId}/workspaces`, keyA)).json();
    const listB = await (await request(`/api/v1/projects/${projectId}/workspaces`, keyB)).json();
    expect(listA.data.workspaces.map((item: { id: string }) => item.id)).toEqual(['workspace-a']);
    expect(listB.data.workspaces.map((item: { id: string }) => item.id)).toEqual(['workspace-b']);
  });

  it('lets test-a Web and MCP credentials read one Draft but hides it from test-b', async () => {
    const denial = vi.spyOn(pinoLogger, 'warn').mockImplementation(() => undefined);
    await expect(mcpApiClient().workspaces.get(projectId, 'workspace-a')).resolves.toMatchObject({
      workspace: { id: 'workspace-a', title: 'A private draft' },
    });
    const initialized = await request(
      `/api/v1/projects/${projectId}/workspaces/workspace-a/authoring`,
      keyA,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          request_id: 'test-a-web-initialize',
          expected_workspace_revision: 1,
          expected_ref_head: null,
        }),
      }
    );
    expect(initialized.status, await initialized.clone().text()).toBe(200);
    const initializedView = (await initialized.json()).data;
    await expect(
      mcpApiClient().workspaces.authoring.publish(projectId, 'workspace-a', {
        request_id: 'test-a-mcp-edit',
        expected_workspace_revision: initializedView.workspaceRevision,
        expected_revision: initializedView.compositionRevision,
        expected_ref_head: null,
        operations: [{ set: { path: 'product/title', value: 'Shared A Draft' } }],
      })
    ).resolves.toMatchObject({ kind: 'published', compositionRevision: 1 });
    const webView = await (
      await request(`/api/v1/projects/${projectId}/workspaces/workspace-a/authoring`, keyA)
    ).json();
    expect(webView.data.current).toMatchObject({ product: { title: 'Shared A Draft' } });
    expect(webView.data.selected.action.actor).toEqual({
      kind: 'service',
      id: `service:api-key:${mcpKeyId}`,
      delegator: { kind: 'human', id: `user:${testAId}` },
    });
    const pending = `/api/v1/projects/${projectId}/schema-studio/pending/workspace-a`;
    const pendingView = await request(pending, keyA);
    expect(pendingView.status).toBe(200);
    await expect(pendingView.json()).resolves.toMatchObject({ data: { status: 'none' } });
    const timing = pendingView.headers.get('server-timing');
    for (const phase of ['project_access', 'owned_workspace', 'pending_schema', 'railway_api']) {
      expect(timing).toContain(`${phase};dur=`);
    }
    for (const target of [
      `/api/v1/projects/${projectId}/workspaces/workspace-a`,
      `/api/v1/projects/${projectId}/workspaces/workspace-a/authoring`,
      pending,
    ]) {
      const response = await request(target, keyB);
      expect(response.status).toBe(404);
      expect(response.headers.get('server-timing')).toBeNull();
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Workspace not found' },
      });
    }
    expect(denial).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'authorization.denied',
        entrypoint: 'http',
        action: 'project:read',
        resource: { kind: 'workspace', id: 'workspace-a', project_id: projectId },
        reason: 'workspace_owner_mismatch',
      }),
      'authorization denied'
    );
    denial.mockRestore();
  });

  it('blocks test-b write, reconcile, Review and Commit before Draft metadata is read', async () => {
    const attempts: Array<[string, string, unknown]> = [
      [
        'PATCH',
        `/api/v1/projects/${projectId}/workspaces/workspace-a`,
        { workspace: { id: 'workspace-a', title: 'stolen', targetBranch: 'main' } },
      ],
      [
        'POST',
        `/api/v1/projects/${projectId}/workspaces/workspace-a/authoring/reconciliation`,
        { request_id: 'steal-sync', expected_workspace_revision: 1, expected_ref_head: null },
      ],
      [
        'POST',
        `/api/v1/projects/${projectId}/workspaces/workspace-a/authoring/reconciliation/preparations`,
        { expected_workspace_revision: 1, expected_ref_head: null },
      ],
      [
        'POST',
        `/api/v1/projects/${projectId}/workspaces/workspace-a/authoring/reconciliation/decisions`,
        {
          request_id: 'steal-decision',
          expected_workspace_revision: 1,
          expected_ref_head: null,
          preparation_digest: `sha256:${'0'.repeat(64)}`,
          action: 'discard',
        },
      ],
      [
        'POST',
        `/api/v1/projects/${projectId}/workspaces/workspace-a/transition/review`,
        { content: { trees: [], relations: [] } },
      ],
      [
        'POST',
        `/api/v1/projects/${projectId}/workspaces/workspace-a/commit`,
        { content: { trees: [], relations: [] }, message: 'steal' },
      ],
    ];
    for (const [method, path, body] of attempts) {
      const response = await request(path, keyB, {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      expect(response.status).toBe(404);
    }
    expect(
      (await findWorkspaceDraft(testDb, projectId, 'workspace-a'))?.workspace_state?.title
    ).toBe('A private draft');
  });

  it('notifies both principals when test-b advances main and lets test-a explicitly adopt through Web and MCP', async () => {
    const advanced = await commitRepositoryYOpsState({
      db: testDb,
      projectId,
      refName: 'main',
      expectedHead: null,
      target: createYOpsState({ branchStatus: 'advanced-by-test-b' }),
      actor: { kind: 'human', id: `user:${testBId}` },
    });
    const events = await replayEventsSince(testDb, { sinceId: 0n, projectId });
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'branch.advanced',
          payload: expect.objectContaining({
            ref_name: 'main',
            previous_head: null,
            head: advanced.commitDigest,
          }),
        }),
      ])
    );

    const webView = await (
      await request(`/api/v1/projects/${projectId}/workspaces/workspace-a/authoring`, keyA)
    ).json();
    expect(webView.data).toMatchObject({
      current: { product: { title: 'Shared A Draft' } },
      synchronization: { required: true, currentRefHead: advanced.commitDigest },
    });
    const preparePath = `/api/v1/projects/${projectId}/workspaces/workspace-a/authoring/reconciliation/preparations`;
    const preparedResponse = await request(preparePath, keyA, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        expected_workspace_revision: webView.data.workspaceRevision,
        expected_ref_head: advanced.commitDigest,
      }),
    });
    expect(preparedResponse.status, await preparedResponse.clone().text()).toBe(200);
    const preparation = (await preparedResponse.json()).data;
    expect(preparation).toMatchObject({
      baseHead: null,
      currentRefHead: advanced.commitDigest,
      ours: { product: { title: 'Shared A Draft' } },
      theirs: { branchStatus: 'advanced-by-test-b' },
      merged: {
        product: { title: 'Shared A Draft' },
        branchStatus: 'advanced-by-test-b',
      },
      conflicts: [],
    });
    expect((await request(preparePath, keyB, { method: 'POST' })).status).toBe(404);

    await expect(
      mcpApiClient().workspaces.authoring.decideReconciliation(projectId, 'workspace-a', {
        request_id: 'test-a-mcp-adopt-branch',
        expected_workspace_revision: preparation.workspaceRevision,
        expected_ref_head: advanced.commitDigest,
        preparation_digest: preparation.preparationDigest,
        action: 'adopt',
      })
    ).resolves.toMatchObject({ kind: 'reconciled' });
    const synchronized = await (
      await request(`/api/v1/projects/${projectId}/workspaces/workspace-a/authoring`, keyA)
    ).json();
    expect(synchronized.data).toMatchObject({
      current: {
        product: { title: 'Shared A Draft' },
        branchStatus: 'advanced-by-test-b',
      },
      basis: { refHead: advanced.commitDigest },
      synchronization: { required: false, currentRefHead: advanced.commitDigest },
    });
    const stored = await findWorkspaceDraft(testDb, projectId, 'workspace-a');
    expect((stored?.workspace_state?.authoringReconciliations as unknown[]).at(-1)).toMatchObject({
      outcome: 'adopt',
      preparationDigest: preparation.preparationDigest,
      actor: {
        kind: 'service',
        id: `service:api-key:${mcpKeyId}`,
        delegator: { kind: 'human', id: `user:${testAId}` },
      },
    });
  });

  it('opens once per ref and owner across concurrent Web and MCP credentials', async () => {
    const ref = 'open-workspace-fixture';
    await insertBranch(testDb, { projectId, name: ref });
    const open = (token: string, requestId: string, head: string | null = null) =>
      request(`/api/v1/projects/${projectId}/workspaces`, token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref, expected_head: head, request_id: requestId }),
      });
    const responses = await Promise.all([open(keyA, 'web-open'), open(keyAMcp, 'mcp-open')]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    const results = await Promise.all(
      responses.map(async (response) => (await response.json()).data)
    );
    const [first, second] = results;
    expect(first.workspace_id).toBe(second.workspace_id);
    expect(results.map((result) => result.created).sort()).toEqual([false, true]);
    expect(first.basis_ref_head).toBeNull();
    const stored = await findWorkspaceDraft(testDb, projectId, first.workspace_id);
    expect(stored).toMatchObject({
      owner_principal_id: testAId,
      revision: first.workspace_revision,
    });

    expect((await open(keyA, 'stale-open', `sha256:${'a'.repeat(64)}`)).status).toBe(409);
    expect(await findWorkspaceDraft(testDb, projectId, first.workspace_id)).toEqual(stored);
    expect(
      (await request(`/api/v1/projects/${projectId}/workspaces/${first.workspace_id}`, keyB)).status
    ).toBe(404);

    const other = await open(keyB, 'other-owner-open');
    expect(other.status).toBe(200);
    expect((await other.json()).data.workspace_id).not.toBe(first.workspace_id);
  });

  it('initializes a Web-created Workspace once for concurrent MCP opens', async () => {
    const ref = 'web-first';
    await insertBranch(testDb, { projectId, name: ref });
    const initial = createRepositoryYOpsStateFromSemanticContent(createPrdStarterContent('Web'));
    const { commitDigest } = await commitRepositoryYOpsState({
      db: testDb,
      projectId,
      refName: ref,
      expectedHead: null,
      target: initial,
      actor: { kind: 'human', id: `user:${testAId}` },
    });
    const id = `workspace_branch:${ref}:human:${testAId}`;
    expect((await saveWorkspace(id, keyA, 'Web draft', ref)).status).toBe(200);
    const other = 'web-first-other';
    expect((await saveWorkspace(other, keyB, 'Private draft', ref)).status).toBe(200);
    const untouched = await findWorkspaceDraft(testDb, projectId, other);
    const api = mcpApiClient().workspaces;
    const open = (request_id: string) =>
      api.open(projectId, { ref, expected_head: commitDigest, request_id });
    const [first, second] = await Promise.all([open('first-open'), open('second-open')]);
    expect(first).toEqual(second);
    expect(first).toMatchObject({
      workspace_id: id,
      created: false,
      basis_ref_head: commitDigest,
      head_commit_hash: commitDigest,
      workspace_revision: 2,
    });
    await expect(api.authoring.read(projectId, id)).resolves.toMatchObject({
      workspaceRevision: first.workspace_revision,
      compositionRevision: 0,
      basis: { refHead: commitDigest },
      current: initial.value,
      actions: [],
    });
    expect(await findWorkspaceDraft(testDb, projectId, other)).toEqual(untouched);
  });

  it('keeps unimported Web edits intact when MCP opens their Workspace', async () => {
    const ref = 'legacy-edits';
    await insertBranch(testDb, { projectId, name: ref });
    const operations = [{ set: { path: 'title', value: 'Pending edit' } }];
    expect((await saveWorkspace(ref, keyA, 'Draft', ref, operations)).status).toBe(200);
    const before = await findWorkspaceDraft(testDb, projectId, ref);
    await expect(
      mcpApiClient().workspaces.open(projectId, {
        ref,
        expected_head: null,
        request_id: 'open-with-edits',
      })
    ).rejects.toMatchObject({ status: 409 });
    expect(await findWorkspaceDraft(testDb, projectId, ref)).toEqual(before);
  });

  it('refuses to reset pending Schema edits while starting Draft activity', async () => {
    const ref = 'pending-schema';
    await insertBranch(testDb, { projectId, name: ref });
    const before = await upsertWorkspaceDraft(testDb, {
      project_id: projectId,
      workspace_id: ref,
      target_branch: ref,
      title: 'Schema work in progress',
      owner: { kind: 'human', id: testAId },
      workspace_state: { targetBranch: ref, schemaPending: { id: 'pending' } },
    });
    await expect(
      mcpApiClient().workspaces.open(projectId, {
        ref,
        expected_head: null,
        request_id: 'open-pending-schema',
      })
    ).rejects.toMatchObject({ status: 409 });
    expect(await findWorkspaceDraft(testDb, projectId, ref)).toEqual(before);
  });

  it('reports only the current credential context for each principal of the same user', async () => {
    const human = await request('/api/v1/auth/me/credential', keyA);
    expect(human.status).toBe(200);
    expect(human.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await human.json()).toEqual({
      success: true,
      data: {
        actor_kind: 'human',
        credential_kind: 'api_key',
        project_id: null,
        namespace_id: null,
        transition_scopes: ['transition:inspect', 'transition:propose'],
      },
    });
    await expect(mcpApiClient().getCredentialContext()).resolves.toEqual({
      actor_kind: 'service',
      credential_kind: 'service',
      project_id: projectId,
      namespace_id: null,
      transition_scopes: ['transition:inspect', 'transition:propose'],
    });
  });

  it('observes MCP credential revocation at the next request boundary', async () => {
    await expect(mcpApiClient().workspaces.get(projectId, 'workspace-a')).resolves.toBeTruthy();
    await revokeApiKey(testDb, mcpKeyId);
    await expect(mcpApiClient().workspaces.get(projectId, 'workspace-a')).rejects.toThrow(
      /401|Invalid API key/
    );
    const expiredKeyValue = 't3xk_workspace_test_expired_0123456789abcdef';
    const expiredKey = await createApiKey(testDb, {
      name: 'Expired fixture',
      userId: testAId,
      keyValue: expiredKeyValue,
    });
    await testDb
      .update(apiKeys)
      .set({ createdAt: new Date('2000-01-01'), expiresAt: new Date('2000-01-02') })
      .where(eq(apiKeys.id, expiredKey.id));
    const credentialPath = '/api/v1/auth/me/credential';
    const invalid = await request(credentialPath, 't3xk_unknown');
    const error = await invalid.json();
    expect(invalid.status).toBe(401);
    expect(error).toMatchObject({ success: false, error: { code: 'UNAUTHORIZED' } });

    for (const key of [keyAMcp, expiredKeyValue]) {
      const denied = await request(credentialPath, key);
      expect(denied.status).toBe(invalid.status);
      expect(await denied.json()).toEqual(error);
    }
  });

  it('lets an app open the one Draft of a branch on a T3X without sign-in', async () => {
    await insertBranch(testDb, { projectId, name: 'local-app' });
    const open = () =>
      app.request(`/api/v1/projects/${projectId}/workspaces`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ref: 'local-app', expected_head: null, request_id: 'open-1' }),
      });
    expect((await open()).status).toBe(401);

    process.env.AUTH_DISABLED = 'true';
    const credential = await app.request('/api/v1/auth/me/credential');
    expect(credential.status).toBe(200);
    expect((await credential.json()).data).toMatchObject({ commits_on_branches: true });
    const opened = await open();
    expect([200, 201]).toContain(opened.status);
    // The pages use the same Draft.
    expect((await opened.json()).data.workspace_id).toBe('workspace_branch:local-app');
    expect((await (await open()).json()).data.workspace_id).toBe('workspace_branch:local-app');
  });

  it('explains that a branch already has an open Workspace', async () => {
    await insertBranch(testDb, { projectId, name: 'one-open' });
    const save = (id: string) =>
      request(`/api/v1/projects/${projectId}/workspaces/${id}`, keyA, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          workspace: { id, title: id, targetBranch: 'one-open', status: 'draft' },
        }),
      });
    expect((await save('one-open-first')).status).toBe(200);
    const second = await save('one-open-second');
    expect(second.status).toBe(409);
    expect((await second.json()).error).toEqual({
      code: 'CONFLICT',
      message: 'Another open workspace already owns this branch.',
    });
  });
});
