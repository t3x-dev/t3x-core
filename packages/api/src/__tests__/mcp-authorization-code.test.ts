import { randomBytes } from 'node:crypto';
import {
  bindTransitionPolicy,
  createUser,
  ensureMainBranch,
  findApiKeyByValue,
  insertProject,
  setAppsMayMerge,
} from '@t3x-dev/storage';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { authorizationRequest, digest, issuerConfig } from '../lib/mcp-authorization';
import { openMcpAccessToken } from '../lib/mcp-oauth';
import { INDEPENDENT_REVIEW_REF_POLICY } from '../lib/transition-control-plane/applicable-policy';
import { mcpDelegationRoutes } from '../routes/mcp-delegations.openapi';
import { setupTestDB } from './setup';

let database: Awaited<ReturnType<typeof setupTestDB>>;
vi.mock('../lib/db', () => ({ getDB: async () => database.db }));
const resource = 'https://mcp.example.test/mcp';
const issuer = 'https://web.example.test';
const callback = 'http://127.0.0.1:27182/return';
const secret = randomBytes(32).toString('base64url');

describe('repository OAuth consent and code exchange', () => {
  let userId: string;
  let projectId: string;
  let otherUserId: string;
  beforeAll(async () => {
    database = await setupTestDB();
    userId = (await createUser(database.db, { name: 'Owner', email: 'oauth@example.test' })).id;
    projectId = (await insertProject(database.db, { name: 'Planning', ownerId: userId })).projectId;
    await ensureMainBranch(database.db, projectId);
    otherUserId = (
      await createUser(database.db, { name: 'Second manager', email: 'manager@oauth.test' })
    ).id;
    await database.sql`INSERT INTO namespace_memberships(membership_id, namespace_id, principal_kind,principal_id,role,status)
      SELECT 'oauth-test-admin', namespace_id, 'human', ${otherUserId}, 'admin', 'active' FROM projects WHERE project_id=${projectId}`;
  });
  afterAll(async () => database?.cleanup());
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  function fixture(session = true, capabilities = ['read-only']) {
    const verifier = randomBytes(48).toString('base64url');
    vi.stubEnv(
      'T3X_MCP_OAUTH_CLIENTS',
      JSON.stringify([
        {
          client_id: 'host',
          client_name: 'Chat',
          redirect_uris: [callback],
          connection_start_uri: 'https://example.test/start',
        },
      ])
    );
    vi.stubEnv('T3X_MCP_RESOURCE_URL', resource);
    vi.stubEnv('T3X_MCP_OAUTH_ISSUER', issuer);
    vi.stubEnv('T3X_MCP_OAUTH_SECRET', secret);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          resource,
          authorization_servers: [issuer],
          t3x_capabilities: capabilities,
        })
      )
    );
    const app = new Hono<{ Variables: { requestPrincipal: unknown } }>();
    let actor = userId;
    if (session)
      app.use('*', async (c, next) => {
        c.set('requestPrincipal', {
          userId: actor,
          subject: { kind: 'human', principal_id: actor },
          credential: { kind: 'session' },
        });
        await next();
      });
    app.route('/', mcpDelegationRoutes);
    const params = new URLSearchParams({
      projectId,
      branchOnly: 'true',
      client_id: 'host',
      response_type: 'code',
      scope: 'repository:read',
      redirect_uri: callback,
      state: 'pending-task',
      resource,
      code_challenge_method: 'S256',
      code_challenge: digest(verifier),
    });
    const send = (decision: Record<string, unknown>) =>
      app.request('/v1/mcp-delegations/consent?' + params, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(decision),
      });
    const preview = () => app.request('/v1/mcp-delegations/consent?' + params);
    const approve = (version: string) =>
      send({
        previewVersion: version,
        decision: 'approve',
        projectId,
        mode: 'read',
        schemaWrite: false,
        days: 7,
        branch: 'main',
        branchOnly: true,
      });
    const exchange = (code: string, proof: string, redirect = callback, client = 'host') =>
      app.request('/mcp-oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: client,
          grant_type: 'authorization_code',
          redirect_uri: redirect,
          resource,
          code,
          code_verifier: proof,
        }),
      });
    return {
      app,
      params,
      send,
      approve,
      exchange,
      verifier,
      preview,
      as: (id: string) => {
        actor = id;
      },
    };
  }

  it('validates the registered callback, S256 and resource before offering consent', () => {
    const { params } = fixture();
    for (const [field, value] of [
      ['redirect_uri', 'https://another.example.test/callback'],
      ['code_challenge_method', 'plain'],
      ['resource', 'https://elsewhere.example.test/mcp'],
    ]) {
      const changed = new URLSearchParams(params);
      changed.set(field, value);
      expect(() => authorizationRequest(changed, issuerConfig())).toThrow();
    }
    params.append('scope', 'repository:commit');
    expect(() => authorizationRequest(params, issuerConfig())).toThrow();
  });
  it('discovers pinned Codex, limits its scopes and binds exchange to the chosen port', async () => {
    const { app, params, preview, approve, exchange, verifier, as } = fixture();
    as(otherUserId);
    const metadata = async () => (await app.request('/mcp-oauth/metadata')).json();
    expect(await metadata()).not.toHaveProperty('client_id_metadata_document_supported');
    const client = 'https://chatgpt.com/oauth/codex/client.json';
    const redirect = 'http://127.0.0.1:54982/callback';
    vi.stubEnv(
      'T3X_MCP_OAUTH_CLIENTS',
      JSON.stringify([
        {
          cimd: true,
          client_id: client,
          client_name: 'Codex',
          application_type: 'native',
          token_endpoint_auth_method: 'none',
          redirect_uris: ['http://127.0.0.1/callback'],
        },
      ])
    );
    expect(await metadata()).toMatchObject({
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    });
    expect(await (await app.request('/v1/mcp-delegations/preselections')).json()).toMatchObject({
      resourceUrl: resource,
      clients: [{ id: client, name: 'Codex', nativeLoopback: true }],
    });
    params.set('client_id', client);
    params.set('redirect_uri', redirect);
    params.set('scope', 'repository:read repository:prepare repository:commit');
    const terms = await (await preview()).json();
    expect(terms).toMatchObject({ clientName: 'Codex', mode: 'read', scope: 'read' });
    const result = new URL((await (await approve(terms.previewVersion)).json()).redirectTo);
    expect(result.origin + result.pathname).toBe(redirect);
    expect(result.searchParams.get('iss')).toBe(issuer);
    const code = result.searchParams.get('code')!;
    expect((await exchange(code, verifier, 'http://127.0.0.1:54983/callback', client)).status).toBe(
      400
    );
    expect(await (await exchange(code, verifier, redirect, client)).json()).toMatchObject({
      scope: 'repository:read',
    });
    expect((await exchange(code, verifier, redirect, client)).status).toBe(400);
  });
  it('requires a human session and explicit approval within the requested scope', async () => {
    expect((await fixture(false).preview()).status).toBe(401);
    const { send, preview, approve } = fixture();
    expect((await send({ decision: 'cancel' })).status).toBe(409);
    const { previewVersion } = await (await preview()).json();
    const denied = await send({
      previewVersion,
      decision: 'approve',
      projectId,
      mode: 'commit',
      schemaWrite: true,
      days: 7,
      branch: 'main',
      branchOnly: false,
    });
    expect(denied.status).toBe(409);
    const cancelled = await send({ decision: 'cancel', previewVersion });
    const returned = new URL((await cancelled.json()).redirectTo);
    expect(returned.searchParams.get('error')).toBe('access_denied');
    expect(returned.searchParams.get('code')).toBeNull();
    expect(await (await preview()).json()).toMatchObject({
      status: 'cancelled',
      previewVersion: null,
    });
    expect((await approve(previewVersion)).status).toBe(409);
  });
  it('offers only clients with a usable registered callback in Web', async () => {
    const { app } = fixture();
    vi.stubEnv(
      'T3X_MCP_OAUTH_CLIENTS',
      JSON.stringify([
        { client_id: 'host', client_name: 'Chat', redirect_uris: [callback] },
        {
          client_id: 'misconfigured',
          client_name: 'Unavailable',
          redirect_uris: ['http://remote.example.test/return'],
        },
      ])
    );
    const choices = await (await app.request('/v1/mcp-delegations/preselections')).json();
    expect(choices.clients).toEqual([{ id: 'host', name: 'Chat' }]);
  });
  it('binds the code to its proof and returns one usable resource credential across concurrent exchanges', async () => {
    const { approve, exchange, verifier, preview } = fixture();
    const { previewVersion } = await (await preview()).json();
    const [first, repeated] = await Promise.all([approve(previewVersion), approve(previewVersion)]);
    expect([first.status, repeated.status]).toEqual([200, 200]);
    const returned = new URL((await first.json()).redirectTo);
    expect((await repeated.json()).redirectTo).toBe(returned.href);
    expect(returned.searchParams.get('state')).toBe('pending-task');
    expect(returned.searchParams.get('iss')).toBe(issuer);
    const code = returned.searchParams.get('code')!;
    expect((await exchange(code, randomBytes(48).toString('base64url'))).status).toBe(400);
    const attempts = await Promise.all([exchange(code, verifier), exchange(code, verifier)]);
    expect(attempts.map((r) => r.status).sort()).toEqual([200, 400]);
    const token = await attempts.find((r) => r.ok)!.json();
    expect(token.scope).toBe('repository:read');
    expect(await (await preview()).json()).toMatchObject({ status: 'token_issued' });
    expect(await findApiKeyByValue(database.db, token.access_token)).toBeNull();
    const key = openMcpAccessToken(token.access_token, resource, secret);
    expect((await findApiKeyByValue(database.db, key!))?.project_id).toBe(projectId);
  });
  it('renews access with tokens that work once, until the chosen time is over', async () => {
    const { app, approve, exchange, verifier, preview } = fixture();
    const { previewVersion } = await (await preview()).json();
    const approved = new URL((await (await approve(previewVersion)).json()).redirectTo);
    const first = await (await exchange(approved.searchParams.get('code')!, verifier)).json();
    expect(first.expires_in).toBeGreaterThan(6.9 * 86_400);
    const renew = async (token: string, other: Record<string, string> = {}) => {
      const response = await app.request('/mcp-oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          client_id: 'host',
          refresh_token: token,
          ...other,
        }),
      });
      return { status: response.status, ...(await response.json()) };
    };
    // Another app, another server, or an access token in its place gets nothing.
    for (const [token, other] of [
      [first.refresh_token, { client_id: 'elsewhere' }],
      [first.refresh_token, { resource: 'https://elsewhere.example.test/mcp' }],
      [first.access_token, {}],
      ['t3x_mcp_renewal1.AAAA', {}],
    ] as const)
      expect(await renew(token, other)).toEqual({ status: 400, error: 'invalid_grant' });

    const second = await renew(first.refresh_token, { resource });
    expect(second).toMatchObject({ status: 200, scope: 'repository:read' });
    expect(second.expires_in).toBeLessThanOrEqual(first.expires_in);
    const key = openMcpAccessToken(second.access_token, resource, secret)!;
    // The answer was lost, so the app asks again at once.
    expect((await renew(first.refresh_token)).status).toBe(200);
    const third = await renew(second.refresh_token);
    expect(third.status).toBe(200);
    // Two renewals back is refused. The access itself goes on.
    expect((await renew(first.refresh_token)).status).toBe(400);
    expect(await findApiKeyByValue(database.db, key)).not.toBeNull();

    // A used token that comes back much later may be stolen, so the access ends.
    await database.sql`UPDATE repository_agent_delegations
      SET renewed_at = NOW() - INTERVAL '1 hour' WHERE renewed_at IS NOT NULL`;
    expect((await renew(second.refresh_token)).status).toBe(400);
    expect((await renew(third.refresh_token)).status).toBe(400);
    expect((await (await app.request('/v1/mcp-delegations/connections')).json()).apps).toEqual([]);
  });
  it('connects an app to all or several projects, lists it and disconnects it', async () => {
    const second = (await insertProject(database.db, { name: 'Second', ownerId: userId }))
      .projectId;
    await ensureMainBranch(database.db, second);
    const chosen = [projectId, second].sort();
    for (const [projects, answer] of [
      [chosen.join(','), chosen],
      ['all', 'all'],
    ] as const) {
      const { app, params, send, exchange, verifier, preview } = fixture();
      params.delete('projectId');
      params.delete('branchOnly');
      params.set('projects', projects);
      const terms = await (await preview()).json();
      expect(terms).toMatchObject({
        severalAllowed: true,
        selected: null,
        several: { all: projects === 'all' },
      });
      const decision = {
        decision: 'approve',
        previewVersion: terms.previewVersion,
        mode: 'read',
        schemaWrite: false,
        days: 7,
      };
      // The approval must match what the person was shown.
      for (const wrong of [
        { ...decision, projects: [projectId] },
        { ...decision, projects: answer, mode: 'commit' },
        { ...decision, projectId, branch: 'main', branchOnly: false },
      ])
        expect((await send(wrong)).status).toBe(409);
      const approved = await send({ ...decision, projects: answer });
      expect(approved.status).toBe(200);
      const code = new URL((await approved.json()).redirectTo).searchParams.get('code')!;
      const token = await (await exchange(code, verifier)).json();
      expect(token.scope).toBe('repository:read');
      const key = await findApiKeyByValue(
        database.db,
        openMcpAccessToken(token.access_token, resource, secret)!
      );
      expect(key).toMatchObject({ principal_kind: 'agent', project_id: null });
      const connections = '/v1/mcp-delegations/connections';
      const { apps } = await (await app.request(connections)).json();
      expect(apps).toHaveLength(1);
      expect(apps[0]).toMatchObject({
        id: key!.id,
        clientId: 'host',
        clientName: 'Chat',
        mode: 'read',
        writableBranch: null,
        allProjects: projects === 'all',
      });
      expect(apps[0].projects.map((item: { id: string }) => item.id).sort()).toEqual(
        projects === 'all' ? [] : chosen
      );
      if (projects !== 'all') continue;
      const remove = () =>
        app.request(connections, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: apps[0].id }),
        });
      expect((await remove()).status).toBe(200);
      expect(await (await app.request(connections)).json()).toEqual({ apps: [] });
    }
  });
  it('keeps a request that names its own project or branch to one project', async () => {
    for (const [field, value] of [
      ['branch', 'main'],
      ['projectId', projectId],
    ]) {
      const { params, preview } = fixture();
      params.delete('projectId');
      params.set(field, value);
      params.set('projects', 'all');
      expect((await preview()).status).toBe(400);
    }
    const { params, preview } = fixture();
    params.delete('projectId');
    params.set('projects', 'proj_unknown');
    expect((await preview()).status).toBe(404);
  });
  it('refuses a code after the owner revokes the grant before exchange', async () => {
    const { app, approve, exchange, verifier, preview } = fixture();
    const { previewVersion } = await (await preview()).json();
    const callbackResult = await (await approve(previewVersion)).json();
    const list = await (await app.request('/v1/mcp-delegations?projectId=' + projectId)).json();
    const grant = list.grants.find((entry: { revoked: boolean }) => !entry.revoked);
    const stop = await app.request('/v1/mcp-delegations', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId, id: grant.id }),
    });
    expect(stop.ok).toBe(true);
    const code = new URL(callbackResult.redirectTo).searchParams.get('code')!;
    expect((await exchange(code, verifier)).status).toBe(400);
    expect(await (await preview()).json()).toMatchObject({ status: 'spent_without_token' });
  });

  it('keeps approval and cancellation bound to the manager who reviewed the terms', async () => {
    const hosted = fixture();
    const second = fixture();
    second.as(otherUserId);
    expect((await second.preview()).ok).toBe(true);
    const { previewVersion } = await (await hosted.preview()).json();
    hosted.as(otherUserId);
    expect((await hosted.preview()).status).toBe(404);
    expect((await hosted.approve(previewVersion)).status).toBe(404);
    expect((await hosted.send({ decision: 'cancel', previewVersion })).status).toBe(404);
    hosted.as(userId);
    expect((await hosted.approve(previewVersion)).ok).toBe(true);
  });

  it('requires a fresh replacement preview when separate client requests observed the same grant', async () => {
    const one = fixture();
    const two = fixture();
    const previews = await Promise.all(
      [one.preview(), two.preview()].map(async (response) => (await response).json())
    );
    const approvals = await Promise.all([
      one.approve(previews[0].previewVersion),
      two.approve(previews[1].previewVersion),
    ]);
    expect(approvals.map((response) => response.status).sort()).toEqual([200, 409]);
    const losing = approvals[0].ok ? two : one;
    const updated = await (await losing.preview()).json();
    expect(updated.priorGrant.id).not.toBe(previews[0].priorGrant?.id);
    expect((await losing.approve(updated.previewVersion)).ok).toBe(true);
  });

  it('rechecks what the person may do when their role changes after the preview', async () => {
    const hosted = fixture(true, [
      'read-only',
      'workspace',
      'workspace:write',
      'transitions',
      'transitions:prepare',
      'transitions:verify',
      'schemas',
      'decision:accept',
      'commit',
    ]);
    hosted.params.set('scope', 'repository:commit repository:prepare repository:read');
    hosted.as(otherUserId);
    const allowed = await (await hosted.preview()).json();
    expect(allowed.mode).toBe('commit');
    await database.sql`UPDATE namespace_memberships SET role='viewer' WHERE membership_id='oauth-test-admin'`;
    try {
      const write = { decision: 'approve', projectId, mode: 'commit', schemaWrite: true, days: 7 };
      const target = { branch: 'main', branchOnly: true };
      const old = await hosted.send({
        ...write,
        ...target,
        previewVersion: allowed.previewVersion,
      });
      expect(old.status).toBe(409);
      // Someone who can only read hands out reading, and the page says so.
      expect(await (await hosted.preview()).json()).toMatchObject({
        mode: 'read',
        selected: { outcome: 'read_only' },
      });
      await database.sql`UPDATE namespace_memberships SET status='revoked', revoked_at=NOW() WHERE membership_id='oauth-test-admin'`;
      expect((await hosted.preview()).status).toBe(404);
    } finally {
      await database.sql`UPDATE namespace_memberships SET role='admin', status='active', revoked_at=NULL WHERE membership_id='oauth-test-admin'`;
    }
    expect((await (await hosted.preview()).json()).status).toBe('pending');
  });

  it('invalidates stale previews when the grant revision or displayed policy changes, and exchanges the current scope', async () => {
    const hosted = fixture(true, [
      'read-only',
      'workspace',
      'workspace:write',
      'transitions',
      'transitions:prepare',
      'transitions:verify',
      'schemas',
      'decision:accept',
      'commit',
    ]);
    hosted.params.set('scope', 'repository:commit repository:prepare repository:read');
    // Write is the default. Where the owner says no, a person merges.
    await setAppsMayMerge(database.db, projectId, false);
    expect(await (await hosted.preview()).json()).toMatchObject({
      scope: 'commit',
      mode: 'commit',
      schemaWrite: true,
      selected: { outcome: 'protected' },
    });
    await setAppsMayMerge(database.db, projectId, true, { straightToMain: true });
    // Kept to main, the app only prepares, also where earlier apps may commit straight to it.
    expect((await (await hosted.preview()).json()).selected).toMatchObject({
      outcome: 'protected',
      detail: 'The Agent can prepare changes. A person commits them.',
    });
    hosted.params.set('branchOnly', 'false');
    const commitDecision = (previewVersion: string) =>
      hosted.send({
        previewVersion,
        decision: 'approve',
        projectId,
        mode: 'commit',
        schemaWrite: true,
        branch: 'main',
        branchOnly: false,
        days: 7,
      });
    const eligible = await (await hosted.preview()).json();
    expect(eligible.selected.outcome).toBe('eligible');
    await bindTransitionPolicy(database.db, {
      projectId,
      refName: 'main',
      actor: { kind: 'human', id: userId },
      policy: INDEPENDENT_REVIEW_REF_POLICY.policy,
      uri: INDEPENDENT_REVIEW_REF_POLICY.resource.uri,
    });
    expect((await commitDecision(eligible.previewVersion)).status).toBe(409);
    const protectedRef = await (await hosted.preview()).json();
    expect(protectedRef.selected.outcome).toBe('protected');
    const issued = await (await commitDecision(protectedRef.previewVersion)).json();
    const code = new URL(issued.redirectTo).searchParams.get('code')!;
    const next = fixture();
    const previousTerms = await (await next.preview()).json();
    const narrowed = await next.app.request('/v1/mcp-delegations', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId,
        id: previousTerms.priorGrant.id,
        mode: 'read',
        schemaWrite: false,
        days: 1,
        branch: 'main',
      }),
    });
    expect(narrowed.status).toBe(200);
    expect((await next.approve(previousTerms.previewVersion)).status).toBe(409);
    const token = await hosted.exchange(code, hosted.verifier);
    expect(token.status).toBe(200);
    expect((await token.json()).scope).toBe('repository:read');
  });

  it('records one decision when confirmation races cancellation', async () => {
    const hosted = fixture();
    const terms = await (await hosted.preview()).json();
    const answers = await Promise.all([
      hosted.approve(terms.previewVersion),
      hosted.send({ decision: 'cancel', previewVersion: terms.previewVersion }),
    ]);
    expect(answers.map((result) => result.status).sort()).toEqual([200, 409]);
    const terminal = await (await hosted.preview()).json();
    expect(terminal.status).toBe(answers[0].ok ? 'approved' : 'cancelled');
    expect(terminal.previewVersion).toBeNull();
  });

  it('makes a Web preselection explicit, single-use and independent from an ordinary Chat request', async () => {
    const web = fixture();
    const catalog = '/v1/mcp-delegations/preselections';
    const choices = await (await web.app.request(catalog)).json();
    expect(choices.clients).toContainEqual({ id: 'host', name: 'Chat' });
    expect(choices.repositories.map((p: { id: string }) => p.id)).toContain(projectId);
    const saved = await (
      await web.app.request(catalog, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ projectId, clientId: 'host', branch: 'main' }),
      })
    ).json();
    expect(new URL(saved.launchUrl).searchParams.get('preselection')).toBe(saved.id);
    expect(saved.resourceUrl).toBe(resource);
    const statusUrl = catalog + '/' + saved.id;
    const status = async () => (await web.app.request(statusUrl)).json();
    expect(await status()).toEqual({ status: 'pending' });
    const ordinary = fixture();
    const before = await (await ordinary.preview()).json();
    expect(before.preselections.map((s: { id: string }) => s.id)).toContain(saved.id);
    expect(before.repositoryLocked).toBe(false);
    expect((await ordinary.approve(before.previewVersion)).ok).toBe(true);
    expect(await status()).toEqual({ status: 'pending' });
    const other = fixture();
    other.as(otherUserId);
    other.params.set('preselection', saved.id);
    expect((await other.preview()).status).toBe(404);
    expect((await other.app.request(statusUrl)).status).toBe(404);
    expect((await fixture(false).app.request(statusUrl)).status).toBe(401);
    web.params.set('useSelection', saved.id);
    const chosen = await (await web.preview()).json();
    expect(chosen.repositoryLocked).toBe(true);
    const registered = fixture();
    registered.params.set('preselection', saved.id);
    const competing = await (await registered.preview()).json();
    expect((await web.approve(chosen.previewVersion)).ok).toBe(true);
    expect((await web.approve(chosen.previewVersion)).ok).toBe(true);
    expect((await registered.approve(competing.previewVersion)).ok).toBe(false);
    expect(await status()).toEqual({ status: 'used' });
    await database.sql`UPDATE mcp_preselections SET expires_at=NOW() WHERE id=${saved.id}`;
    expect(await status()).toEqual({ status: 'used' });
    const unused = await (
      await web.app.request(catalog, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ projectId, clientId: 'host', branch: 'main' }),
      })
    ).json();
    await database.sql`UPDATE mcp_preselections SET expires_at=NOW() WHERE id=${unused.id}`;
    expect(await (await web.app.request(catalog + '/' + unused.id)).json()).toEqual({
      status: 'expired',
    });
    expect((await web.app.request(statusUrl)).status).toBe(404);
  });
});
