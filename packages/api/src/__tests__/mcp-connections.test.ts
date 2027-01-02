import { createYOpsState } from '@t3x-dev/core';
import {
  type AnyDB,
  changeProjectVisibility,
  createSession,
  createUser,
  ensureMainBranch,
  findApiKeyByValue,
  insertBranch,
  insertConversation,
  insertProject,
  listApiKeys,
  permanentDeleteProject,
} from '@t3x-dev/storage';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { commitRepositoryYOpsState } from '../lib/repository-state-transition';
import {
  requestPrincipalFromApiKey,
  requestPrincipalFromSession,
  setRequestPrincipal,
} from '../lib/request-principal';

const runtime = vi.hoisted(() => ({ db: null as unknown as AnyDB }));
vi.mock('../lib/db', () => ({ getDB: async () => runtime.db, closeDB: async () => {} }));

import {
  disconnectApp,
  issueAppConnection,
  listConnectedApps,
  replaceAppConnections,
  showAllProjectConnections,
} from '../lib/mcp-connections';
import {
  issueRepositoryAgentDelegation,
  listRepositoryAgentDelegations,
  revokeRepositoryAgentDelegation,
  updateRepositoryAgentDelegation,
} from '../lib/repository-agent-delegation';
import { createTestRateLimitStore, setupTestDB } from './setup';

describe('App connections to several projects', () => {
  let setup: Awaited<ReturnType<typeof setupTestDB>>;
  let userId: string;
  let strangerId: string;
  let one: string;
  let two: string;
  let three: string;
  let foreign: string;
  const project = async (name: string, ownerId: string) => {
    const { projectId } = await insertProject(setup.db, { name, ownerId });
    await ensureMainBranch(setup.db, projectId);
    return projectId;
  };
  beforeAll(async () => {
    vi.stubEnv('AUTH_DISABLED', 'false');
    setup = await setupTestDB();
    runtime.db = setup.db;
    userId = (await createUser(setup.db, { name: 'Owner', email: 'owner@connect.test' })).id;
    strangerId = (await createUser(setup.db, { name: 'Other', email: 'other@connect.test' })).id;
    one = await project('One', userId);
    two = await project('Two', userId);
    three = await project('Three', userId);
    foreign = await project('Foreign', strangerId);
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await setup?.cleanup();
  });
  beforeEach(async () => {
    for (const app of await listConnectedApps(setup.db, userId))
      await disconnectApp(setup.db, userId, app.id);
  });

  /** As an app writes it: a plain document, with a value beside the sections. */
  const trip = (hotel: string) =>
    createYOpsState({ trip: { hotel }, days: { quiet: true }, year: 2027 } as never);
  const connect = (
    projects: 'all' | string[],
    mode: 'read' | 'prepare' | 'commit' = 'prepare',
    clientId = 'claude',
    schemaWrite = true
  ) =>
    issueAppConnection(setup.db, {
      userId,
      clientId,
      agentName: 'Claude',
      projects,
      mode,
      schemaWrite,
      days: 7,
    });
  /** Requests go through the real app. Only the sign-in step is replaced, as a host may do. */
  async function using(credential: string) {
    const key = await findApiKeyByValue(setup.db, credential);
    if (!key) throw new Error('Missing test credential');
    const { app } = createApp({
      skipBuiltinAuth: true,
      rateLimitStore: createTestRateLimitStore(),
      middleware: [
        async (c, next) => {
          c.set('apiKey', key);
          c.set('userId', userId);
          setRequestPrincipal(c, requestPrincipalFromApiKey(key, 'http'));
          await next();
        },
      ],
    });
    const get = async (path: string) => (await app.request('/api/v1/' + path)).status;
    const open = async (projectId: string, ref = 'main') =>
      (
        await app.request(`/api/v1/projects/${projectId}/workspaces`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ request_id: crypto.randomUUID(), ref, expected_head: null }),
        })
      ).status;
    const list = async (query = '') => {
      const body = await (await app.request('/api/v1/projects?limit=50' + query)).json();
      return (body.data.projects ?? body.data.items) as {
        project_id: string;
        can_edit: boolean;
        can_delete: boolean;
      }[];
    };
    return { app, get, open, list };
  }
  /** The same person in the browser. */
  async function person() {
    const session = await createSession(setup.db, {
      rawToken: `t3xs_${crypto.randomUUID()}`,
      authMethod: 'local_password',
      expiresAt: new Date(Date.now() + 86_400_000),
      userId,
    });
    return createApp({
      skipBuiltinAuth: true,
      rateLimitStore: createTestRateLimitStore(),
      middleware: [
        async (c, next) => {
          c.set('userId', userId);
          setRequestPrincipal(c, requestPrincipalFromSession(session, 'http'));
          await next();
        },
      ],
    }).app;
  }
  const ids = (projects: { project_id: string }[]) => projects.map((p) => p.project_id).sort();

  it('reaches only the selected projects, in every way a request can name one', async () => {
    const { credential } = await connect([one, two]);
    const { get, open, list } = await using(credential);
    for (const [projectId, status] of [
      [one, 200],
      [two, 200],
      [three, 403],
      [foreign, 403],
      ['proj_missing', 403],
    ] as const) {
      expect(await get(`projects/${projectId}`)).toBe(status);
      expect(await get(`branches?project_id=${projectId}`)).toBe(status);
    }
    const owner = { kind: 'human', id: userId } as const;
    const inside = await insertConversation(setup.db, { projectId: two, title: 'Inside', owner });
    const outside = await insertConversation(setup.db, { projectId: three, title: 'Out', owner });
    expect(await get(`conversations/${inside.conversationId}`)).toBe(200);
    expect(await get(`conversations/${outside.conversationId}`)).toBe(403);
    expect(await get(`turns?conversation_id=${inside.conversationId}`)).toBe(200);
    expect(await get(`turns?conversation_id=${outside.conversationId}`)).toBe(403);
    expect(await get(`runs/unknown`)).toBe(403);
    expect(await open(one)).toBeLessThan(300);
    expect(await open(three)).toBe(403);
    expect(ids(await list())).toEqual([one, two].sort());
    expect(ids(await list('&cursor='))).toEqual([one, two].sort());
    expect(await list('&cursor=&status=deleted')).toEqual([]);
    expect((await list()).every((p) => p.can_edit && !p.can_delete)).toBe(true);
    expect(await get('auth/me/credential')).toBe(200);
    // Account pages and the credential's own settings stay out of reach.
    for (const path of ['api-keys', 'mcp-delegations/connections', 'namespaces/me', 'usage'])
      expect(await get(path)).toBe(403);
    expect(await get(`projects/${one}/members`)).toBe(403);
  });

  it('compares two commits only inside the named, delegated project', async () => {
    const ref = 'compare';
    for (const projectId of [one, three]) await insertBranch(setup.db, { projectId, name: ref });
    const commit = async (projectId: string, title: string, expectedHead: string | null) =>
      (
        await commitRepositoryYOpsState({
          db: setup.db,
          projectId,
          refName: ref,
          expectedHead,
          target: createYOpsState({ title }),
          actor: { kind: 'human', id: `user:${userId}` },
        })
      ).commitDigest;
    const base = await commit(one, 'Before', null);
    const target = await commit(one, 'After', base);
    const outside = await commit(three, 'Private', null);
    const single = await issueRepositoryAgentDelegation(setup.db, {
      projectId: one,
      userId,
      clientId: 'single',
      agentName: 'Single',
      options: { branch: ref, branchOnly: true, mode: 'prepare', schemaWrite: true, days: 7 },
    });
    const multiple = await connect([one, two], 'read');
    for (const { credential, grant } of [single, multiple]) {
      const { app } = await using(credential);
      const body = {
        project_id: one,
        base_commit_hash: base,
        target_commit_hash: target,
        representation: 'auto',
      };
      const compare = (input: unknown, path = 'two-way') =>
        app.request(`/api/v1/diff/${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        });
      const response = await compare(body);
      expect(response.status).toBe(200);
      expect((await response.json()).data).toMatchObject({
        base: { digest: base },
        target: { digest: target },
      });
      expect((await compare({ ...body, project_id: three })).status).toBe(403);
      const unscoped = { ...body, project_id: undefined };
      expect((await compare(unscoped)).status).toBe(403);
      expect((await compare(unscoped, `two-way?project_id=${one}`)).status).toBe(403);
      expect((await compare({ ...body, target_commit_hash: outside })).status).toBe(404);
      expect((await compare({ ...body, base_commit_hash: outside })).status).toBe(404);
      expect((await compare(body, `two-way?project_id=${three}`)).status).toBe(403);
      expect((await compare({ ...body, base_commit_hash: 'main' })).status).toBe(403);
      expect((await compare({ project_id: one })).status).toBe(403);
      expect((await compare(body, 'frame')).status).toBe(403);
      await disconnectApp(setup.db, userId, grant.id);
      expect((await compare(body)).status).toBe(403);
    }
  });

  it('lets an app merge only where the owner allows it', async () => {
    const projectId = await project('Approval', userId);
    const { app } = await using((await connect('all', 'commit')).credential);
    const human = await person();
    const send = (client: typeof human, path: string, body: unknown, method = 'POST') =>
      client.request(`/api/v1/${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    const scopes = async () =>
      (await (await app.request(`/api/v1/auth/me/credential?project_id=${projectId}`)).json()).data
        .transition_scopes;
    // On for a new project, until the owner says no.
    expect(await scopes()).toContain('transition:decide:accept');
    const allow = (client: typeof human, id: string, allowed = true) =>
      send(client, 'mcp-delegations/approval', { projectId: id, allowed }, 'PUT');
    expect((await allow(app, projectId)).status).toBe(403);
    expect((await allow(human, foreign)).status).toBe(403);
    await allow(human, projectId, false);
    expect(await scopes()).not.toContain('transition:decide:accept');
    expect(await (await allow(human, projectId)).json()).toEqual({ appsMayMerge: true });
    expect(await scopes()).toContain('transition:decide:accept');
    // The permission is for this repository only, and ends as soon as the owner says so.
    await allow(human, projectId, false);
    expect(await scopes()).not.toContain('transition:decide:accept');
    await permanentDeleteProject(setup.db, projectId);
  });

  it('keeps the Schema read-only for an app without that permission', async () => {
    const projectId = await project('Schema access', userId);
    for (const allowed of [true, false]) {
      const { app } = await using((await connect('all', 'commit', 'claude', allowed)).credential);
      const opened = await app.request(`/api/v1/projects/${projectId}/workspaces`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          request_id: crypto.randomUUID(),
          ref: 'main',
          expected_head: null,
        }),
      });
      const { data } = await opened.json();
      const workspace = data.workspace_id ?? data.workspace.workspace_id;
      for (const [method, path] of [
        ['PUT', `schema-studio/edit-candidates/${workspace}`],
        ['POST', `workspaces/${workspace}/authoring/schema-actions`],
      ]) {
        const response = await app.request(`/api/v1/projects/${projectId}/${path}`, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        });
        // With the permission, an empty body reaches the route and fails there.
        expect(response.status).toBe(allowed ? 400 : 403);
      }
    }
    await permanentDeleteProject(setup.db, projectId);
  });

  it('lets an app that prepares changes start a branch, only in its own projects', async () => {
    const start = async (mode: 'read' | 'prepare', projectId: string, query = '') => {
      const { app } = await using((await connect([one], mode)).credential);
      const response = await app.request('/api/v1/branches' + query, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project_id: projectId, name: 'work', parent_branch: 'main' }),
      });
      return response.status;
    };
    expect(await start('read', one)).toBe(403);
    expect(await start('prepare', two)).toBe(403);
    expect(await start('prepare', one, `?project_id=${two}`)).toBe(403);
    expect(await start('prepare', one)).toBe(201);
  });

  it('includes later projects, and keeps a removed project removed', async () => {
    const { credential, grant } = await connect('all', 'read');
    const { get, open, list } = await using(credential);
    expect(ids(await list())).toEqual([one, two, three].sort());
    expect((await list()).some((p) => p.can_edit)).toBe(false);
    const later = await project('Later', userId);
    expect(await get(`projects/${later}`)).toBe(200);
    expect(ids(await list())).toContain(later);
    expect(await get(`projects/${foreign}`)).toBe(403);
    expect(await open(one)).toBe(403);
    // Project settings show the connection before the app has used that project.
    await showAllProjectConnections(setup.db, userId, two);
    const shown = (await listRepositoryAgentDelegations(setup.db, { projectId: two, userId })).find(
      (item) => !item.revokedAt
    )!;
    await revokeRepositoryAgentDelegation(setup.db, { projectId: two, userId, id: shown.id });
    expect(await get(`projects/${two}`)).toBe(403);
    expect(ids(await list())).not.toContain(two);
    await showAllProjectConnections(setup.db, userId, two);
    expect(await get(`projects/${two}`)).toBe(403);
    expect(await get(`projects/${one}`)).toBe(200);
    // Parallel first use of one project creates one key.
    const again = await project('Parallel', userId);
    expect(await Promise.all([1, 2, 3].map(() => get(`projects/${again}`)))).toEqual([
      200, 200, 200,
    ]);
    const [{ count }] = await setup.sql`SELECT count(*)::int AS count
      FROM repository_agent_delegations d JOIN api_keys k ON k.id = d.key_id
      WHERE d.connection_id = ${grant.id} AND k.project_id = ${again}`;
    expect(count).toBe(1);
    for (const id of [later, again]) await permanentDeleteProject(setup.db, id);
  });

  it("follows the person's own current access", async () => {
    const chosen = await using((await connect([one, two])).credential);
    const everything = await using((await connect('all', 'prepare', 'codex')).credential);
    await setup.sql`UPDATE namespace_memberships SET status='revoked', revoked_at=NOW()
      WHERE principal_id=${userId}`;
    try {
      for (const { get, list } of [chosen, everything]) {
        expect(await get(`projects/${one}`)).toBe(403);
        expect(await list()).toEqual([]);
      }
    } finally {
      await setup.sql`UPDATE namespace_memberships SET status='active', revoked_at=NULL WHERE principal_id=${userId}`;
    }
    expect(await chosen.get(`projects/${one}`)).toBe(200);
    await expect(connect([one, foreign])).rejects.toMatchObject({ status: 403 });
    // The refused choice left the earlier connection alone.
    expect(await chosen.get(`projects/${one}`)).toBe(200);
  });

  it('gives an app in a shared project what the person may do there, and no more', async () => {
    const [{ namespace_id: namespace }] = await setup.sql<{ namespace_id: string }[]>`
      SELECT namespace_id FROM projects WHERE project_id=${foreign}`;
    await setup.sql`INSERT INTO project_grants
      (grant_id, project_id, namespace_id, principal_kind, principal_id, role, status)
      VALUES ('pgr_shared', ${foreign}, ${namespace}, 'human', ${userId}, 'editor', 'active')`;
    const role = (to: string) =>
      setup.sql`UPDATE project_grants SET role=${to} WHERE grant_id='pgr_shared'`;
    try {
      const { credential } = await connect('all', 'commit');
      const { get, open, list } = await using(credential);
      expect((await list()).map((item) => item.project_id)).toContain(foreign);
      expect(await get(`projects/${foreign}/issues`)).toBe(200);
      expect(await open(foreign)).toBe(200);
      // The switch for merging binds everyone, so it stays with those who manage the project.
      const change = await (await person()).request('/api/v1/mcp-delegations/approval', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: foreign, allowed: false }),
      });
      expect(change.status).toBe(403);
      await role('viewer');
      expect(await get(`projects/${foreign}`)).toBe(200);
      expect(await open(foreign)).toBe(403);
      // A key for just this project cannot promise more than its person has.
      const single = (mode: 'read' | 'commit') =>
        issueRepositoryAgentDelegation(setup.db, {
          projectId: foreign,
          userId,
          clientId: 'single',
          agentName: 'Claude',
          options: { branch: 'main', branchOnly: false, schemaWrite: false, mode, days: 1 },
        });
      await expect(single('commit')).rejects.toMatchObject({ status: 403 });
      const { grant } = await single('read');
      await revokeRepositoryAgentDelegation(setup.db, { id: grant.id, projectId: foreign, userId });

      await setup.sql`UPDATE project_grants SET status='revoked', revoked_at=NOW()
        WHERE grant_id='pgr_shared'`;
      expect(await get(`projects/${foreign}`)).toBe(403);
      expect((await list()).map((item) => item.project_id)).not.toContain(foreign);
    } finally {
      await setup.sql`DELETE FROM project_grants WHERE grant_id='pgr_shared'`;
    }
  });

  /** Sends JSON as the app does, and returns what it gets back. */
  async function sending(credential: string) {
    const { app } = await using(credential);
    return async (method: string, path: string, body?: unknown) => {
      const response = await app.request('/api/v1/' + path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const { data, error } = await response.json();
      return { status: response.status, data, error };
    };
  }

  it('writes issues for its person, with the rights of that person', async () => {
    const [{ namespace_id: namespace }] = await setup.sql<{ namespace_id: string }[]>`
      SELECT namespace_id FROM projects WHERE project_id=${foreign}`;
    await setup.sql`INSERT INTO project_grants
      (grant_id, project_id, namespace_id, principal_kind, principal_id, role, status)
      VALUES ('pgr_issues', ${foreign}, ${namespace}, 'human', ${userId}, 'viewer', 'active')`;
    const issues = `projects/${foreign}/issues`;
    try {
      const send = await sending((await connect('all', 'commit')).credential);
      const mine = await send('POST', issues, { title: 'Is this right?' });
      expect(mine).toMatchObject({
        status: 201,
        data: { author_id: expect.stringMatching(/^agent:/), can_change_status: true },
      });
      const [{ number: others }] = await setup.sql<{ number: number }[]>`
        INSERT INTO project_issues (project_id, number, title, author_id, created_at, updated_at)
        VALUES (${foreign}, 50, 'Theirs', ${`user:${strangerId}`}, NOW(), NOW()) RETURNING number`;
      const close = { kind: 'closed', body: 'Done' };
      expect((await send('POST', `${issues}/${others}/events`, close)).status).toBe(403);
      const answer = { kind: 'answer', body: 'I looked at it.' };
      expect((await send('POST', `${issues}/${others}/events`, answer)).status).toBe(200);
      // What the app raised belongs to its person, also in a newer connection or in the browser.
      const again = await sending((await connect('all', 'commit')).credential);
      expect((await again('POST', `${issues}/${mine.data.number}/events`, close)).status).toBe(200);
      const reopened = await (await person()).request(
        `/api/v1/${issues}/${mine.data.number}/events`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind: 'reopened' }),
        }
      );
      expect(reopened.status).toBe(200);
      // Who can edit the project decides on every issue.
      await setup.sql`UPDATE project_grants SET role='editor' WHERE grant_id='pgr_issues'`;
      expect((await again('POST', `${issues}/${others}/events`, close)).status).toBe(200);
      const reading = await sending((await connect('all', 'read')).credential);
      expect((await reading('POST', issues, { title: 'No' })).status).toBe(403);
    } finally {
      await setup.sql`DELETE FROM project_grants WHERE grant_id='pgr_issues'`;
    }
  });

  it('comments on, edits, closes and reopens a pull request, and deletes its branch', async () => {
    const projectId = await project('Whole life', userId);
    const commit = (ref: string, text: string, head: string | null) =>
      commitRepositoryYOpsState({
        db: setup.db,
        projectId,
        refName: ref,
        expectedHead: head,
        target: createYOpsState({ note: text } as never),
        actor: { kind: 'human', id: `user:${userId}` },
        intent: text,
      });
    const base = (await commit('main', 'Before', null)).commitDigest;
    await insertBranch(setup.db, {
      projectId,
      name: 'fix/note',
      parentBranch: 'main',
      headCommitHash: base,
    });
    const head = (await commit('fix/note', 'After', base)).commitDigest;
    const send = await sending((await connect([projectId], 'commit')).credential);
    const pulls = `projects/${projectId}/pull-requests`;
    const opened = await send('POST', pulls, {
      title: 'Note',
      source_branch: 'fix/note',
      target_branch: 'main',
      expected_source_commit_id: head,
      expected_target_commit_id: base,
    });
    expect(opened.status).toBe(201);
    const one = `${pulls}/${opened.data.number}`;
    const said = await send('POST', `${one}/comments`, { body: 'I checked the note.' });
    expect(said).toMatchObject({ status: 201, data: { comments: [{ from_app: true }] } });
    // An app does not get the words of an app as a request.
    const waiting = await send(
      'GET',
      `projects/${projectId}/pull-request-comments?branch=fix/note`
    );
    expect(waiting.data.comments).toEqual([]);
    const id = said.data.comments[0].id;
    expect(
      (await send('POST', `${one}/comments/${id}/resolution`, { resolved: true })).status
    ).toBe(200);
    expect((await send('PATCH', one, { title: 'Better note' })).data.title).toBe('Better note');

    const remove = (extra = {}) =>
      send('DELETE', 'branches', {
        project_id: projectId,
        name: 'fix/note',
        expected_head: head,
        ...extra,
      });
    expect((await remove()).status).toBe(409);
    expect((await send('POST', `${one}/close`)).data.status).toBe('closed');
    // The commit is on no other branch. Only a person gives it up.
    expect((await remove()).status).toBe(409);
    expect((await remove({ unmerged: true })).status).toBe(403);
    expect((await send('POST', `${one}/reopen`)).status).toBe(200);

    const prepares = await sending((await connect([projectId], 'prepare')).credential);
    expect((await prepares('POST', `${one}/close`)).status).toBe(403);
    expect((await prepares('POST', `${one}/comments`, { body: 'x' })).status).toBe(403);
    await permanentDeleteProject(setup.db, projectId);
  });

  it('creates a private project for its person, only with access to all projects', async () => {
    const create = { name: 'japan-trip' };
    for (const [projects, mode] of [
      [[one], 'commit'],
      ['all', 'prepare'],
    ] as const) {
      const send = await sending((await connect(projects as 'all', mode)).credential);
      expect((await send('POST', 'projects', create)).status).toBe(403);
    }
    const send = await sending((await connect('all', 'commit')).credential);
    const open = { ...create, visibility: 'public', confirm_publication: true };
    expect((await send('POST', 'projects', open)).status).toBe(403);
    const created = await send('POST', 'projects', create);
    expect(created).toMatchObject({ status: 201, data: { visibility: 'private' } });
    const id = created.data.project_id;
    const [{ owner_id: owner }] = await setup.sql<{ owner_id: string }[]>`
      SELECT owner_id FROM projects WHERE project_id=${id}`;
    expect(owner).toBe(userId);
    expect((await send('GET', `projects/${id}`)).status).toBe(200);
    // Nobody else's account, and no other right of the person.
    const [{ slug }] = await setup.sql<{ slug: string }[]>`
      SELECT n.slug FROM namespaces n JOIN projects p USING (namespace_id)
      WHERE p.project_id=${foreign}`;
    expect((await send('POST', 'projects', { ...create, namespace: slug })).status).toBe(403);
    expect((await send('DELETE', `projects/${id}`)).status).toBe(403);
    await permanentDeleteProject(setup.db, id);
  });

  it('does in a public project what its person can do there as a visitor', async () => {
    const shared = await project('Shared', strangerId);
    const [{ namespace_id: namespaceId }] = await setup.sql<{ namespace_id: string }[]>`
      SELECT namespace_id FROM projects WHERE project_id=${shared}`;
    await commitRepositoryYOpsState({
      db: setup.db,
      projectId: shared,
      refName: 'main',
      expectedHead: null,
      target: trip('Near Gion'),
      actor: { kind: 'human', id: `user:${strangerId}` },
      intent: 'Start',
    });
    const issue = { title: 'Too far?' };
    const at = `explore/projects/${shared}`;
    const all = await sending((await connect('all', 'commit')).credential);
    expect((await all('POST', `${at}/issues`, issue)).status).toBe(404);
    await changeProjectVisibility(setup.db, {
      projectId: shared,
      namespaceId,
      visibility: 'public',
      publicReading: 'all',
      publicIssues: 'everyone',
      actor: { kind: 'human', id: strangerId },
      publicationConfirmed: true,
    });
    const raised = await all('POST', `${at}/issues`, issue);
    expect(raised).toMatchObject({ status: 201, data: { can_change_status: true } });
    expect(raised.data.author_id).toMatch(/^(Claude for @|An app$)/);
    const close = { kind: 'closed', body: 'It is fine.' };
    expect((await all('POST', `${at}/issues/${raised.data.number}/events`, close)).status).toBe(
      200
    );
    // A visitor is no member: no edit, no pull request of their own in there, no merge.
    for (const path of ['issues', 'pull-requests', 'workspaces'])
      expect((await all('POST', `projects/${shared}/${path}`, issue)).status).toBe(403);

    // Changes come from a copy in the person's own account, and only for an app that may commit.
    const copied = await all('POST', 'projects', {
      name: 'my-shared',
      copy: { project_id: shared, with_content: true },
    });
    expect(copied.status).toBe(201);
    const copy = copied.data.project_id as string;
    const branch = await all('POST', 'branches', {
      project_id: copy,
      name: 'fix/hotel',
      parent_branch: 'main',
    });
    const { commitDigest } = await commitRepositoryYOpsState({
      db: setup.db,
      projectId: copy,
      refName: 'fix/hotel',
      expectedHead: branch.data.head_commit_hash,
      target: trip('At the station'),
      actor: { kind: 'human', id: `user:${userId}` },
      intent: 'Hotel',
    });
    const original = `projects/${copy}/original`;
    const plan = await all('GET', `${original}?branch=fix/hotel`);
    expect(plan.data).toMatchObject({ changes: 1, branch: 'fix/hotel' });
    const sent = await all('POST', `${original}/pull-requests`, {
      branch: 'fix/hotel',
      expected_commit: commitDigest,
      title: 'A closer hotel',
    });
    expect(sent.status).toBe(201);
    const [pull] = await setup.sql<{ author_id: string; merged: boolean }[]>`
      SELECT author_id, merged_at IS NOT NULL AS merged FROM pull_requests
      WHERE project_id=${shared} AND number=${sent.data.number}`;
    expect(pull).toMatchObject({ author_id: expect.stringMatching(/^agent:/), merged: false });
    const branchNow = await all('GET', `${at}/pull-requests/${sent.data.number}`);
    // Only what the copy changed. Its own form fits the original.
    expect(JSON.stringify(branchNow.data.review.changes)).toContain('At the station');
    expect(JSON.stringify(branchNow.data.review.changes)).not.toContain('quiet');
    const words = { body: 'I checked the address.' };
    const said = await all('POST', `${at}/pull-requests/${sent.data.number}/comments`, words);
    expect(said.status).toBe(201);
    expect(said.data.comments[0]).toMatchObject({ from_visitor: true, from_app: true });

    // An app that was kept to chosen projects, or that only reads, writes nowhere else.
    for (const [projects, mode] of [
      [[one, copy], 'commit'],
      ['all', 'read'],
    ] as const) {
      const narrow = await sending((await connect(projects as 'all', mode)).credential);
      expect((await narrow('POST', `${at}/issues`, issue)).status).toBe(403);
      const again = { branch: 'fix/hotel', expected_commit: commitDigest, title: 'Again' };
      expect((await narrow('POST', `${original}/pull-requests`, again)).status).toBe(403);
      expect((await narrow('GET', `${at}/issues/${raised.data.number}`)).status).toBe(200);
    }
    for (const id of [copy, shared]) await permanentDeleteProject(setup.db, id);
  });

  it('stops everywhere at once when disconnected or expired', async () => {
    const first = await connect([one, two]);
    const { get } = await using(first.credential);
    await expect(disconnectApp(setup.db, strangerId, first.grant.id)).rejects.toMatchObject({
      status: 404,
    });
    await disconnectApp(setup.db, userId, first.grant.id);
    expect(await findApiKeyByValue(setup.db, first.credential)).toBeNull();
    for (const path of [`projects/${one}`, `projects/${two}`, 'projects', 'auth/me/credential'])
      expect(await get(path)).toBe(403);
    const active = await setup.sql`SELECT 1 FROM project_grants g
      JOIN repository_agent_delegations d ON d.key_id = g.principal_id
      WHERE d.connection_id = ${first.grant.id} AND g.status = 'active'`;
    expect(active).toHaveLength(0);

    const short = await connect('all');
    const expired = await using(short.credential);
    expect(await expired.get(`projects/${one}`)).toBe(200);
    await setup.sql`UPDATE api_keys SET created_at = NOW() - INTERVAL '2 days',
      expires_at = NOW() - INTERVAL '1 day' WHERE id = ${short.grant.id}`;
    expect(await expired.get(`projects/${one}`)).toBe(403);
    expect(await expired.get('projects')).toBe(403);
  });

  it('can be narrowed for one project but not widened or extended', async () => {
    const { credential } = await connect([one, two], 'prepare');
    const { get, open } = await using(credential);
    const [grant] = (
      await listRepositoryAgentDelegations(setup.db, { projectId: one, userId })
    ).filter((item) => !item.revokedAt);
    const change = (mode: 'read' | 'commit') =>
      updateRepositoryAgentDelegation(setup.db, {
        projectId: one,
        userId,
        id: grant.id,
        options: { branch: 'main', branchOnly: false, mode, schemaWrite: false, days: 30 },
      });
    await expect(change('commit')).rejects.toMatchObject({ status: 409 });
    expect((await change('read')).expiresAt).toBe(grant.expiresAt);
    expect(await open(one)).toBe(403);
    expect(await get(`projects/${one}`)).toBe(200);
    expect(await open(two)).toBeLessThan(300);
  });

  it('replaces earlier access of the same app and leaves other apps alone', async () => {
    const single = await issueRepositoryAgentDelegation(setup.db, {
      projectId: three,
      userId,
      clientId: 'claude',
      agentName: 'Claude',
      options: { branch: 'main', branchOnly: false, mode: 'commit', schemaWrite: true, days: 7 },
    });
    const other = await connect([one], 'read', 'codex');
    const wide = await connect('all');
    expect(await findApiKeyByValue(setup.db, single.credential)).toBeNull();
    expect(await findApiKeyByValue(setup.db, other.credential)).not.toBeNull();
    // These are managed as connected apps, so the API token list leaves them out.
    expect(await listApiKeys(setup.db, { userId })).toEqual([]);
    const apps = await listConnectedApps(setup.db, userId);
    expect(apps.map((app) => [app.clientId, app.allProjects])).toEqual([
      ['claude', true],
      ['codex', false],
    ]);
    expect(apps[1].projects).toEqual([{ id: one, name: 'One' }]);
    // Choosing one project afterwards also ends the wider connection.
    await replaceAppConnections(setup.db, userId, 'claude', false);
    expect(await findApiKeyByValue(setup.db, wide.credential)).toBeNull();
  });
});
