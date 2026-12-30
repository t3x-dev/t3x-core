import { readFileSync } from 'node:fs';
import type { AnyDB, Conversation, Turn } from '@t3x-dev/storage';
import {
  createApiKey,
  createUser,
  findProjectById,
  insertConversation,
  insertProject,
  insertSourceTextRevision,
  insertTurn,
  namespaceMemberships,
  projects,
} from '@t3x-dev/storage';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createTestRateLimitStore, setupTestDB } from './setup';

let db: AnyDB;
vi.mock('../lib/db', () => ({
  getDB: vi.fn(() => Promise.resolve(db)),
  closeDB: vi.fn(() => Promise.resolve()),
}));

import { createApp } from '../app';

const WORDS = 'words only their author may read';
const { app } = createApp({ skipLocalAuth: true, rateLimitStore: createTestRateLimitStore() });
const authDisabled = process.env.AUTH_DISABLED;
let cleanup: () => Promise<void>;
let projectId: string;
let conversation: Conversation;
let turn: Turn;
let revisionId: string;
const keys = { author: '', editor: '', outsider: '' };
const userIds = { ...keys };

function call(who: keyof typeof keys, method: string, path: string, body?: unknown) {
  return app.request(`/api${path}`, {
    method,
    headers: { Authorization: `Bearer ${keys[who]}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeAll(async () => {
  delete process.env.AUTH_DISABLED;
  ({ db, cleanup } = await setupTestDB());
  for (const who of ['author', 'editor', 'outsider'] as const) {
    userIds[who] = (await createUser(db, { email: `${who}@example.test`, name: who })).id;
    keys[who] = `t3xk_private_${who}_0123456789abcdef`;
    await createApiKey(db, { name: who, userId: userIds[who], keyValue: keys[who] });
  }
  ({ projectId } = await insertProject(db, { name: 'Shared', ownerId: userIds.author }));
  const project = await findProjectById(db, projectId);
  await db.insert(namespaceMemberships).values({
    membershipId: 'nsm_private_editor',
    namespaceId: project!.namespaceId!,
    principalKind: 'human',
    principalId: userIds.editor,
    role: 'editor',
    status: 'active',
  });
  conversation = await insertConversation(db, {
    projectId,
    title: WORDS,
    owner: { kind: 'human', id: userIds.author },
  });
  const { conversationId } = conversation;
  turn = await insertTurn(db, { projectId, conversationId, role: 'user', content: WORDS });
  revisionId = (
    await insertSourceTextRevision(db, {
      projectId,
      conversationId,
      turnHash: turn.turnHash,
      turnRole: 'user',
      action: 'replace',
      startChar: 0,
      endChar: 5,
      selectedText: 'words',
      replacementText: 'text',
      baseContent: WORDS,
      content: WORDS.replace('words', 'text'),
      spans: [],
      baseContentHash: 'hash',
    } as never)
  ).id;
});

afterAll(async () => {
  if (authDisabled === undefined) delete process.env.AUTH_DISABLED;
  else process.env.AUTH_DISABLED = authDisabled;
  await cleanup();
});

/** Every address that reads, asked for this conversation in each way an id can be passed. */
async function readsThatShowTheWords(who: keyof typeof keys) {
  const policy = JSON.parse(
    readFileSync(new URL('../../route-policy.json', import.meta.url), 'utf8')
  ) as { routes: { method: string; path: string }[] };
  const { conversationId } = conversation;
  const named: Record<string, string> = {
    projectId,
    conversationId,
    conversation_id: conversationId,
    hash: turn.turnHash,
    turnHash: turn.turnHash,
  };
  const found = new Set<string>();
  for (const { method, path } of policy.routes) {
    if (method !== 'GET' || path === '/ws') continue;
    for (const id of [conversationId, projectId]) {
      const address = path.replace(/\{(\w+)\}|:(\w+)/g, (_, a, b) =>
        encodeURIComponent(named[a ?? b] ?? id)
      );
      for (const query of [
        '',
        `?project_id=${projectId}`,
        `?conversation_id=${conversationId}`,
        `?project_id=${projectId}&conversation_id=${conversationId}`,
      ]) {
        const response = await call(who, 'GET', address + query);
        if ((await response.text()).includes(WORDS)) found.add(path);
      }
    }
  }
  return [...found].sort();
}

it('shows a conversation at no address to another member, and at every one to its author', async () => {
  expect(await readsThatShowTheWords('editor')).toEqual([]);
  expect(await readsThatShowTheWords('author')).toEqual([
    '/v1/conversations',
    '/v1/conversations/{id}',
    '/v1/export/cfpack',
    '/v1/export/ledger',
    '/v1/projects/{projectId}/sources/conversations/{conversationId}',
    '/v1/source-text-revisions',
    '/v1/turns',
    '/v1/turns/{hash}',
    '/v1/turns/{hash}/chain',
    '/v1/turns/{hash}/context',
  ]);
}, 60_000);

it('lets no other member change it, or use it in work of their own', async () => {
  const id = conversation.conversationId;
  const hash = turn.turnHash;
  const workspace = `/v1/projects/${projectId}/workspaces/ws_editor`;
  const requests: [string, string, unknown?][] = [
    ['PUT', `/v1/conversations/${id}`, { title: 'Mine' }],
    ['PATCH', `/v1/conversations/${id}/rename`, { alias: 'mine' }],
    ['DELETE', `/v1/conversations/${id}`],
    ['PATCH', `/v1/source-text-revisions/${revisionId}`, { status: 'saved' }],
    [
      'POST',
      '/v1/turns',
      { project_id: projectId, conversation_id: id, role: 'user', content: 'x' },
    ],
    [
      'POST',
      '/v1/turns',
      { project_id: projectId, conversation_id: ` ${id}`, role: 'user', content: 'x' },
    ],
    ['POST', `/v1/projects/${projectId}/pins`, { type: 'conversation', ref_id: id }],
    ['POST', `/v1/projects/${projectId}/pins`, { type: 'conversation_turn', ref_id: hash }],
    [
      'POST',
      `${workspace}/extraction-proposals`,
      { source: { type: 'conversation', id, turn_hashes: [hash] } },
    ],
    [
      'POST',
      `/v1/projects/${projectId}/proposal-generations`,
      { request_id: 'r', workspace_id: 'ws_editor', instruction: 'x', source_turn_hashes: [hash] },
    ],
  ];
  for (const [method, path, body] of requests) {
    const response = await call('editor', method, path, body);
    const { error } = (await response.json()) as { error?: { message: string } };
    expect([method, path, response.status, error?.message]).toEqual([
      method,
      path,
      404,
      expect.stringMatching(/^(Conversation|Source text revision) not found/),
    ]);
  }
  expect((await call('author', 'GET', `/v1/turns?conversation_id=${id}`)).status).toBe(200);
  expect(await (await call('author', 'GET', `/v1/conversations/${id}`)).json()).toMatchObject({
    data: { title: WORDS, alias: null },
  });
});

it('lets members read a shared conversation from its link, and nothing more', async () => {
  const id = conversation.conversationId;
  const path = `/v1/conversations/${id}`;
  const page = `/v1/projects/${projectId}/sources/conversations/${id}`;
  const share = (visibility: string) => call('author', 'PUT', path, { visibility });
  const lists = async (who: keyof typeof keys) =>
    (await (await call(who, 'GET', `/v1/conversations?project_id=${projectId}`)).text()).includes(
      WORDS
    );
  // Anybody can guess a link. Only the owner can make it work.
  expect((await call('editor', 'PUT', path, { visibility: 'project' })).status).toBe(404);
  expect(await (await share('project')).json()).toMatchObject({ data: { visibility: 'project' } });
  try {
    for (const address of [path, page, `/v1/turns?conversation_id=${id}`]) {
      const response = await call('editor', 'GET', address);
      expect([address, response.status]).toEqual([address, 200]);
      expect(await response.text()).toContain(WORDS);
      expect((await call('outsider', 'GET', address)).status).not.toBe(200);
      expect((await app.request(`/api${address}`)).status).not.toBe(200);
    }
    expect(await lists('author')).toBe(true);
    expect(await lists('editor')).toBe(false);
    const message = { project_id: projectId, conversation_id: id, role: 'user', content: 'x' };
    expect((await call('editor', 'POST', '/v1/turns', message)).status).toBe(404);
    expect((await call('editor', 'PUT', path, { visibility: 'private' })).status).toBe(404);
    expect((await call('editor', 'DELETE', path)).status).toBe(404);

    // Showing the project to everybody does not show its conversations.
    await db.update(projects).set({ visibility: 'public' });
    expect(await readsThatShowTheWords('outsider')).toEqual([]);
    expect((await app.request(`/api${path}`)).status).not.toBe(200);
  } finally {
    await db.update(projects).set({ visibility: 'private' });
    expect((await share('private')).status).toBe(200);
  }
  expect((await call('editor', 'GET', path)).status).toBe(404);
  expect((await call('editor', 'GET', page)).status).toBe(404);
}, 60_000);

it('gives a new conversation to the person who starts it', async () => {
  const created = await call('editor', 'POST', '/v1/conversations', {
    project_id: projectId,
    title: 'Started by the editor',
  });
  const { data } = (await created.json()) as { data: { conversation_id: string } };
  const path = `/v1/conversations/${data.conversation_id}`;
  expect((await call('editor', 'GET', path)).status).toBe(200);
  // Owning the project does not open it either.
  expect((await call('author', 'GET', path)).status).toBe(404);
});

it('shows a conversation without a known author to nobody who signs in', async () => {
  const old = await insertConversation(db, { projectId, title: 'Old' });
  const path = `/v1/conversations/${old.conversationId}`;
  expect((await call('author', 'GET', path)).status).toBe(404);
  expect(
    await (await call('author', 'GET', `/v1/conversations?project_id=${projectId}`)).text()
  ).not.toContain('Old');
  process.env.AUTH_DISABLED = 'true';
  try {
    expect((await app.request(`/api${path}`)).status).toBe(200);
  } finally {
    delete process.env.AUTH_DISABLED;
  }
});
