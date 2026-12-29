import type { ApiKey } from '@t3x-dev/core';
import {
  type AnyDB,
  getStoredBytes,
  insertPersonalNamespace,
  projects,
  users,
} from '@t3x-dev/storage';
import { formatFileReference } from '@t3x-dev/yschema';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { schemaEcosystemStarters } from '../lib/schema-ecosystem-starters';
import { UnknownStateFileError } from '../lib/state-files';
import {
  publishWorkspaceAuthoringAction,
  readWorkspaceAuthoring,
} from '../lib/workspace-authoring';
import { ensureBuiltInYSchemaArtifacts } from '../lib/yschema-artifact-registry';
import { commitRoutes } from '../routes/commits.openapi';
import { projectRoutes } from '../routes/projects.openapi';
import { stateFileRoutes } from '../routes/state-files.openapi';
import { jpeg, NOTE, png } from './fixtures/pictures';
import { setupTestDB } from './setup';

let db: AnyDB;
vi.mock('../lib/db', () => ({ getDB: async () => db }));

describe('pictures as values', () => {
  let cleanup: () => Promise<void>;
  const originalAuth = process.env.AUTH_DISABLED;
  const owner = 'user_pictures';
  const checklist = schemaEcosystemStarters.find(
    ({ canonicalName }) => canonicalName === 't3x/care-checklist'
  )!;
  const appFor = (user: string) => {
    const app = new Hono();
    app.use('*', async (c, next) => {
      const apiKey: ApiKey = {
        id: `ak_${user}`,
        user_id: user,
        project_id: null,
        principal_kind: 'human',
        transition_scopes: [],
        key_prefix: 'test',
        name: 'test',
      };
      c.set('apiKey', apiKey);
      return next();
    });
    app.route('/', projectRoutes);
    app.route('/', stateFileRoutes);
    app.route('/', commitRoutes);
    return app;
  };
  const send = (projectId: string, body: Uint8Array | string, name = 'plot.png', user = owner) =>
    appFor(user).request(
      `/v1/projects/${projectId}/pictures?${new URLSearchParams({ name })}`,
      // The bytes decide, whatever the sender calls them.
      { method: 'POST', headers: { 'Content-Type': 'image/png' }, body }
    );
  async function create(name: string) {
    const response = await appFor(owner).request('/v1/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        template: {
          name: checklist.canonicalName,
          version: checklist.version,
          with_content: true,
        },
      }),
    });
    expect(response.status).toBe(201);
    return (await response.json()).data.project_id as string;
  }
  const scope = (projectId: string) => ({
    projectId,
    workspaceId: `workspace_branch:main:human:${owner}`,
  });
  async function edit(projectId: string, actionId: string, value: unknown) {
    const before = await readWorkspaceAuthoring(db, scope(projectId));
    await publishWorkspaceAuthoringAction(db, {
      ...scope(projectId),
      actionId,
      actor: { kind: 'human', id: `user:${owner}` },
      channel: 'manual',
      operations: [{ set: { path: 'notes', value: value as never } }],
      expectedRevision: before.compositionRevision,
      expectedWorkspaceRevision: before.workspaceRevision,
      expectedRefHead: before.basis.refHead,
    });
    return (await readWorkspaceAuthoring(db, scope(projectId))).current;
  }

  beforeAll(async () => {
    process.env.AUTH_DISABLED = 'false';
    ({ db, cleanup } = await setupTestDB());
    await db.insert(users).values([{ id: owner }, { id: 'outsider' }]);
    await insertPersonalNamespace(db, { slug: 'picture-owner', ownerUserId: owner });
    await ensureBuiltInYSchemaArtifacts(db);
  });
  afterAll(async () => {
    if (originalAuth === undefined) delete process.env.AUTH_DISABLED;
    else process.env.AUTH_DISABLED = originalAuth;
    await cleanup?.();
  });

  it('keeps a picture once, without its notes, for members only', async () => {
    const id = await create('Stored');
    const files = async () => (await getStoredBytes(db, [id]))[0]!.files;
    expect((await send(id, png(), 'a.png', 'outsider')).status).toBe(403);
    expect((await send(id, '<svg onload="alert(1)"/>')).status).toBe(400);
    expect((await send(id, png().subarray(0, 40))).status).toBe(400);
    expect((await send(id, Buffer.concat([png(), Buffer.alloc(2 ** 21)]))).status).toBe(400);
    expect(await files()).toBe(0);

    const saved = await send(id, jpeg(true), 'BTC 日线/1.jpg');
    expect(saved.status).toBe(201);
    const { reference, sha256, byte_length } = (await saved.json()).data;
    expect(reference).toBe(formatFileReference({ sha256, name: 'BTC 日线/1.jpg' }));
    expect(byte_length).toBe(jpeg(false).length);
    // The same pixels are the same file, so they take no more space.
    expect((await (await send(id, jpeg(false))).json()).data.sha256).toBe(sha256);
    expect(await files()).toBe(byte_length);

    const path = `/v1/projects/${id}/pictures/${sha256}`;
    const picture = await appFor(owner).request(path);
    expect(picture.headers.get('content-type')).toBe('image/jpeg');
    expect(picture.headers.get('x-content-type-options')).toBe('nosniff');
    const bytes = Buffer.from(await picture.arrayBuffer());
    expect(bytes).toEqual(jpeg(false));
    expect(bytes.includes(NOTE)).toBe(false);
    expect((await appFor('outsider').request(path)).status).toBe(403);
    // Sharing a project does not share its pictures yet.
    await db.update(projects).set({ visibility: 'public' }).where(eq(projects.projectId, id));
    expect((await appFor('outsider').request(path)).status).toBe(403);
    const missing = `/v1/projects/${id}/pictures/${'0'.repeat(64)}`;
    expect((await appFor(owner).request(missing)).status).toBe(404);
  });

  it('refuses content that names a picture the project does not have', async () => {
    const id = await create('Named');
    const other = await create('Other');
    const { reference } = (await (await send(id, png())).json()).data;
    expect(await edit(id, 'good', { title: 'Plot', plot: reference })).toMatchObject({
      notes: { plot: reference },
    });
    for (const [action, project, value] of [
      ['unknown', id, formatFileReference({ sha256: '0'.repeat(64), name: 'x.png' })],
      ['broken', id, 't3x-file:123/x.png'],
      ['elsewhere', other, reference],
    ] as const)
      await expect(edit(project, action, [{ plot: value }])).rejects.toThrow(UnknownStateFileError);
    // Words about a reference are still words.
    await edit(other, 'words', 'A value such as t3x-file:… names a picture.');
  });

  it('does not commit a picture that the project does not have', async () => {
    const created = await appFor(owner).request('/v1/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Committed' }),
    });
    const id = (await created.json()).data.project_id;
    const commit = (plot: string) =>
      appFor(owner).request('/v1/commits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project_id: id,
          expected_head: null,
          content: { trees: [{ key: 'review', slots: { plot }, children: [] }], relations: [] },
        }),
      });
    const { reference } = (await (await send(id, png())).json()).data;
    const refused = await commit(formatFileReference({ sha256: '0'.repeat(64), name: 'x.png' }));
    expect(refused.status).toBe(409);
    expect((await refused.json()).error.message).toContain('"x.png" is not in this project');
    expect((await commit(reference)).status).toBe(200);
    // Visitors cannot open the picture, so a copy of this project would show nothing.
    await db
      .update(projects)
      .set({ visibility: 'public', publicReading: 'values' })
      .where(eq(projects.projectId, id));
    const copy = await appFor(owner).request('/v1/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Copied', copy: { project_id: id, with_content: true } }),
    });
    expect(copy.status).toBe(400);
    expect((await copy.json()).error.message).toContain('cannot be copied yet');
  });
});
