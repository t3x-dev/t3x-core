import type { ApiKey } from '@t3x-dev/core';
import { insertBranch, insertProject, upsertWorkspaceDraft } from '@t3x-dev/storage';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { workspaceAuthoringRoutes } from '../routes/workspace-authoring.openapi';
import { grantTestScopedCredentialProjectAccess, setupTestDB } from './setup';

const runtime = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('../lib/db', () => ({ getDB: async () => runtime.db }));

describe('Workspace authoring HTTP boundary', () => {
  let setup: Awaited<ReturnType<typeof setupTestDB>>;
  let projectId: string;
  const app = new Hono().route('/', workspaceAuthoringRoutes);
  let url: string;
  beforeAll(async () => {
    setup = await setupTestDB();
    runtime.db = setup.db;
    projectId = (await insertProject(setup.db, { name: 'Authoring HTTP' })).projectId;
    await insertBranch(setup.db, { projectId, name: 'main' });
    await upsertWorkspaceDraft(setup.db, {
      project_id: projectId,
      workspace_id: 'ws',
      title: 'Draft',
      target_branch: 'main',
      workspace_state: { targetBranch: 'main' },
    });
    url = `/v1/projects/${projectId}/workspaces/ws/authoring`;
  });
  afterAll(async () => {
    await setup?.cleanup();
  });
  function credential(scopes: ApiKey['transition_scopes'], boundProject = projectId): ApiKey {
    return {
      id: `authoring_${scopes.join('_')}_${boundProject}`,
      key_prefix: 'test',
      key_hash: 'test',
      name: 'authoring test',
      project_id: boundProject,
      user_id: null,
      principal_kind: 'agent',
      transition_scopes: scopes,
      created_at: '2026-09-01T00:00:00.000Z',
      last_used_at: null,
      revoked_at: null,
    };
  }
  async function authenticated(apiKey: ApiKey) {
    await grantTestScopedCredentialProjectAccess(setup.db, apiKey);
    const instance = new Hono();
    instance.use('*', async (c, next) => {
      c.set('apiKey', apiKey);
      await next();
    });
    return instance.route('/', workspaceAuthoringRoutes);
  }
  it('requires exact project authority and separate inspect/propose scopes', async () => {
    const reader = await authenticated(credential(['transition:inspect']));
    const reconciliation = await reader.request(`${url}/reconciliation`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        request_id: 'sync',
        expected_workspace_revision: 1,
        expected_ref_head: null,
      }),
    });
    expect(reconciliation.status).toBe(403);
    // Scope checks precede any authoring-state read.
    expect(
      (
        await reader.request(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            request_id: 'unauthorized',
            expected_workspace_revision: 1,
            expected_ref_head: null,
          }),
        })
      ).status
    ).toBe(403);
    const other = (await insertProject(setup.db, { name: 'Another tenant' })).projectId;
    const outsider = await authenticated(
      credential(['transition:inspect', 'transition:propose'], other)
    );
    expect((await outsider.request(url)).status).toBe(403);
    expect(
      (
        await outsider.request(`${url}/reconciliation`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            request_id: 'sync',
            expected_workspace_revision: 1,
            expected_ref_head: null,
          }),
        })
      ).status
    ).toBe(403);
    const writer = await authenticated(credential(['transition:propose']));
    expect((await writer.request(url)).status).toBe(403);
  });
  const post = (target: string, body: unknown) =>
    app.request(target, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  it('initializes idempotently, publishes an action, then recovers it through a separate read', async () => {
    const init = { request_id: 'init', expected_workspace_revision: 1, expected_ref_head: null };
    expect((await post(url, init)).status).toBe(200);
    expect((await post(url, init)).status).toBe(200);
    const request = {
      request_id: 'edit',
      expected_workspace_revision: 2,
      expected_revision: 0,
      expected_ref_head: null,
      operations: [{ set: { path: 'name', value: 'T3X' } }],
    };
    const saved = await post(`${url}/actions`, request);
    expect(saved.status).toBe(200);
    expect((await saved.json()).data.action.actor).toEqual({
      kind: 'human',
      id: 'human:local-user',
    });
    expect((await (await post(`${url}/actions`, request)).json()).data.kind).toBe('reused');
    const view = await (await app.request(url)).json();
    expect(view.data.selected.cards[0].after).toBe('T3X');
    expect(view.data.compositionRevision).toBe(1);
    expect((await post(`${url}/actions`, { ...request, request_id: 'stale' })).status).toBe(409);
    const unchanged = await post(`${url}/reconciliation`, {
      request_id: 'already-current',
      expected_workspace_revision: view.data.workspaceRevision,
      expected_ref_head: null,
    });
    expect(unchanged.status).toBe(200);
    expect((await unchanged.json()).data.kind).toBe('no_change');
    expect(
      (await post(`${url}/actions`, { ...request, actor: { id: 'forged', kind: 'human' } })).status
    ).toBe(400);
  });
  it('does not let an agent or client-supplied actor manufacture human deletion authority', async () => {
    const body = { expected_workspace_revision: 3, expected_revision: 1, expected_ref_head: null };
    const target = `${url}/actions/edit/deletion-confirmation`;
    const agent = await authenticated(credential(['transition:propose']));
    expect(
      (
        await agent.request(target, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
      ).status
    ).toBe(403);
    expect((await post(target, { ...body, actor: { kind: 'human', id: 'forged' } })).status).toBe(
      400
    );
    expect((await post(target, body)).status).toBe(409);
  });
  it('keeps the source an agent reports beside its edit until a person confirms it', async () => {
    const before = (await (await app.request(url)).json()).data;
    const agent = await authenticated(credential(['transition:inspect', 'transition:propose']));
    const send = (target: string, body?: unknown) =>
      agent.request(target, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    const source = { quote: 'Please add the city', url: 'https://chatgpt.com/share/abc' };
    const request = {
      request_id: 'sourced',
      expected_workspace_revision: before.workspaceRevision,
      expected_revision: before.compositionRevision,
      expected_ref_head: null,
      operations: [{ set: { path: 'city', value: 'Perth' } }],
      source,
    };
    for (const url_ of ['javascript:alert(1)', 'https://me@example.com/'])
      expect(
        (await send(`${url}/actions`, { ...request, source: { quote: 'x', url: url_ } })).status
      ).toBe(400);
    const saved = (await (await send(`${url}/actions`, request)).json()).data;
    expect(saved.kind).toBe('published');
    // The saved edit itself keeps its format; the source sits beside it.
    expect(saved.action).not.toHaveProperty('source');
    expect((await (await send(`${url}/actions`, request)).json()).data.kind).toBe('reused');
    expect(
      (await send(`${url}/actions`, { ...request, source: { quote: 'Something else' } })).status
    ).toBe(409);

    const reported = async () =>
      (await (await app.request(url)).json()).data.actions.find(
        (action: { actionId: string }) => action.actionId === 'sourced'
      ).reportedSource;
    expect(await reported()).toMatchObject(source);
    expect(await reported()).not.toHaveProperty('confirmation');

    const confirmation = `${url}/actions/sourced/source-confirmation`;
    expect((await send(confirmation)).status).toBe(403);
    expect((await app.request(confirmation, { method: 'POST' })).status).toBe(200);
    expect((await reported()).confirmation.actorId).toBe('human:local-user');
    expect(
      (await app.request(`${url}/actions/edit/source-confirmation`, { method: 'POST' })).status
    ).toBe(404);
  });
  it('exposes an exact reconciliation preview and requires its digest for a decision', async () => {
    const view = await (await app.request(url)).json();
    const prepared = await post(`${url}/reconciliation/preparations`, {
      expected_workspace_revision: view.data.workspaceRevision,
      expected_ref_head: null,
    });
    expect(prepared.status).toBe(200);
    const preview = (await prepared.json()).data;
    expect(preview).toMatchObject({
      workspaceRevision: view.data.workspaceRevision,
      baseHead: null,
      currentRefHead: null,
      conflicts: [],
    });
    expect(preview.preparationDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
    const decided = await post(`${url}/reconciliation/decisions`, {
      request_id: 'explicit-sync-decision',
      expected_workspace_revision: view.data.workspaceRevision,
      expected_ref_head: null,
      preparation_digest: preview.preparationDigest,
      action: 'cancel',
    });
    expect(decided.status).toBe(200);
    expect((await decided.json()).data.kind).toBe('no_change');
    expect(
      (
        await post(`${url}/reconciliation/decisions`, {
          request_id: 'missing-preparation',
          expected_workspace_revision: view.data.workspaceRevision,
          expected_ref_head: null,
          action: 'adopt',
        })
      ).status
    ).toBe(400);
    expect(
      (
        await post(`${url}/reconciliation/decisions`, {
          request_id: 'missing-conflict-choices',
          expected_workspace_revision: view.data.workspaceRevision,
          expected_ref_head: null,
          preparation_digest: preview.preparationDigest,
          action: 'resolve',
        })
      ).status
    ).toBe(400);
    expect(
      (
        await post(`${url}/reconciliation/decisions`, {
          request_id: 'choices-on-cancel',
          expected_workspace_revision: view.data.workspaceRevision,
          expected_ref_head: null,
          preparation_digest: preview.preparationDigest,
          action: 'cancel',
          resolutions: [{ conflict_id: `sha256:${'0'.repeat(64)}`, choice: 'theirs' }],
        })
      ).status
    ).toBe(400);
  });
});
