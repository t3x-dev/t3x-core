import { createHash, randomBytes } from 'node:crypto';
import { createYOpsState } from '@t3x-dev/core';
import type { AnyDB, Conversation, Turn } from '@t3x-dev/storage';
import {
  changeSources,
  conversations,
  createApiKey,
  createMaterial,
  createUser,
  drafts,
  findProjectById,
  findTransitionCommitReceipt,
  getTransitionProposalMembership,
  getTransitionRefHead,
  insertBranch,
  insertConversation,
  insertPersonalNamespace,
  insertTurn,
  listConversationCommitReferences,
  migratePostgresStorage,
  namespaceMemberships,
  projects,
  saveMaterialFile,
  transitionProposalMemberships,
  withLocalIds,
} from '@t3x-dev/storage';
import type { ProjectRecords } from '@t3x-dev/storage/backup';
import { eq } from 'drizzle-orm';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readProjectFile, writeProjectFile } from '../lib/project-file';
import { commitRepositoryYOpsState } from '../lib/repository-state-transition';
import { ensureBuiltInYSchemaArtifacts } from '../lib/yschema-artifact-registry';
import { createTestRateLimitStore, setupTestDB } from './setup';

let db: AnyDB;
vi.mock('../lib/db', () => ({
  getDB: vi.fn(() => Promise.resolve(db)),
  closeDB: vi.fn(() => Promise.resolve()),
}));

import { createApp } from '../app';

const { app } = createApp({ skipLocalAuth: true, rateLimitStore: createTestRateLimitStore() });
const authDisabled = process.env.AUTH_DISABLED;
const PEOPLE = ['owner', 'editor', 'ana', 'ben'] as const;
type Person = (typeof PEOPLE)[number];
const users = {} as Record<Person, string>;
const PRIVATE = 'words only the editor may read';
const QUOTE = 'pack the blue bag';
const picture = randomBytes(3 * 1024 * 1024);
let sql: Awaited<ReturnType<typeof setupTestDB>>['sql'];
let connectionString: string;
let cleanup: () => Promise<void>;
let projectId: string;
let head: string;
let ownTalk: { conversation: Conversation; turn: Turn };
let file: Uint8Array;

const key = (who: Person) => `t3xk_transfer_${who}_0123456789abcdef`;
const call = (who: Person, method: string, path: string, body?: unknown) =>
  app.request(`/api/v1${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key(who)}`,
      ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined || body instanceof FormData ? body : JSON.stringify(body),
  });
async function read(who: Person, path: string) {
  const response = await call(who, 'GET', path);
  expect({ path, status: response.status }).toEqual({ path, status: 200 });
  return (await response.json()).data;
}
async function exported(who: Person, id = projectId) {
  const response = await call(who, 'GET', `/export/project?project_id=${id}`);
  expect(response.status).toBe(200);
  return new Uint8Array(await response.arrayBuffer());
}
async function imported(who: Person, bytes: Uint8Array, name?: string) {
  const form = new FormData();
  form.set('file', new File([new Uint8Array(bytes)], 'project.t3x'));
  if (name) form.set('name', name);
  const response = await call(who, 'POST', '/import/project', form);
  return { status: response.status, ...(await response.json()) };
}
/** The same file with one part changed, and everything that proves its content left alone. */
function changed(path: string, change: (text: string) => string) {
  const parts = unzipSync(file);
  return zipSync({ ...parts, [path]: strToU8(change(strFromU8(parts[path]!))) });
}

beforeAll(async () => {
  delete process.env.AUTH_DISABLED;
  ({ db, sql, connectionString, cleanup } = await setupTestDB());
  await ensureBuiltInYSchemaArtifacts(db);
  for (const who of PEOPLE) {
    users[who] = (await createUser(db, { email: `${who}@example.test`, name: who })).id;
    await createApiKey(db, {
      name: who,
      userId: users[who],
      keyValue: key(who),
      transitionScopes: ['transition:inspect'],
    });
    await insertPersonalNamespace(db, { slug: `transfer-${who}`, ownerUserId: users[who] });
  }
  const created = await call('owner', 'POST', '/projects', {
    name: 'Trip',
    metadata: { description: 'A trip to the sea' },
    template: { name: 't3x/care-checklist', version: '1.0.0', with_content: true },
  });
  expect(created.status).toBe(201);
  projectId = (await created.json()).data.project_id;
  const project = await findProjectById(db, projectId);
  await db.insert(namespaceMemberships).values({
    membershipId: 'nsm_transfer_editor',
    namespaceId: project!.namespaceId!,
    principalKind: 'human',
    principalId: users.editor,
    role: 'editor',
    status: 'active',
  });

  const talk = async (who: Person, content: string) => {
    const conversation = await insertConversation(db, {
      projectId,
      title: content,
      owner: { kind: 'human', id: users[who] },
    });
    const { conversationId } = conversation;
    await insertTurn(db, { projectId, conversationId, role: 'user', content: 'Hello' });
    const turn = await insertTurn(db, { projectId, conversationId, role: 'user', content });
    return { conversation, turn };
  };
  await talk('editor', PRIVATE);
  ownTalk = await talk('owner', QUOTE);
  const material = await createMaterial(db, {
    project_id: projectId,
    source_type: 'document',
    title: 'Packing list',
    filename: 'packing.pdf',
    content_text: QUOTE,
    content_hash: 'packing',
  });
  await saveMaterialFile(db, material.id, { bytes: picture });
  head = (await getTransitionRefHead(db, { projectId, refName: 'main' })).head!;
  const receipt = await findTransitionCommitReceipt(db, projectId, head);
  const proposal = await getTransitionProposalMembership(db, projectId, receipt!.transitionId);
  await db.insert(changeSources).values({
    projectId,
    workspaceId: proposal!.workspaceId,
    actionId: 'copy:content',
    quote: QUOTE,
    materialId: material.id,
    quoteCheck: 'found',
    confirmedBy: `user:${users.editor}`,
    confirmedAt: new Date(),
  });
  // A second version, by another member, on a branch of its own.
  await insertBranch(db, { projectId, name: 'winter', parentBranch: 'main' });
  await commitRepositoryYOpsState({
    db,
    projectId,
    refName: 'winter',
    expectedHead: head,
    target: createYOpsState({ care_checklist: { items: [{ name: 'Warm socks' }] } }),
    actor: { kind: 'human', id: `user:${users.editor}` },
    policyBindingSource: 'server-selected',
    intent: 'Prepare for winter',
    evidence: [
      {
        resource: {
          uri: `t3x://projects/${projectId}/conversations/${ownTalk.conversation.conversationId}/turns/${encodeURIComponent(ownTalk.turn.turnHash)}`,
          mediaType: 'text/plain;charset=utf-8',
          digest: `sha256:${createHash('sha256').update(QUOTE).digest('hex')}`,
        },
        locator: { scheme: 't3x.text-quote/v1', value: { quote: QUOTE } },
      },
    ],
  });
  file = await exported('owner');
}, 60_000);

afterAll(async () => {
  if (authDisabled === undefined) delete process.env.AUTH_DISABLED;
  else process.env.AUTH_DISABLED = authDisabled;
  await cleanup();
});

/** What a person sees of a project: its values, history, approvals, sources and lasting links. */
async function seen(who: Person, id: string) {
  const project = await read(who, `/projects/${id}`);
  const { commits } = await read(who, `/projects/${id}/commits`);
  const { branches } = await read(who, `/branches?project_id=${id}`);
  const entry = await read(who, `/projects/${id}/file?path=care_checklist/items&commit=1`);
  return {
    about: [project.name, project.metadata, project.repository_profile],
    commits: commits.map((commit: Record<string, unknown>) => [
      commit.id,
      commit.address_number,
      commit.branch,
      commit.recordedAt,
      commit.message,
      commit.content,
    ]),
    branches: branches
      .map((branch: Record<string, unknown>) => [branch.name, branch.head_commit_hash])
      .sort(),
    entry,
  };
}

describe('moving a project between two T3X installations', () => {
  it('brings the same versions, values and lasting links to a new private project', async () => {
    const { status, data, error } = await imported('ana', file);
    expect({ status, error }).toEqual({ status: 201, error: undefined });
    expect(data).toMatchObject({
      name: 'Trip',
      canonical_path: '/transfer-ana/Trip',
      versions: 2,
      branches: 2,
      conversations: 1,
      files: 1,
      conversations_left_out: 1,
    });
    expect(data.project_id).not.toBe(projectId);
    expect(await seen('ana', data.project_id)).toEqual(await seen('owner', projectId));
    const project = await findProjectById(db, data.project_id);
    expect(project).toMatchObject({ visibility: 'private', ownerId: users.ana });
    // Nobody who had access to the old project has access to the new one.
    for (const who of ['owner', 'editor', 'ben'] as const)
      expect((await call(who, 'GET', `/projects/${data.project_id}`)).status).not.toBe(200);
  });

  it('keeps approvals as history, under a name that is not an account here', async () => {
    const { data } = await imported('ana', file, 'Approvals');
    const { commits } = await read('ana', `/projects/${data.project_id}/commits?branch=main`);
    const [commit] = commits;
    expect(commit.decided_by).toEqual({ kind: 'human', id: 'imported:owner' });
    expect(commit.committed_by).toEqual({ kind: 'human', id: 'imported:owner' });
    const changes = await read(
      'ana',
      `/projects/${data.project_id}/commits/${encodeURIComponent(head)}/changes`
    );
    const [change] = changes.actions;
    expect(change.action.reportedSource).toMatchObject({
      quote: QUOTE,
      confirmation: { actorId: 'imported:editor' },
    });
  });

  it('holds only the conversations of the person who exports', async () => {
    const parts = Object.values(unzipSync(file)).map((bytes) => strFromU8(bytes));
    expect(parts.join('')).not.toContain(PRIVATE);
    expect(parts.join('')).toContain(QUOTE);
    const theirs = Object.values(unzipSync(await exported('editor'))).map((b) => strFromU8(b));
    expect(theirs.join('')).toContain(PRIVATE);
    // A version keeps the words it quotes. The conversation around them stays with its author.
    expect(theirs.join('')).not.toContain(
      `"conversationId":"${ownTalk.conversation.conversationId}"`
    );
    expect((await call('ana', 'GET', `/export/project?project_id=${projectId}`)).status).toBe(403);
  });

  it('gives conversations and files new ids, owned by the importer', async () => {
    const { data } = await imported('ana', file, 'Sources');
    const id = data.project_id;
    const [conversation] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.projectId, id));
    expect(conversation).toMatchObject({ title: QUOTE, ownerPrincipalId: users.ana });
    const { hash, uri } = await withLocalIds(db, id, {
      hash: ownTalk.turn.turnHash,
      uri: `t3x://projects/${projectId}/conversations/${ownTalk.conversation.conversationId}/turns/${encodeURIComponent(ownTalk.turn.turnHash)}`,
    });
    expect(uri).toBe(
      `t3x://projects/${id}/conversations/${conversation!.conversationId}/turns/${encodeURIComponent(hash)}`
    );
    const turn = await read('ana', `/turns/${encodeURIComponent(hash)}`);
    expect(turn).toMatchObject({ content: QUOTE, project_id: id });
    expect((await call('owner', 'GET', `/turns/${encodeURIComponent(hash)}`)).status).toBe(404);
    const again = unzipSync(await exported('ana', id));
    const saved = strFromU8(again['source/evidence.ndjson']!)
      .split('\n')
      .filter((line) => line.includes('"record":"material_file"'))
      .map((line) => Buffer.from(JSON.parse(line).data, 'base64'));
    expect(Buffer.concat(saved).equals(picture)).toBe(true);
  });

  it('lets two people import one file without learning about each other', async () => {
    const [ana, ben] = [await imported('ana', file, 'Twice'), await imported('ben', file, 'Twice')];
    expect([ana.status, ben.status]).toEqual([201, 201]);
    expect(ana.data.project_id).not.toBe(ben.data.project_id);
    const { project_id: _ana, canonical_path: _a, ...one } = ana.data;
    const { project_id: _ben, canonical_path: _b, ...other } = ben.data;
    expect(one).toEqual(other);
    // The version exists in several projects, and Ben can open one of them.
    const version = await call('ben', 'GET', `/commits/${encodeURIComponent(head)}/relations`);
    expect(version.status).toBe(200);
    expect(JSON.stringify(await version.json())).not.toContain(ana.data.project_id);
    // The project the file came from is untouched.
    expect((await seen('owner', projectId)).commits).toHaveLength(2);
  });

  it('can be exported and imported again, and worked on', async () => {
    const first = await imported('ana', file, 'First-stop');
    const again = await imported('ben', await exported('ana', first.data.project_id), 'Next-stop');
    expect(again.status).toBe(201);
    const id = again.data.project_id;
    expect((await seen('ben', id)).commits).toEqual((await seen('owner', projectId)).commits);
    const branch = await call('ben', 'POST', '/branches', {
      project_id: id,
      name: 'next',
      parent_branch: 'main',
    });
    expect({ status: branch.status, body: await branch.json() }).toMatchObject({ status: 201 });
  });

  it('refuses a file that was changed or cut, and saves nothing of it', async () => {
    const before = [await db.$count(projects), await db.$count(transitionProposalMemberships)];
    const parts = unzipSync(file);
    const { 'outputs/artifacts.ndjson': _left, ...cut } = parts;
    for (const bytes of [
      strToU8('not a file'),
      file.subarray(0, file.length / 2),
      zipSync(cut),
      zipSync({ ...parts, '../evil': strToU8('x') }),
      changed('governance/evidence.ndjson', (text) => text.replace('"owner"', '"Chris"')),
      changed('manifest.json', (text) => text.replace('Trip', 'Trap')),
    ]) {
      const { status, error } = await imported('ana', bytes);
      expect({ status, code: error?.code }).toEqual({ status: 400, code: 'INVALID_REQUEST' });
      expect(error.message).toMatch(/^This (is not a T3X project file|file is damaged)/);
    }
    expect([await db.$count(projects), await db.$count(transitionProposalMemberships)]).toEqual(
      before
    );
  });

  it('refuses a well-made file whose records do not fit together', async () => {
    const { about, records } = await readProjectFile(file);
    const pack = (change: Partial<ProjectRecords>) =>
      writeProjectFile({
        projectId,
        coreSchemaVersion: 1,
        about,
        records: { ...records, ...change },
      });
    const before = await db.$count(projects);
    const [decision, ...decisions] = records.decisions;
    for (const change of [
      // Someone else is said to have approved it.
      { decisions: [{ ...decision!, actorId: `user:${users.ben}` }, ...decisions] },
      { changeSources: [{ ...records.changeSources[0]!, materialId: 'mat_elsewhere' }] },
      { turns: records.turns.slice(1) },
    ]) {
      const { status, error } = await imported('ana', await pack(change), 'Forged');
      expect({ status, code: error?.code }).toEqual({ status: 400, code: 'INVALID_REQUEST' });
    }
    await expect(pack({ versions: records.versions.slice(1) })).rejects.toThrow(
      'could not be packed'
    );
    expect(await db.$count(projects)).toBe(before);
    // A name in the file is only a name, even when it is the id of an account here.
    const claimed = decisions.map((item) => ({ ...item, decidedBy: `user:${users.ben}` }));
    const { data } = await imported(
      'ana',
      await pack({ decisions: [decision!, ...claimed] }),
      'Name'
    );
    const { commits } = await read('ana', `/projects/${data.project_id}/commits`);
    for (const commit of commits) expect(commit.decided_by.id).toMatch(/^imported:/);
  });

  it('starts again on a database that holds one approval in several projects', async () => {
    const ana = await imported('ana', file, 'Restart');
    const ben = await imported('ben', file, 'Restart');
    const id = ana.data.project_id;
    const before = await seen('ana', id);
    // An older database, from before projects could share an approval, has the narrower key.
    await sql.unsafe('UPDATE _schema_version SET version = 106');
    for (let start = 0; start < 2; start++) await migratePostgresStorage({ connectionString });
    expect(await seen('ana', id)).toEqual(before);
    expect((await seen('ben', ben.data.project_id)).commits).toEqual(before.commits);
  });

  it('shows which versions quote an imported conversation', async () => {
    const { data } = await imported('ana', file, 'Quotes');
    const id = data.project_id;
    const own = await listConversationCommitReferences(
      db,
      projectId,
      ownTalk.conversation.conversationId
    );
    const [local] = await db.select().from(conversations).where(eq(conversations.projectId, id));
    const here = await listConversationCommitReferences(db, id, local!.conversationId);
    expect(own.length).toBeGreaterThan(0);
    expect(here.map((entry) => entry.commitDigest)).toEqual(own.map((entry) => entry.commitDigest));
    expect(JSON.stringify(here)).not.toContain(projectId);
  });

  it('leaves drafts and access behind', async () => {
    const { data } = await imported('ana', file, 'Left-behind');
    expect(await db.$count(drafts, eq(drafts.projectId, data.project_id))).toBe(0);
    const text = Object.values(unzipSync(file))
      .map((bytes) => strFromU8(bytes))
      .join('');
    for (const secret of [key('owner'), 'key_hash', '@example.test', 'nsm_transfer_editor'])
      expect(text).not.toContain(secret);
  });
});
