import {
  findConversationsByProject,
  findTurnsByConversation,
  findWorkspaceDraft,
  insertConversation,
  insertProject,
  updateDraft,
  upsertWorkspaceDraft,
} from '@t3x-dev/storage';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { requestPrincipalFromSession, setRequestPrincipal } from '../lib/request-principal';
import { workspaceAccessMiddleware } from '../middleware/workspace-access';
import { accountChatRoutes } from '../routes/account-chats.openapi';
import { conversationRoutes } from '../routes/conversations.openapi';
import { turnRoutes } from '../routes/turns.openapi';
import { workspaceChatHistoryRoutes } from '../routes/workspace-chat-history.openapi';
import type { AppEnv } from '../types';
import { setupTestDB } from './setup';

const runtime = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('../lib/db', () => ({ getDB: async () => runtime.db }));

describe('Workspace chat message command', () => {
  let setup: Awaited<ReturnType<typeof setupTestDB>>;
  const workspaceId = 'workspace_branch:main';
  const app = new Hono<AppEnv>();
  app.use('*', async (c, next) => {
    const user = c.req.header('x-test-user');
    if (user) {
      const principal = requestPrincipalFromSession(
        {
          id: 'test-session',
          user_id: user,
          token_hash: '',
          auth_method: 'local_password',
          created_at: '',
          last_seen_at: '',
          expires_at: '',
          revoked_at: null,
          user_agent: null,
        },
        'http'
      );
      setRequestPrincipal(c, principal);
    }
    await next();
  });
  app.use('*', workspaceAccessMiddleware);
  app.route('/', turnRoutes);
  app.route('/', conversationRoutes);
  app.route('/', workspaceChatHistoryRoutes);
  app.route('/', accountChatRoutes);
  beforeAll(async () => {
    setup = await setupTestDB();
    runtime.db = setup.db;
  });
  afterAll(async () => {
    await setup?.cleanup();
  });

  async function fixture(name: string, ownerId?: string) {
    const { projectId } = await insertProject(setup.db, { name, ownerId });
    await upsertWorkspaceDraft(setup.db, {
      project_id: projectId,
      workspace_id: workspaceId,
      title: name,
      target_branch: 'main',
      ...(ownerId ? { owner: { kind: 'human' as const, id: ownerId } } : {}),
      workspace_state: { title: name, sourceBundle: [{ type: 'document', id: 'existing' }] },
    });
    return projectId;
  }

  const send = (projectId: string, body: unknown, user?: string) =>
    app.request(`/v1/projects/${projectId}/workspaces/${workspaceId}/source-chat/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(user ? { 'x-test-user': user } : {}) },
      body: JSON.stringify(body),
    });

  it('concurrently confirms the same first send once, then appends to the chain without modifying the Workspace', async () => {
    const projectId = await fixture('concurrent-first-send');
    const message = {
      request_id: 'first',
      content: 'first',
      if_revision: 1,
      title: 'My chat',
      folder_id: 'a',
      folder_name: 'A',
      content_blocks: [{ type: 'text', text: 'first' }],
    };
    const confirmations = await Promise.all([send(projectId, message), send(projectId, message)]);
    expect(confirmations.map((r) => r.status)).toEqual([200, 200]);
    const [first, replay] = await Promise.all(confirmations.map((r) => r.json()));
    expect(replay).toEqual(first);
    expect(first.data).toMatchObject({
      content: 'first',
      parent_turn_hash: null,
      role: 'user',
      workspace_revision: 2,
      content_blocks: message.content_blocks,
    });
    const conversationId = first.data.conversation_id;
    const chats = await findConversationsByProject(setup.db, { projectId });
    expect(chats).toHaveLength(1);
    expect(chats[0]?.title).toBe('My chat');
    expect(JSON.parse(chats[0]!.metadataJson!)).toMatchObject({
      workspace_id: workspaceId,
      workspace_folder_id: 'a',
      workspace_folder_name: 'A',
    });
    const initialDraft = await findWorkspaceDraft(setup.db, projectId, workspaceId);
    expect(initialDraft?.workspace_state?.sourceBundle).toEqual([
      { type: 'document', id: 'existing' },
      { id: `chat:${conversationId}`, type: 'chat', title: 'Compose assistant', conversationId },
    ]);
    const followup = { conversation_id: conversationId, request_id: 'second', content: 'second' };
    const [append, duplicate] = await Promise.all([
      send(projectId, followup),
      send(projectId, followup),
    ]);
    expect(append.status).toBe(200);
    const accepted = await append.json();
    expect(await duplicate.json()).toEqual(accepted);
    expect(accepted.data).toMatchObject({
      conversation_id: conversationId,
      parent_turn_hash: first.data.turn_hash,
      workspace_revision: 2,
    });
    expect(await findTurnsByConversation(setup.db, { conversationId })).toHaveLength(2);
    expect((await findWorkspaceDraft(setup.db, projectId, workspaceId))?.revision).toBe(2);
    expect((await send(projectId, { ...message, content: 'changed' })).status).toBe(409);
    expect((await send(projectId, { ...followup, content: 'changed' })).status).toBe(409);
  });

  it('rolls back conversation, source registration and receipt on a failed Turn insert and allows retry', async () => {
    const projectId = await fixture('rollback');
    await setup.sql.unsafe(
      "ALTER TABLE turns ADD CONSTRAINT test_turn_failure CHECK (content <> 'simulate failure')"
    );
    const message = { request_id: 'retry', content: 'simulate failure', if_revision: 1 };
    try {
      expect((await send(projectId, message)).status).toBe(500);
      expect(await findConversationsByProject(setup.db, { projectId })).toHaveLength(0);
      expect((await findWorkspaceDraft(setup.db, projectId, workspaceId))?.revision).toBe(1);
    } finally {
      await setup.sql.unsafe('ALTER TABLE turns DROP CONSTRAINT test_turn_failure');
    }
    expect((await send(projectId, message)).status).toBe(200);
    const stale = await send(projectId, { request_id: 'stale', if_revision: 1, content: 'stale' });
    expect(stale.status).toBe(409);
    expect((await stale.json()).error.details.reason).toBe('workspace_revision_mismatch');
    expect(await findConversationsByProject(setup.db, { projectId })).toHaveLength(1);
  });

  it('keeps a linked legacy chat across Workspace iterations and serializes distinct concurrent messages', async () => {
    const projectId = await fixture('iteration');
    const { conversationId } = await insertConversation(setup.db, { projectId });
    const draft = (await findWorkspaceDraft(setup.db, projectId, workspaceId))!;
    const linked = await updateDraft(
      setup.db,
      draft.id,
      {
        workspace_state: {
          ...draft.workspace_state,
          sourceBundle: [{ type: 'chat', conversationId }],
        },
      },
      draft.revision
    );
    const first = { request_id: 'legacy', conversation_id: conversationId, content: 'legacy' };
    const saved = await send(projectId, first);
    expect(saved.status).toBe(200);
    const previous = (await saved.json()).data;
    const next = await updateDraft(
      setup.db,
      draft.id,
      {
        workspace_state: {
          ...linked.workspace_state,
          sourceBundle: [],
        },
      },
      linked.revision
    );
    expect((await (await send(projectId, first)).json()).data).toEqual({
      ...previous,
      workspace_revision: next.revision,
    });
    // Use equal wall-clock times to exercise chain order independent of hash sorting.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(previous.created_at));
    try {
      const replies = await Promise.all(
        ['one', 'two', 'three'].map((content) =>
          send(projectId, { conversation_id: conversationId, request_id: content, content })
        )
      );
      expect(replies.map((response) => response.status)).toEqual([200, 200, 200]);
    } finally {
      vi.useRealTimers();
    }
    const chain = await findTurnsByConversation(setup.db, { conversationId, order: 'asc' });
    expect(chain.map((turn) => turn.parentTurnHash)).toEqual([
      null,
      ...chain.slice(0, -1).map((turn) => turn.turnHash),
    ]);
    expect(await findWorkspaceDraft(setup.db, projectId, workspaceId)).toEqual(next);
  });

  const remove = (id: string, workspace?: string, user?: string) =>
    app.request(
      `/v1/conversations/${id}${workspace ? `?workspace_id=${encodeURIComponent(workspace)}` : ''}`,
      {
        method: 'DELETE',
        headers: user ? { 'x-test-user': user } : undefined,
      }
    );

  it('rolls back the source cleanup on deletion failure, then removes only matching mutable references', async () => {
    const projectId = await fixture('atomic delete');
    const otherProjectId = await fixture('other delete');
    const first = await (await send(projectId, { request_id: 'first', content: 'A' })).json();
    const id = first.data.conversation_id;
    const legacyId = `chat:${id}`;
    const kept = [
      { type: 'document', id: 'keep', conversationId: id },
      { type: 'chat', id: legacyId, conversationId: 'other' },
    ];
    const setupWorkspace = (project: string, workspace: string, status: string) =>
      upsertWorkspaceDraft(setup.db, {
        project_id: project,
        workspace_id: workspace,
        title: 'Workspace',
        target_branch: workspace,
        workspace_state: {
          status,
          sourceBundle: [
            { type: 'chat', id: legacyId },
            ...kept,
            { type: 'chat', id: `older:${legacyId}`, conversationId: ' \t' },
            { type: 'chat', id },
          ],
        },
      });
    const legacy = await setupWorkspace(projectId, 'legacy', 'draft');
    const historical = await setupWorkspace(projectId, 'closed', 'committed');
    const foreign = await setupWorkspace(otherProjectId, 'legacy', 'draft');
    const before = await findWorkspaceDraft(setup.db, projectId, workspaceId);
    await setup.sql.unsafe(`CREATE FUNCTION test_refuse_delete() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'Simulated deletion failure'; END; $$;
      CREATE TRIGGER test_refuse_delete BEFORE DELETE ON conversations
      FOR EACH ROW EXECUTE FUNCTION test_refuse_delete();`);
    try {
      expect((await remove(id, workspaceId)).status).toBe(500);
      expect(await findWorkspaceDraft(setup.db, projectId, workspaceId)).toEqual(before);
      expect(await findWorkspaceDraft(setup.db, projectId, 'legacy')).toEqual(legacy);
    } finally {
      await setup.sql.unsafe(
        'DROP TRIGGER test_refuse_delete ON conversations; DROP FUNCTION test_refuse_delete();'
      );
    }
    const response = await remove(id, workspaceId);
    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual({
      deleted: true,
      conversation_id: id,
      previous_workspace_revision: 2,
      workspace_revision: 3,
    });
    expect(await findWorkspaceDraft(setup.db, projectId, workspaceId)).toMatchObject({
      revision: 3,
      workspace_state: { sourceBundle: [{ type: 'document', id: 'existing' }] },
    });
    expect(await findWorkspaceDraft(setup.db, projectId, 'legacy')).toMatchObject({
      revision: legacy.revision + 1,
      workspace_state: { sourceBundle: kept },
    });
    expect(await findWorkspaceDraft(setup.db, projectId, 'closed')).toEqual(historical);
    expect(await findWorkspaceDraft(setup.db, otherProjectId, 'legacy')).toEqual(foreign);
    expect((await remove(id, workspaceId)).status).toBe(404);
    expect((await findWorkspaceDraft(setup.db, projectId, workspaceId))?.revision).toBe(3);
  });

  it('serializes two deletions in the same Workspace without losing either source update', async () => {
    const projectId = await fixture('concurrent delete');
    const ids: string[] = [];
    for (const text of ['A', 'B']) {
      const response = await send(projectId, { request_id: text, content: text });
      ids.push((await response.json()).data.conversation_id);
    }
    const responses = await Promise.all(ids.map((id) => remove(id, workspaceId)));
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    const receipts = await Promise.all(responses.map((response) => response.json()));
    expect(
      receipts.map(({ data }) => [data.previous_workspace_revision, data.workspace_revision]).sort()
    ).toEqual([
      [3, 4],
      [4, 5],
    ]);
    expect(await findWorkspaceDraft(setup.db, projectId, workspaceId)).toMatchObject({
      revision: 5,
      workspace_state: { sourceBundle: [{ type: 'document', id: 'existing' }] },
    });
  });

  it('rejects mismatched projects, forged Workspace metadata and replays after permanent deletion', async () => {
    const projectId = await fixture('membership');
    const other = await fixture('other project');
    const first = { request_id: 'draft', content: 'first' };
    const { data } = await (await send(projectId, first)).json();
    const followup = {
      request_id: 'existing',
      conversation_id: data.conversation_id,
      content: 'second',
    };
    expect((await send(other, followup)).status).toBe(404);
    const unrelated = await insertConversation(setup.db, {
      projectId,
      metadata: { workspace_id: workspaceId },
    });
    expect(
      (await send(projectId, { ...followup, conversation_id: unrelated.conversationId })).status
    ).toBe(404);
    expect((await send(projectId, followup)).status).toBe(200);
    expect((await remove(data.conversation_id)).status).toBe(200);
    expect(
      (await findWorkspaceDraft(setup.db, projectId, workspaceId))?.workspace_state?.sourceBundle
    ).toEqual([{ type: 'document', id: 'existing' }]);
    expect((await send(projectId, first)).status).toBe(404);
    expect((await send(projectId, followup)).status).toBe(404);
  });

  it('checks the private Workspace owner even for another project editor', async () => {
    const projectId = await fixture('private', 'owner');
    await setup.sql.unsafe(
      `
      INSERT INTO namespace_memberships (membership_id, namespace_id, principal_kind, principal_id, role, status)
      SELECT 'test_chat_editor', namespace_id, 'human', 'editor', 'editor', 'active'
      FROM projects WHERE project_id = $1
    `,
      [projectId]
    );
    vi.stubEnv('AUTH_DISABLED', 'false');
    try {
      const message = { request_id: 'private', content: 'owner writes' };
      expect((await send(projectId, message, 'editor')).status).toBe(404);
      const result = await send(projectId, message, 'owner');
      expect(result.status).toBe(200);
      expect((await send(projectId, message, 'editor')).status).toBe(404);
      const conversationId = (await result.json()).data.conversation_id;
      const url = `/v1/projects/${projectId}/workspaces/${workspaceId}/source-chat/archive`;
      const archive = (user: string, archived?: boolean) =>
        app.request(url, {
          method: archived === undefined ? 'GET' : 'PUT',
          headers: { 'x-test-user': user, 'content-type': 'application/json' },
          body:
            archived === undefined
              ? undefined
              : JSON.stringify({ conversation_id: conversationId, archived }),
        });
      expect((await archive('editor')).status).toBe(404);
      expect((await archive('editor', true)).status).toBe(404);
      const initialTurns = await findTurnsByConversation(setup.db, { conversationId });
      for (const archived of [true, false, true]) {
        expect((await archive('owner', archived)).status).toBe(200);
        expect((await (await archive('owner')).json()).data).toEqual({
          conversation_ids: [conversationId],
          archived_ids: archived ? [conversationId] : [],
        });
        expect(await findTurnsByConversation(setup.db, { conversationId })).toEqual(initialTurns);
      }
      // Project deletion is allowed for an editor, but private Workspace metadata stays private.
      const deleted = await remove(conversationId, workspaceId, 'editor');
      expect(deleted.status).toBe(200);
      expect((await deleted.json()).data).toEqual({
        deleted: true,
        conversation_id: conversationId,
      });
      expect((await (await archive('owner')).json()).data).toEqual({
        conversation_ids: [],
        archived_ids: [],
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it('lists only this session owner’s chats across readable projects and keeps folder settings private', async () => {
    const first = await fixture('account-a', 'alice');
    const second = await fixture('account-b', 'alice');
    const other = await fixture('account-c', 'bob');
    vi.stubEnv('AUTH_DISABLED', 'false');
    try {
      const list = (user: string, query = '') =>
        app.request('/v1/me/workspace-chats' + query, { headers: { 'x-test-user': user } });
      const save = (user: string, revision = 0) =>
        app.request('/v1/me/workspace-chat-folders', {
          method: 'PUT',
          headers: { 'x-test-user': user, 'content-type': 'application/json' },
          body: JSON.stringify({
            user_id: user,
            revision,
            folders: [{ id: 'f', name: 'Private', pinned: true }],
            placements: {},
            removed: [],
          }),
        });
      for (const [project, user] of [
        [first, 'alice'],
        [second, 'alice'],
        [other, 'bob'],
      ] as const) {
        expect(
          (
            await send(
              project,
              { request_id: project, content: 'Hello ' + project, title: project },
              user
            )
          ).status
        ).toBe(200);
      }
      // Reproduce an older linked chat with no persisted thread and an unrelated project chat.
      await setup.sql`DELETE FROM workspace_chat_threads WHERE draft_id IN (SELECT id FROM drafts WHERE project_id=${second})`;
      await insertConversation(setup.db, { projectId: first, title: 'Not in a private workspace' });
      // A pending repository name must still allow opening the chat by project ID.
      await setup.sql`UPDATE repository_paths SET resolvable=false WHERE project_id=${second}`;
      expect((await list('')).status).toBe(403);
      const response = await list('alice');
      expect(response.status).toBe(200);
      const data = (await response.json()).data;
      expect(data.chats.map((item: { project_id: string }) => item.project_id).sort()).toEqual(
        [first, second].sort()
      );
      expect(data.chats[0]).toMatchObject({ workspace_id: workspaceId, branch: 'main' });
      expect(data.chats).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            project_id: first,
            canonical_path: expect.stringMatching(/^\/test-[a-f0-9]+\/account-a$/),
          }),
          expect.objectContaining({ project_id: second, canonical_path: null }),
        ])
      );
      const page = (await (await list('alice', '?limit=1')).json()).data;
      expect(page.has_more).toBe(true);
      expect(
        (await (await list('alice', '?limit=1&offset=1')).json()).data.chats[0].conversation_id
      ).not.toBe(page.chats[0].conversation_id);
      expect((await save('alice')).status).toBe(200);
      expect((await save('alice')).status).toBe(409);
      expect((await (await list('alice')).json()).data.preferences.folders[0].pinned).toBe(true);
      const bob = (await (await list('bob')).json()).data;
      expect(bob.preferences.folders).toEqual([]);
      expect(bob.chats.map((item: { project_id: string }) => item.project_id)).toEqual([other]);
      await setup.sql`UPDATE projects SET deleted_at=now() WHERE project_id=${first}`;
      expect((await (await list('alice')).json()).data.chats).toHaveLength(1);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
