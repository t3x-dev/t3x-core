import {
  type AnyDB,
  contentSnapshots,
  insertProject,
  listPublicCatalogTagSuggestions,
  namespaceMemberships,
  projectGrants,
  projects,
  unbindTransitionPolicy,
} from '@t3x-dev/storage';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { authMiddleware } from '../middleware/auth';
import { contentSnapshotPreviewRoutes } from '../routes/content-snapshot-preview.openapi';
import { contentSnapshotRoutes } from '../routes/content-snapshots.openapi';
import type { AppEnv } from '../types';
import { setupTestDB } from './setup';
import { commitSemanticFixture } from './transition-fixture';

let db: AnyDB;
let cleanup: () => Promise<void>;
let sql: Awaited<ReturnType<typeof setupTestDB>>['sql'];
vi.mock('../lib/db', () => ({ getDB: () => Promise.resolve(db) }));
let sourceId: string;
let spaceId: string;
let commitDigest: string;
const body = {
  trees: [
    {
      key: 'guide',
      slots: { chapter: { title: 'First edition', visits: [0, false] } },
      children: [{ key: 'entry', slots: { title: 'Entry' }, children: [] }],
    },
  ],
  relations: [{ from: 'guide', to: 'guide.entry', type: 'contains' }],
};
const anon = new Hono<AppEnv>();
anon.use('*', authMiddleware);
anon.route('/api', contentSnapshotPreviewRoutes);
anon.route('/api', contentSnapshotRoutes);
const reader = '/api/v1/public/explore/content';

function asUser(user: string, projectScope?: string) {
  const app = new Hono<{ Variables: { apiKey: unknown } }>();
  app.use('*', async (c, next) => {
    c.set('apiKey', {
      id: user,
      user_id: user,
      principal_kind: 'human',
      project_id: projectScope ?? null,
      transition_scopes: [],
    });
    return next();
  });
  app.route('/', contentSnapshotPreviewRoutes);
  app.route('/', contentSnapshotRoutes);
  return app;
}
const author = asUser('author');
const manager = asUser('manager');
function input(title: string) {
  return { title, summary: 'A field guide', tags: ['guide'], commitDigest };
}
function post(data?: unknown) {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  };
}
function endpoint() {
  return `/v1/projects/${sourceId}/content-snapshots`;
}
function management() {
  return `/v1/namespaces/${spaceId}/content-snapshots`;
}
async function preview(title: string) {
  const request = input(title);
  const response = await author.request(`${endpoint()}/preview`, post(request));
  const payload = await response.json();
  expect([response.status, payload.error]).toEqual([200, undefined]);
  return { ...request, previewDigest: payload.data.previewDigest as string };
}
async function publish(title: string) {
  const confirmation = await preview(title);
  const response = await author.request(endpoint(), post(confirmation));
  const payload = await response.json();
  expect([response.status, payload.error]).toEqual([200, undefined]);
  return payload.data.snapshotId as string;
}

beforeEach(async () => {
  const setup = await setupTestDB();
  ({ db, sql, cleanup } = setup);
  vi.stubEnv('AUTH_DISABLED', 'false');
  const project = await insertProject(db, { name: 'secret-source', ownerId: 'author' });
  sourceId = project.projectId;
  spaceId = project.namespaceId!;
  for (const role of ['viewer', 'editor', 'admin']) {
    await db.insert(namespaceMemberships).values({
      membershipId: `membership-${role}`,
      namespaceId: spaceId,
      principalKind: 'human',
      principalId: role === 'admin' ? 'manager' : role,
      role,
      status: 'active',
    });
    await db.insert(projectGrants).values({
      grantId: `grant-${role}`,
      projectId: sourceId,
      namespaceId: spaceId,
      principalKind: 'human',
      principalId: `guest-${role}`,
      role,
      status: 'active',
    });
  }
  commitDigest = (await commitSemanticFixture(db, { projectId: sourceId, content: body }))
    .commitDigest;
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await cleanup?.();
});

it('publishes the exact visitor preview as a fixed public detail', async () => {
  const request = input('Fixed field guide');
  const previewResponse = await author.request(`${endpoint()}/preview`, post(request));
  expect(previewResponse.status).toBe(200);
  const prepared = (await previewResponse.json()).data;
  expect(prepared.publication).toMatchObject({
    title: request.title,
    summary: request.summary,
    tags: request.tags,
    publisher: { namespaceId: spaceId },
    sourceProject: null,
    body,
  });
  const confirmed = await author.request(
    endpoint(),
    post({ ...request, previewDigest: prepared.previewDigest })
  );
  expect(confirmed.status).toBe(200);
  const snapshotId = (await confirmed.json()).data.snapshotId;
  const detailResponse = await anon.request(`${reader}/${snapshotId}`);
  expect(detailResponse.status).toBe(200);
  const detail = (await detailResponse.json()).data;
  expect(detail).toMatchObject(prepared.publication);
  expect(detail.snapshotId).toBe(snapshotId);
  expect(detail.bodyHash).toBe(prepared.publication.bodyHash);
});

it('normalizes Content tags and matches legacy case variants in hints, search and exact filters', async () => {
  const request = {
    ...input('Tag identity snapshot'),
    tags: [' CaseLabel ', 'caselabel', ' ', 'Reseach'],
  };
  const previewResponse = await author.request(`${endpoint()}/preview`, post(request));
  expect(previewResponse.status).toBe(200);
  const previewBody = (await previewResponse.json()).data;
  expect(previewBody.publication.tags).toEqual(['CaseLabel', 'Reseach']);
  const confirmed = await author.request(
    endpoint(),
    post({ ...request, previewDigest: previewBody.previewDigest })
  );
  expect(confirmed.status).toBe(200);
  const id = (await confirmed.json()).data.snapshotId;
  await db
    .update(contentSnapshots)
    .set({ tags: [' CaseLabel ', 'CASELABEL', 'Reseach'] })
    .where(eq(contentSnapshots.snapshotId, id));
  const detail = (await (await anon.request(`${reader}/${id}`)).json()).data;
  expect(detail.tags).toEqual(['CaseLabel', 'Reseach']);
  const search = async (query: string) =>
    (await (await anon.request(`${reader}?${query}`)).json()).data.items;
  expect(
    (await search('tag=caselabel&q=CaseLabel')).map(
      (item: { snapshotId: string }) => item.snapshotId
    )
  ).toEqual([id]);
  expect(
    (await search(`q=${detail.publisher.slug}`)).map(
      (item: { snapshotId: string }) => item.snapshotId
    )
  ).toEqual([id]);
  expect(await listPublicCatalogTagSuggestions(db, 'content', 'caselabel')).toEqual(['CaseLabel']);
});

it('rechecks live roles and credential scopes for confirmation, management and withdrawal', async () => {
  const confirmation = await preview('Authority checks');
  for (const user of [
    'stranger',
    'viewer',
    'editor',
    'guest-viewer',
    'guest-editor',
    'guest-admin',
  ]) {
    const app = asUser(user);
    expect([403, 404]).toContain((await app.request(endpoint(), post(confirmation))).status);
    expect((await app.request(management())).status).toBe(403);
    expect((await app.request(`${management()}/missing/withdraw`, post())).status).toBe(403);
  }
  expect((await asUser('author', sourceId).request(endpoint(), post(confirmation))).status).toBe(
    403
  );
  expect((await anon.request(`/api${endpoint()}`, post(confirmation))).status).toBe(401);
  await db
    .update(namespaceMemberships)
    .set({ role: 'editor' })
    .where(eq(namespaceMemberships.principalId, 'author'));
  expect((await author.request(endpoint(), post(confirmation))).status).toBe(403);
  await db
    .update(namespaceMemberships)
    .set({ role: 'owner' })
    .where(eq(namespaceMemberships.principalId, 'author'));
  expect(await db.select().from(contentSnapshots)).toHaveLength(0);
});

it('rejects a changed preview and rolls failed writes back before exposing any directory or detail', async () => {
  const confirmation = await preview('Interrupted publication');
  expect(
    (await author.request(endpoint(), post({ ...confirmation, title: 'Changed' }))).status
  ).toBe(409);
  await db.update(projects).set({ visibility: 'public' }).where(eq(projects.projectId, sourceId));
  expect((await author.request(endpoint(), post(confirmation))).status).toBe(409);
  await db.update(projects).set({ visibility: 'private' }).where(eq(projects.projectId, sourceId));
  await sql.unsafe(`CREATE FUNCTION reject_content_after_insert() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'fixture interruption after insert'; END $$;
    CREATE TRIGGER reject_snapshot AFTER INSERT ON content_snapshots FOR EACH ROW EXECUTE FUNCTION reject_content_after_insert();`);
  try {
    expect((await author.request(endpoint(), post(confirmation))).status).toBe(500);
    expect(await db.select().from(contentSnapshots)).toHaveLength(0);
    expect((await (await anon.request(reader)).json()).data.items).toEqual([]);
  } finally {
    await sql.unsafe('DROP TRIGGER reject_snapshot ON content_snapshots');
  }
});

it('confirms concurrent retries once, preserves A after B, and never exposes a private source or audit', async () => {
  const confirmation = await preview('Private edition');
  const results = await Promise.all(
    [author, manager].map(async (app) => {
      const response = await app.request(endpoint(), post(confirmation));
      expect(response.status).toBe(200);
      return (await response.json()).data;
    })
  );
  expect(results[0]).toEqual(results[1]);
  expect(results[0].status).toBe('published');
  const id = results[0].snapshotId;
  const [record] = await db
    .select()
    .from(contentSnapshots)
    .where(eq(contentSnapshots.snapshotId, id));
  expect(record).toMatchObject({
    sourceProjectId: sourceId,
    commitDigest,
    namespaceId: spaceId,
    showSource: false,
  });
  expect(['user:author', 'user:manager']).toContain(record.publishedBy);
  // Several people can edit, so main would take this commit only through a pull request.
  await unbindTransitionPolicy(db, sourceId, 'main');
  const next = await commitSemanticFixture(db, {
    projectId: sourceId,
    content: { trees: [], relations: [] },
  });
  expect(next.commitDigest).not.toBe(commitDigest);
  const read = await anon.request(`${reader}/${id}`);
  expect(read.headers.get('Cache-Control')).toBe('private, no-store');
  expect(read.status).toBe(200);
  const detail = (await read.json()).data;
  expect(detail).toMatchObject({ snapshotId: id, body, sourceProject: null, schemaRelease: null });
  expect(JSON.stringify(detail)).not.toContain(sourceId);
  expect(JSON.stringify(detail)).not.toContain(commitDigest);
  expect(JSON.stringify(detail)).not.toContain(record.publishedBy);
  const listing = (await (await anon.request(`${reader}?q=Private&tag=guide&limit=1`)).json()).data;
  expect(listing.items).toHaveLength(1);
  expect(listing.items[0]).toMatchObject({ snapshotId: id, title: 'Private edition' });
  expect(JSON.stringify(listing)).not.toContain(sourceId);
  expect(listing.items[0]).not.toHaveProperty('body');
  expect(listing.items[0]).not.toHaveProperty('schemaRelease');
  await db.update(projects).set({ visibility: 'public' }).where(eq(projects.projectId, sourceId));
  expect((await (await anon.request(`${reader}/${id}`)).json()).data.sourceProject).toBeNull();
  expect((await (await anon.request(`${reader}?projectId=${sourceId}`)).json()).data.items).toEqual(
    []
  );
});

it('edits only active snapshot metadata and keeps its fixed body through source visibility changes', async () => {
  await db.update(projects).set({ visibility: 'public' }).where(eq(projects.projectId, sourceId));
  const snapshotId = await publish('Original notes');
  const path = `${management()}/${snapshotId}`;
  const original = (await (await anon.request(`${reader}/${snapshotId}`)).json()).data;
  expect(original.sourceProject).toMatchObject({ projectId: sourceId });
  const metadata = {
    title: 'Updated notes',
    summary: 'A revised introduction',
    tags: ['Research', 'research'],
  };
  expect(
    (await asUser('editor').request(path, { ...post(metadata), method: 'PATCH' })).status
  ).toBe(403);
  const updated = await manager.request(path, { ...post(metadata), method: 'PATCH' });
  expect(updated.status).toBe(200);
  expect((await updated.json()).data).toEqual({ snapshotId, status: 'published' });
  const detail = (await (await anon.request(`${reader}/${snapshotId}`)).json()).data;
  expect(detail).toMatchObject({
    snapshotId,
    title: metadata.title,
    summary: metadata.summary,
    tags: ['Research'],
    body: original.body,
    bodyHash: original.bodyHash,
    schemaStatus: original.schemaStatus,
    sourceProject: original.sourceProject,
  });
  expect(
    (await (await anon.request(`${reader}?q=Updated&tag=research`)).json()).data.items
  ).toEqual([expect.objectContaining({ snapshotId, title: metadata.title })]);
  expect((await (await anon.request(`${reader}?q=Original`)).json()).data.items).toEqual([]);
  await db.update(projects).set({ visibility: 'private' }).where(eq(projects.projectId, sourceId));
  const hiddenSource = (await (await anon.request(`${reader}/${snapshotId}`)).json()).data;
  expect(hiddenSource.sourceProject).toBeNull();
  expect(hiddenSource.body).toEqual(original.body);
  expect(hiddenSource.bodyHash).toBe(original.bodyHash);
  expect((await manager.request(`${path}/withdraw`, post())).status).toBe(200);
  expect((await manager.request(path, { ...post(metadata), method: 'PATCH' })).status).toBe(404);
  expect((await anon.request(`${reader}/${snapshotId}`)).status).toBe(404);
});

it('paginates only live summaries and hides links after rename, visibility change, deletion and withdrawal', async () => {
  await db.update(projects).set({ visibility: 'public' }).where(eq(projects.projectId, sourceId));
  const first = await publish('Shared work 1');
  const second = await publish('Shared work 2');
  const filter = `q=shared+work&tag=guide&projectId=${sourceId}&limit=1`;
  const page = async (q: string) => (await (await anon.request(`${reader}?${q}`)).json()).data;
  const newest = await page(filter);
  expect(newest.items.map((item: { snapshotId: string }) => item.snapshotId)).toEqual([second]);
  expect(Object.keys(newest.items[0]).sort()).toEqual([
    'publishedAt',
    'publisher',
    'snapshotId',
    'summary',
    'tags',
    'title',
  ]);
  expect((await page(`${filter}&cursor=${newest.next_cursor}`)).items[0].snapshotId).toBe(first);
  await db.update(projects).set({ name: 'Renamed-source' }).where(eq(projects.projectId, sourceId));
  const detail = async () => (await (await anon.request(`${reader}/${first}`)).json()).data;
  expect((await detail()).sourceProject).toEqual({ projectId: sourceId, name: 'Renamed-source' });
  await db.update(projects).set({ visibility: 'unlisted' }).where(eq(projects.projectId, sourceId));
  expect((await detail()).sourceProject).toBeNull();
  expect((await page(filter)).items).toEqual([]);
  await db.delete(projects).where(eq(projects.projectId, sourceId));
  expect((await detail()).body).toEqual(body);
  const managed = (await (await manager.request(management())).json()).data;
  expect(managed.items.some((row: { snapshotId: string }) => row.snapshotId === first)).toBe(true);
  const other = await insertProject(db, { name: 'Other', ownerId: 'other-owner' });
  expect(
    (
      await asUser('other-owner').request(
        `/v1/namespaces/${other.namespaceId}/content-snapshots/${first}/withdraw`,
        post()
      )
    ).status
  ).toBe(404);
  await db
    .update(namespaceMemberships)
    .set({ role: 'viewer' })
    .where(eq(namespaceMemberships.principalId, 'author'));
  const withdraw = `${management()}/${first}/withdraw`;
  expect((await author.request(withdraw, post())).status).toBe(403);
  for (let i = 0; i < 2; i++)
    expect((await (await manager.request(withdraw, post())).json()).data).toEqual({
      snapshotId: first,
      status: 'withdrawn',
    });
  expect((await anon.request(`${reader}/${first}`)).status).toBe(404);
  expect((await page('q=Shared+work+1')).items).toEqual([]);
  const [record] = await db
    .select()
    .from(contentSnapshots)
    .where(eq(contentSnapshots.snapshotId, first));
  expect(record.withdrawnBy).toBe('user:manager');
  expect(record.withdrawnAt).toBeInstanceOf(Date);
  expect(record.sourceProjectId).toBe(sourceId);
});
