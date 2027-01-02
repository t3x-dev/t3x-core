import { createHash, randomBytes } from 'node:crypto';
import { createYOpsState } from '@t3x-dev/core';
import type { AnyDB, Conversation, Turn } from '@t3x-dev/storage';
import {
  branches,
  changeSources,
  conversations,
  createApiKey,
  createMaterial,
  createUser,
  drafts,
  findProjectById,
  findRequestNotes,
  findTransitionCommitReceipt,
  findWrittenFieldOrder,
  findYSchemaCompositionSnapshot,
  getTransitionProposalMembership,
  getTransitionRefHead,
  insertBranch,
  insertConversation,
  insertDraftMoves,
  insertPersonalNamespace,
  insertTurn,
  keepRequestNotes,
  listConversationCommitReferences,
  listDraftMoves,
  materials,
  migratePostgresStorage,
  namespaceMemberships,
  projects,
  saveMaterialFile,
  saveWrittenFieldOrder,
  saveYSchemaCompositionSnapshot,
  transitionDecisionAuthorizations,
  transitionProposalMemberships,
  turns,
  updateConversation,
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
const NOTE = {
  actionId: 'copy:content',
  digest: `sha256:${'a'.repeat(64)}`,
  note: '{"b":1,"a":2}',
};
const MOVES = [{ from: ['care', 'a.yaml'], to: ['care', 'plans', 'a.yaml'] }];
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
      transitionScopes: [
        'transition:inspect',
        'transition:decide:accept',
        'transition:commit:create',
        'transition:ref:advance',
      ],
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
  // Sharing lets members read a conversation here. It does not hand them a copy to take away.
  const shared = [await talk('editor', PRIVATE), await talk('owner', QUOTE)] as const;
  for (const { conversation } of shared)
    await updateConversation(db, conversation.conversationId, { visibility: 'project' });
  ownTalk = shared[1];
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
  await insertDraftMoves(
    db,
    { projectId, workspaceId: proposal!.workspaceId, actionId: 'copy:content' },
    MOVES
  );
  await keepRequestNotes(db, { projectId, workspaceId: proposal!.workspaceId }, [NOTE]);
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

  it('takes along the order names were written in, and adds only new names to a copy', async () => {
    const local = (await imported('ana', file, 'Order')).data.project_id as string;
    await saveWrittenFieldOrder(db, local, [['b', [['y'], ['x']]], ['a']]);
    const bytes = await exported('ana', local);
    const { data } = await imported('ana', bytes, 'Order-copy');
    expect(await findWrittenFieldOrder(db, data.project_id)).toEqual([
      ['b', [['y'], ['x']]],
      ['a'],
    ]);

    await saveWrittenFieldOrder(db, data.project_id, [['a'], ['b', [['x']]]]);
    const form = new FormData();
    form.set('file', new File([bytes], 'project.t3x'));
    expect((await call('ana', 'POST', `/projects/${data.project_id}/import`, form)).status).toBe(
      200
    );
    expect(await findWrittenFieldOrder(db, data.project_id)).toEqual([
      ['a'],
      ['b', [['x'], ['y']]],
    ]);
  });

  it('keeps approvals as history, under a name that is not an account here', async () => {
    const { data } = await imported('ana', file, 'Approvals');
    const { commits } = await read('ana', `/projects/${data.project_id}/commits?branch=main`);
    const [commit] = commits;
    expect(commit.decided_by).toEqual({ kind: 'human', id: 'imported:owner' });
    expect(commit.committed_by).toEqual({ kind: 'human', id: 'imported:owner' });
    // Readable as history, and not an approval that a commit here can rest on.
    await read(
      'ana',
      `/projects/${data.project_id}/commits/${encodeURIComponent(head)}/transition-view?ref=main`
    );
    expect(
      await db.$count(
        transitionDecisionAuthorizations,
        eq(transitionDecisionAuthorizations.projectId, data.project_id)
      )
    ).toBe(0);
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

  it('keeps what each committed edit moved', async () => {
    const { data } = await imported('ana', file, 'Moves');
    const receipt = await findTransitionCommitReceipt(db, data.project_id, head);
    const proposal = await getTransitionProposalMembership(
      db,
      data.project_id,
      receipt!.transitionId
    );
    const saved = await listDraftMoves(db, {
      projectId: data.project_id,
      workspaceId: proposal!.workspaceId,
    });
    expect([...saved]).toEqual([['copy:content', MOVES]]);
  });

  it('carries the words behind a commit without changing a byte', async () => {
    const { data } = await imported('ana', file, 'Words');
    expect(await findRequestNotes(db, data.project_id, [NOTE.digest])).toEqual([NOTE]);
  });

  it('carries who removed the words and when, and never the words', async () => {
    const { about, records } = await readProjectFile(file);
    const [kept] = records.requestNotes;
    const pack = (change: object) =>
      writeProjectFile({
        projectId,
        coreSchemaVersion: 1,
        about,
        records: { ...records, requestNotes: [{ ...kept!, ...change }] },
      });
    const removal = { note: null, removedBy: 'editor', removedAt: '2027-01-02T00:00:00.000Z' };
    const first = (await imported('ana', await pack(removal), 'Removed')).data.project_id;
    const again = (await imported('ana', await exported('ana', first), 'Removed-again')).data;
    for (const id of [first, again.project_id])
      expect(await findRequestNotes(db, id, [NOTE.digest])).toEqual([
        {
          ...NOTE,
          note: null,
          removal: { actorId: 'imported:editor', removedAt: removal.removedAt },
        },
      ]);
    await expect(pack({ note: null })).rejects.toThrow('could not be packed');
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
    expect(conversation).toMatchObject({
      title: QUOTE,
      ownerPrincipalId: users.ana,
      visibility: 'private',
    });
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
    const share = await call('ben', 'POST', '/share', { entity_type: 'commit', entity_id: head });
    expect(share.status).toBe(201);
    expect(JSON.stringify(await share.json())).not.toContain(ana.data.project_id);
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

describe('bringing newer versions into a project that is already there', () => {
  const add = async (who: Person, id: string, bytes: Uint8Array) => {
    const form = new FormData();
    form.set('file', new File([new Uint8Array(bytes)], 'project.t3x'));
    const response = await call(who, 'POST', `/projects/${id}/import`, form);
    return { status: response.status, ...(await response.json()) };
  };
  const headOf = async (id: string, refName = 'main') =>
    (await getTransitionRefHead(db, { projectId: id, refName })).head;
  const commit = async (id: string, who: Person, word: string, refName = 'main') =>
    (
      await commitRepositoryYOpsState({
        db,
        projectId: id,
        refName,
        expectedHead: await headOf(id, refName),
        target: createYOpsState({ care_checklist: { items: [{ name: word }] } }),
        actor: { kind: 'human', id: `user:${users[who]}` },
        policyBindingSource: 'server-selected',
        intent: word,
      })
    ).commitDigest;
  const fresh = async (who: Person, name: string) =>
    (await imported(who, file, name)).data.project_id as string;

  it('moves a branch forward, and brings nothing twice', async () => {
    const [local, online] = [await fresh('ana', 'Local'), await fresh('ana', 'Online')];
    const newest = await commit(local, 'ana', 'Sun cream');
    const newer = await exported('ana', local);
    const first = await add('ana', online, newer);
    expect(first).toMatchObject({
      status: 200,
      data: { versions: 1, conversations: 0, files: 0 },
    });
    expect(first.data.branches).toEqual([
      { name: 'main', outcome: 'moved', kept_as: 'main', head: newest },
      expect.objectContaining({ name: 'winter', outcome: 'unchanged' }),
    ]);
    expect(await headOf(online)).toBe(newest);
    expect((await seen('ana', online)).commits).toEqual((await seen('ana', local)).commits);
    expect(await db.$count(materials, eq(materials.projectId, online))).toBe(1);

    const again = await add('ana', online, newer);
    expect(again.data).toMatchObject({ versions: 0, conversations: 0, files: 0 });
    for (const branch of again.data.branches) expect(branch.outcome).toBe('unchanged');
    // An older file changes nothing either.
    await add('ana', online, file);
    expect(await headOf(online)).toBe(newest);
  });

  it('keeps two schemas that got the same number on both sides', async () => {
    const copy = await fresh('owner', 'Schemas');
    const save = (id: string, letter: string) => ({
      snapshot_id: `yscs_${id}_${letter}`,
      project_id: id,
      composition_id: 'composition:numbers',
      composition_revision: 2,
      composition_hash: `sha256:${letter.repeat(64)}`,
      compiled_schema_hash: `sha256:${letter.repeat(63)}0`,
      compiler_version: 'test',
      // What is kept beside a Schema, such as the order of its fields, goes along whole.
      manifest_json: { rootKey: letter, fieldOrder: [[letter, [['where'], ['days']]]] },
      schema_json: { name: letter, version: 'r2', nodes: {} },
      render_plan_json: [],
      origins_json: {},
    });
    const here = save(projectId, 'a');
    const there = save(copy, 'b');
    await saveYSchemaCompositionSnapshot(db, here);
    await saveYSchemaCompositionSnapshot(db, there);
    expect((await add('owner', projectId, await exported('owner', copy))).status).toBe(200);
    for (const { snapshot_id: _id, schema_json: schema, ...link } of [here, there])
      expect(
        await findYSchemaCompositionSnapshot(db, { ...link, project_id: projectId })
      ).toMatchObject({ schemaJson: schema, manifestJson: link.manifest_json });
  });

  it('goes there and back, with the same conversation and source each time', async () => {
    const online = await fresh('owner', 'Round');
    await commit(online, 'owner', 'Beach ball');
    const back = await add('owner', projectId, await exported('owner', online));
    expect(back).toMatchObject({ status: 200, data: { versions: 1, conversations: 0, files: 0 } });
    expect(await headOf(projectId)).toBe(await headOf(online));
    // Sources of the first version still point at the original conversation.
    expect(await withLocalIds(db, projectId, ownTalk.turn.turnHash)).toBe(ownTalk.turn.turnHash);

    const next = await insertTurn(db, {
      projectId,
      conversationId: ownTalk.conversation.conversationId,
      parentTurnHash: ownTalk.turn.turnHash,
      role: 'user',
      content: 'One more thing',
    });
    await add('owner', online, await exported('owner', projectId));
    const talks = await db.select().from(conversations).where(eq(conversations.projectId, online));
    expect(talks).toHaveLength(1);
    expect(await db.$count(turns, eq(turns.projectId, online))).toBe(3);
    const localTurn = await withLocalIds(db, online, next.turnHash);
    expect(localTurn).not.toBe(next.turnHash);
    // A third T3X still understands the ids of the first one.
    const third = await imported('ana', await exported('owner', online), 'Third');
    const known = await withLocalIds(db, third.data.project_id, [projectId, next.turnHash]);
    expect(known[0]).toBe(third.data.project_id);
    expect(known[1]).not.toBe(next.turnHash);
  });

  it('keeps both sides apart when both have moved on', async () => {
    const [local, online] = [await fresh('ana', 'Mine'), await fresh('ana', 'Theirs')];
    const theirs = await commit(online, 'ana', 'Tent');
    const mine = await commit(local, 'ana', 'Boat');
    const newer = await exported('ana', local);
    const { data } = await add('ana', online, newer);
    expect(data.branches[0]).toEqual({
      name: 'main',
      outcome: 'apart',
      kept_as: 'main-imported',
      head: mine,
    });
    expect(await headOf(online)).toBe(theirs);
    expect(await headOf(online, 'main-imported')).toBe(mine);
    const numbers = (await seen('ana', online)).commits.map((entry: unknown[]) => entry[1]);
    expect(numbers.map(Number).sort()).toEqual([1, 2, 3, 4]);
    // The same file again reuses that branch.
    expect((await add('ana', online, newer)).data.branches[0].kept_as).toBe('main-imported');
    expect(await db.$count(branches, eq(branches.projectId, online))).toBe(3);
    const compared = await call(
      'ana',
      'GET',
      `/projects/${online}/pull-requests/compare?base=main`
    );
    expect(compared.status).toBe(200);
    expect(JSON.stringify(await compared.json())).toContain('"main-imported"');
  });

  it('never moves a branch that needs an approval, and never for an app', async () => {
    const [local, online] = [await fresh('ana', 'Edited'), await fresh('ana', 'Ruled')];
    const before = await headOf(online);
    await commit(local, 'ana', 'Kite');
    const newer = await exported('ana', local);
    await createApiKey(db, {
      name: 'app',
      userId: users.ana,
      projectId: online,
      principalKind: 'agent',
      keyValue: 't3xk_transfer_app_0123456789abcdef',
      transitionScopes: ['transition:inspect'],
    });
    const form = new FormData();
    form.set('file', new File([new Uint8Array(newer)], 'project.t3x'));
    const app1 = await app.request(`/api/v1/projects/${online}/import`, {
      method: 'POST',
      headers: { Authorization: 'Bearer t3xk_transfer_app_0123456789abcdef' },
      body: form,
    });
    expect(app1.status).toBe(200);
    expect((await app1.json()).data.branches[0]).toMatchObject({ outcome: 'apart' });
    expect(await headOf(online)).toBe(before);
    const rule = await call('ana', 'PUT', '/branches/rules', {
      project_id: online,
      branch_name: 'main',
      rules: { commit: { require_independent_review: true } },
    });
    expect(rule.status).toBe(200);
    expect((await add('ana', online, newer)).data.branches[0]).toMatchObject({
      outcome: 'apart',
      kept_as: 'main-imported',
    });
    expect(await headOf(online)).toBe(before);
  });

  it('refuses people without write access and files of another project', async () => {
    const id = await fresh('ana', 'Closed');
    for (const who of ['ben', 'owner'] as const)
      expect([403, 404]).toContain((await add(who, id, file)).status);
    const other = await call('ana', 'POST', '/projects', { name: 'Unrelated' });
    const otherId = (await other.json()).data.project_id;
    await commit(otherId, 'ana', 'Something else');
    const refused = await add('ana', id, await exported('ana', otherId));
    expect(refused).toMatchObject({ status: 400, error: { code: 'INVALID_REQUEST' } });
    expect(refused.error.message).toContain('another project');
  });

  it('says nothing new about a version that is already here', async () => {
    const id = await fresh('ana', 'Settled');
    const before = await seen('ana', id);
    const { about, records } = await readProjectFile(file);
    const claims = await writeProjectFile({
      projectId,
      coreSchemaVersion: 1,
      about,
      records: {
        ...records,
        decisions: records.decisions.map((row) => ({ ...row, decidedBy: 'Someone else' })),
        proposals: records.proposals.map((row) => ({
          ...row,
          transitionId: `trn_${'f'.repeat(32)}`,
        })),
      },
    });
    expect((await add('ana', id, claims)).data).toMatchObject({ versions: 0 });
    expect(await seen('ana', id)).toEqual(before);
    expect(
      await db.$count(
        transitionProposalMemberships,
        eq(transitionProposalMemberships.projectId, id)
      )
    ).toBe(records.proposals.length);
  });

  it('does not bring back what was deleted here, nor touch another member’s copy', async () => {
    const id = await fresh('ana', 'Tidy');
    await db.delete(materials).where(eq(materials.projectId, id));
    await db
      .update(conversations)
      .set({ ownerPrincipalId: users.ben })
      .where(eq(conversations.projectId, id));
    expect((await add('ana', id, file)).data).toMatchObject({ conversations: 0, files: 0 });
    expect(await db.$count(materials, eq(materials.projectId, id))).toBe(0);
    expect(await db.$count(turns, eq(turns.projectId, id))).toBe(2);
  });
});
