import { createStatePresentation } from '@t3x-dev/application';
import { createYOpsState } from '@t3x-dev/core';
import {
  type AnyDB,
  branches,
  findProjectById,
  findStatePresentation,
  getStoredBytes,
  insertPersonalNamespace,
  insertStatePresentation,
  projects,
  transitionCommits,
  users,
} from '@t3x-dev/storage';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { projectGrants } from '../../../storage/src/schema-trees';
import { commitRepositoryYOpsState } from '../lib/repository-state-transition';
import { authMiddleware } from '../middleware/auth';
import { commitRoutes } from '../routes/commits.openapi';
import { exploreRoutes } from '../routes/explore.openapi';
import { projectLogoRoutes } from '../routes/project-logo.openapi';
import { projectRoutes } from '../routes/projects.openapi';
import { setupTestDB } from './setup';

let db: AnyDB;
vi.mock('../lib/db', () => ({ getDB: () => Promise.resolve(db) }));
function appFor(userId = 'profile-owner') {
  const app = new Hono();
  app.use('*', async (c, next) => {
    c.set('apiKey', {
      id: `key_${userId}`,
      user_id: userId,
      principal_kind: 'human',
      project_id: null,
    });
    await next();
  });
  app.route('/', projectRoutes);
  app.route('/', projectLogoRoutes);
  app.route('/', commitRoutes);
  app.route('/', exploreRoutes);
  return app;
}
const request = (method: string, body: unknown) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
const put = (id: string, body: unknown, app = appFor()) =>
  app.request(`/v1/projects/${id}`, request('PUT', body));
async function read(id: string, app = appFor()) {
  const response = await app.request(`/v1/projects/${id}`);
  expect(response.status).toBe(200);
  return (await response.json()).data;
}
async function create(body: Record<string, unknown> = {}) {
  const response = await appFor().request(
    '/v1/projects',
    request('POST', { name: 'Profile-repo', namespace: 'profile-tests', ...body })
  );
  expect(response.status).toBe(201);
  return (await response.json()).data;
}
async function businessSnapshot(id: string) {
  return {
    branches: await db.select().from(branches).where(eq(branches.projectId, id)),
    commits: await db.select().from(transitionCommits).where(eq(transitionCommits.projectId, id)),
  };
}

describe('project-scoped repository information', () => {
  let cleanup: () => Promise<void>;
  let namespaceId: string;
  const priorAuth = process.env.AUTH_DISABLED;
  beforeAll(async () => {
    process.env.AUTH_DISABLED = 'false';
    const setup = await setupTestDB();
    db = setup.db;
    cleanup = setup.cleanup;
    await db.insert(users).values(
      ['profile-owner', 'profile-editor', 'profile-viewer', 'profile-outsider'].map((id) => ({
        id,
        emailVerified: true,
      }))
    );
    namespaceId = (
      await insertPersonalNamespace(db, { slug: 'profile-tests', ownerUserId: 'profile-owner' })
    ).namespaceId;
  });
  afterAll(async () => {
    if (priorAuth === undefined) delete process.env.AUTH_DISABLED;
    else process.env.AUTH_DISABLED = priorAuth;
    await cleanup?.();
  });

  it('defaults to empty, persists creation atomically and does not create a business Commit', async () => {
    const empty = await create({ name: 'Empty' });
    expect(empty.repository_profile).toEqual({ readme: '', tags: [] });
    expect((await findProjectById(db, empty.project_id))?.metadataJson).toBeNull();
    const initialized = await create({
      name: '  Final Repo  ',
      initialize_readme: true,
      metadata: { description: 'Actual description', other: { keep: true } },
      tags: [' 中文 ', 'Custom', '', '中文', 'custom'],
    });
    expect(initialized.name).toBe('Final-Repo');
    expect(initialized.repository_profile).toEqual({
      readme: '# Final-Repo\n\nActual description\n',
      tags: ['中文', 'Custom'],
    });
    expect((await read(initialized.project_id)).repository_profile).toEqual(
      initialized.repository_profile
    );
    expect((await businessSnapshot(initialized.project_id)).commits).toEqual([]);
    const raw = JSON.parse((await findProjectById(db, initialized.project_id))!.metadataJson!);
    expect(raw.repository_profile).toEqual(initialized.repository_profile);
    expect(initialized.metadata).toEqual({
      description: 'Actual description',
      other: { keep: true },
    });
    const titleOnly = await create({ name: 'Title-only', initialize_readme: true });
    expect(titleOnly.repository_profile.readme).toBe('# Title-only\n');
    const tagsOnly = await create({ name: 'Tags-only', tags: ['分类'] });
    expect(tagsOnly.repository_profile).toEqual({ readme: '', tags: ['分类'] });
    expect((await businessSnapshot(tagsOnly.project_id)).commits).toEqual([]);
  });

  it('edits and clears fields independently with no Commit, retaining all other attributes', async () => {
    const p = await create({
      name: 'Maintain',
      metadata: { description: 'Keep', settings: { a: 1 } },
    });
    const id = p.project_id;
    expect((await put(id, { provider_config: { roles: [] }, extraction_style: null })).status).toBe(
      200
    );
    const before = await businessSnapshot(id);
    expect(
      (await put(id, { repository_profile: { readme: '# Current', tags: ['中文'] } })).status
    ).toBe(200);
    const profileSaved = await findProjectById(db, id);
    expect((await put(id, { repository_profile: { readme: '# Revised' } })).status).toBe(200);
    expect((await read(id)).repository_profile).toEqual({ readme: '# Revised', tags: ['中文'] });
    expect((await put(id, { repository_profile: { tags: [' 新 ', '新'] } })).status).toBe(200);
    expect((await read(id)).repository_profile).toEqual({ readme: '# Revised', tags: ['新'] });
    expect(
      (await put(id, { repository_profile: { tags: ['新', ' Design ', 'design'] } })).status
    ).toBe(200);
    expect((await put(id, { repository_profile: { tags: ['DESIGN', '新'] } })).status).toBe(200);
    expect((await read(id)).repository_profile).toEqual({
      readme: '# Revised',
      tags: ['Design', '新'],
    });
    expect((await put(id, { name: 'Renamed' })).status).toBe(200);
    expect((await read(id)).repository_profile.readme).toBe('# Revised');
    expect((await put(id, { repository_profile: { readme: '' } })).status).toBe(200);
    expect((await read(id)).repository_profile).toEqual({ readme: '', tags: ['Design', '新'] });
    expect((await put(id, { repository_profile: { tags: [] } })).status).toBe(200);
    const after = await findProjectById(db, id);
    expect(after).toMatchObject({
      visibility: profileSaved!.visibility,
      providerConfig: profileSaved!.providerConfig,
      defaultProvider: profileSaved!.defaultProvider,
      defaultModel: profileSaved!.defaultModel,
    });
    expect((await read(id)).metadata).toEqual(p.metadata);
    expect((await read(id)).repository_profile).toEqual({ readme: '', tags: [] });
    expect(await businessSnapshot(id)).toEqual(before);
  });

  it('atomically merges concurrent profile fields and metadata without stale round trips', async () => {
    const p = await create({ name: 'Concurrent', metadata: { untouched: 1 } });
    const before = await businessSnapshot(p.project_id);
    const responses = await Promise.all([
      put(p.project_id, { repository_profile: { readme: '# Concurrent' } }),
      put(p.project_id, { repository_profile: { tags: ['并发'] } }),
      put(p.project_id, { repository_profile: { icon: { key: 'flask', color: 'violet' } } }),
      put(p.project_id, {
        metadata: { description: 'Concurrent description' },
        name: 'Concurrent-renamed',
      }),
      put(p.project_id, { provider_config: { roles: [] } }),
    ]);
    expect(responses.map((response) => response.status)).toEqual([200, 200, 200, 200, 200]);
    expect(await read(p.project_id)).toMatchObject({
      name: 'Concurrent-renamed',
      metadata: { description: 'Concurrent description', untouched: 1 },
      repository_profile: {
        readme: '# Concurrent',
        tags: ['并发'],
        icon: { key: 'flask', color: 'violet' },
      },
      provider_config: { roles: [] },
    });
    expect(await businessSnapshot(p.project_id)).toEqual(before);
  });

  it('projects saved icons to repository lists and public Explore, and clears them independently', async () => {
    const p = await create({ name: 'Appearance', tags: ['rules'], initialize_readme: true });
    const id = p.project_id;
    const icon = { key: 'flask', color: 'violet' };
    expect((await read(id)).repository_profile).not.toHaveProperty('icon');
    expect((await put(id, { repository_profile: { icon } })).status).toBe(200);
    expect((await read(id)).repository_profile).toEqual({ ...p.repository_profile, icon });
    const list = await appFor().request('/v1/projects');
    expect((await list.json()).data.projects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          project_id: id,
          repository_profile: {
            ...p.repository_profile,
            icon,
          },
        }),
      ])
    );
    const outsider = appFor('profile-outsider');
    expect((await outsider.request(`/v1/explore/projects/${id}`)).status).toBe(404);
    await db.update(projects).set({ visibility: 'public' }).where(eq(projects.projectId, id));
    const explore = await outsider.request('/v1/explore/projects?tag=rules');
    expect((await explore.json()).data.items).toEqual(
      expect.arrayContaining([expect.objectContaining({ projectId: id, icon })])
    );
    const detail = await outsider.request(`/v1/explore/projects/${id}`);
    expect((await detail.json()).data).toMatchObject({ icon, repositoryPath: null });
    expect((await put(id, { repository_profile: { icon: null } })).status).toBe(200);
    expect((await read(id)).repository_profile).toEqual({ ...p.repository_profile, icon: null });
  });

  it('shows an uploaded logo to people who may read the project, until another icon replaces it', async () => {
    const id = (await create({ name: 'Logo' })).project_id;
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(500, 7),
    ]);
    const upload = (body: Uint8Array | string, user?: string) =>
      (user ? appFor(user) : appFor()).request(`/v1/projects/${id}/logo`, {
        method: 'PUT',
        // The bytes decide, whatever the sender calls them.
        headers: { 'Content-Type': 'image/png' },
        body,
      });
    const files = async () => (await getStoredBytes(db, [id]))[0]!.files;

    expect((await upload(png, 'profile-outsider')).status).toBe(403);
    expect((await upload('<svg onload="alert(1)"/>')).status).toBe(400);
    expect((await upload(Buffer.concat([png, Buffer.alloc(256 * 1024)]))).status).toBe(400);
    expect((await read(id)).repository_profile).not.toHaveProperty('icon');
    expect(await files()).toBe(0);

    const saved = await upload(png);
    expect(saved.status).toBe(200);
    const { icon } = (await saved.json()).data;
    expect(icon).toMatchObject({ key: 'image' });
    expect((await read(id)).repository_profile.icon).toEqual(icon);
    expect(await files()).toBe(png.length);
    const picture = await appFor().request(`/v1/${icon.image}`);
    expect(picture.headers.get('content-type')).toBe('image/png');
    expect(picture.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Buffer.from(await picture.arrayBuffer())).toEqual(png);

    // A visitor reads it only while the project is public.
    const outsider = appFor('profile-outsider');
    const visitorPath = `/v1/public/explore/${icon.image}`;
    expect((await outsider.request(`/v1/${icon.image}`)).status).toBe(403);
    expect((await outsider.request(visitorPath)).status).toBe(404);
    // Somebody who is not signed in reaches this picture only.
    const anonymous = new Hono().use('*', authMiddleware).route('/api', projectLogoRoutes);
    expect((await anonymous.request(`/api${visitorPath}`)).status).toBe(404);
    await db.update(projects).set({ visibility: 'public' }).where(eq(projects.projectId, id));
    expect((await outsider.request(visitorPath)).status).toBe(200);
    expect((await anonymous.request(`/api${visitorPath}`)).status).toBe(200);
    expect((await anonymous.request(`/api/v1/${icon.image}`)).status).toBe(401);
    expect((await anonymous.request(`/api${visitorPath}`, { method: 'PUT' })).status).toBe(401);
    expect((await anonymous.request(`/api${visitorPath.slice(0, -1)}`)).status).toBe(401);
    const card = (await (await outsider.request(`/v1/explore/projects/${id}`)).json()).data;
    expect(`/v1/${card.icon.image}`).toBe(visitorPath);

    // Tags leave the logo alone. Another picture or icon takes its place.
    expect((await put(id, { repository_profile: { tags: ['kept'] } })).status).toBe(200);
    expect((await read(id)).repository_profile.icon).toEqual(icon);
    const smaller = png.subarray(0, 100);
    expect((await upload(smaller)).status).toBe(200);
    expect(await files()).toBe(smaller.length);
    expect((await outsider.request(visitorPath)).status).toBe(404);
    expect((await put(id, { repository_profile: { icon: { ...icon } } })).status).toBe(400);
    expect((await put(id, { repository_profile: { icon: null } })).status).toBe(200);
    expect(await files()).toBe(0);
  });

  it('keeps edited repository information, public introduction, and discovery in sync', async () => {
    const p = await create({ name: 'Introduction', metadata: { secret: 'NEVER_PUBLIC' } });
    const id = p.project_id;
    const outsider = appFor('profile-outsider');
    const detailPath = `/v1/explore/projects/${id}`;
    expect((await outsider.request(detailPath)).status).toBe(404);
    expect(
      (await put(id, { repository_profile: { readme: '# Public guide', tags: [' Trail '] } }))
        .status
    ).toBe(200);
    expect((await put(id, { metadata: { description: 'A trail guide' } })).status).toBe(200);
    await db.update(projects).set({ visibility: 'public' }).where(eq(projects.projectId, id));

    const detail = await outsider.request(detailPath);
    expect(detail.status).toBe(200);
    const introduction = (await detail.json()).data;
    expect(introduction).toMatchObject({
      projectId: id,
      description: 'A trail guide',
      readme: '# Public guide',
      tags: ['Trail'],
      repositoryPath: null,
      access: { readable: ['overview', 'published-schemas', 'published-content'] },
    });
    expect(JSON.stringify(introduction)).not.toContain('NEVER_PUBLIC');
    const results = await outsider.request('/v1/explore/projects?tag=trail&q=guide');
    expect(
      (await results.json()).data.items.map((item: { projectId: string }) => item.projectId)
    ).toContain(id);

    expect((await put(id, { repository_profile: { tags: ['Trail', ' Field '] } })).status).toBe(
      200
    );
    expect((await put(id, { metadata: { description: 'Field notes' } })).status).toBe(200);
    expect(
      (
        await outsider.request('/v1/explore/projects?tag=trail&q=guide').then((r) => r.json())
      ).data.items.map((item: { projectId: string }) => item.projectId)
    ).not.toContain(id);
    const updated = (await (await outsider.request(detailPath)).json()).data;
    expect(updated).toMatchObject({ description: 'Field notes', tags: ['Trail', 'Field'] });
    expect(updated.readme).toBe('# Public guide');

    await db.update(projects).set({ visibility: 'private' }).where(eq(projects.projectId, id));
    expect((await outsider.request(detailPath)).status).toBe(404);
    expect(
      (await (await outsider.request('/v1/explore/projects?tag=field')).json()).data.items.map(
        (item: { projectId: string }) => item.projectId
      )
    ).not.toContain(id);
  });

  it('searches saved tags in the namespace before paginating', async () => {
    const first = await create({
      name: 'Tag-first',
      tags: ['Release-中文'],
    });
    const second = await create({
      name: 'Tag-second',
      tags: ['Release-notes'],
    });
    await create({ name: 'Tag-unrelated', tags: ['different'] });

    const path = '/v1/projects?namespace=profile-tests&limit=1&tag_query=release&cursor=';
    const response = await appFor().request(path);
    expect(response.status).toBe(200);
    const page = (await response.json()).data;
    expect(page.items).toHaveLength(1);
    expect(page.has_more).toBe(true);
    const next = await appFor().request(`${path}${encodeURIComponent(page.next_cursor)}`);
    expect(next.status).toBe(200);
    const nextPage = (await next.json()).data;
    expect(nextPage.has_more).toBe(false);
    expect(new Set([...page.items, ...nextPage.items].map((item) => item.project_id))).toEqual(
      new Set([first.project_id, second.project_id])
    );
    const lean = await appFor().request(`${path}&include_counts=false`);
    expect(lean.status).toBe(200);
    const leanPage = (await lean.json()).data;
    expect(leanPage.next_cursor).toBe(page.next_cursor);
    expect(leanPage.items[0]).toMatchObject({
      project_id: page.items[0].project_id,
      can_edit: true,
      canonical_path: page.items[0].canonical_path,
    });
    expect(leanPage.items[0]).not.toHaveProperty('commits_count');
    expect(page.items[0]).toHaveProperty('commits_count', 0);
    const denied = await appFor('profile-outsider').request(`${path}&include_counts=false`);
    expect(denied.status).toBe(403);
  });

  it('filters accessible repository pages by visibility and any selected exact tag', async () => {
    const first = await create({ name: 'Exact-private', tags: ['字句', 'optional'] });
    const second = await create({ name: 'Secondary-private', tags: ['extra'] });
    const publicRepo = await create({ name: 'Exact-public', tags: ['字句'] });
    await db
      .update(projects)
      .set({ visibility: 'public' })
      .where(eq(projects.projectId, publicRepo.project_id));
    const query = new URLSearchParams({ visibility: 'private', cursor: '', limit: '20' });
    query.append('tags', '字句');
    query.append('tags', 'extra');
    const response = await appFor().request(`/v1/projects?${query}`);
    expect(response.status).toBe(200);
    const { items, has_more } = (await response.json()).data;
    expect(new Set(items.map((item: { project_id: string }) => item.project_id))).toEqual(
      new Set([first.project_id, second.project_id])
    );
    expect(has_more).toBe(false);
  });

  it('enforces existing read/edit permissions on direct requests', async () => {
    const p = await create({ name: 'Permissions' });
    for (const role of ['viewer', 'editor'])
      await db.insert(projectGrants).values({
        grantId: `profile-${role}`,
        projectId: p.project_id,
        namespaceId,
        principalKind: 'human',
        principalId: `profile-${role}`,
        role,
        status: 'active',
      });
    expect((await read(p.project_id, appFor('profile-viewer'))).can_edit).toBe(false);
    expect((await read(p.project_id, appFor('profile-editor'))).can_edit).toBe(true);
    const generalPath = `/v1/projects/${p.project_id}?include_stats=false`;
    for (const [role, canEdit] of [
      ['viewer', false],
      ['editor', true],
    ] as const) {
      const res = await appFor(`profile-${role}`).request(generalPath);
      expect(res.status).toBe(200);
      const { data } = await res.json();
      expect(data).toMatchObject({
        project_id: p.project_id,
        name: 'Permissions',
        can_edit: canEdit,
      });
      expect(data).not.toHaveProperty('commits_count');
      expect(data).not.toHaveProperty('branches_count');
    }
    expect((await appFor('profile-outsider').request(generalPath)).ok).toBe(false);
    expect((await read(p.project_id)).branches_count).toBe(1);

    expect(
      (
        await put(
          p.project_id,
          { repository_profile: { icon: { key: 'flask', color: 'violet' } } },
          appFor('profile-viewer')
        )
      ).status
    ).toBe(403);
    expect(
      (
        await put(
          p.project_id,
          { repository_profile: { tags: ['Allowed'] } },
          appFor('profile-editor')
        )
      ).status
    ).toBe(200);
    expect((await appFor('profile-outsider').request(`/v1/projects/${p.project_id}`)).status).toBe(
      403
    );
    expect(
      (await put(p.project_id, { repository_profile: { tags: [] } }, appFor('profile-outsider')))
        .status
    ).toBe(403);
    expect((await read(p.project_id)).repository_profile).toEqual({
      readme: '',
      tags: ['Allowed'],
    });
  });

  it('rejects oversized, null, unknown and reserved metadata inputs without writing', async () => {
    const p = await create({ name: 'Validation' });
    for (const repository_profile of [
      { readme: '中'.repeat(44_000) },
      { tags: ['x'.repeat(65)] },
      { tags: Array.from({ length: 33 }, (_, n) => String(n)) },
      { tags: null },
      { readme: null },
      { resources: [] },
      { icon: { key: 'unknown', color: 'violet' } },
      { icon: { key: 'flask', color: 'red' } },
      { icon: { key: 'flask', color: 'violet', url: 'https://example.invalid/icon.svg' } },
    ])
      expect((await put(p.project_id, { repository_profile })).status).toBe(400);
    expect(
      (await put(p.project_id, { metadata: { repository_profile: { readme: 'bypass' } } })).status
    ).toBe(400);
    const response = await appFor().request(
      '/v1/projects',
      request('POST', {
        name: 'Too-large',
        namespace: 'profile-tests',
        initialize_readme: true,
        metadata: { description: '中'.repeat(44_000) },
      })
    );
    expect(response.status).toBe(400);
    const list = await appFor().request('/v1/projects');
    expect(
      (await list.json()).data.projects.some(
        (project: { name: string }) => project.name === 'Too-large'
      )
    ).toBe(false);
    expect((await read(p.project_id)).repository_profile).toEqual({ readme: '', tags: [] });
  });

  it('leaves the State graph and exact historical presentation unchanged', async () => {
    const p = await create({ name: 'History' });
    const id = p.project_id;
    const commit = await commitRepositoryYOpsState({
      db,
      projectId: id,
      refName: 'main',
      expectedHead: null,
      target: createYOpsState({ business: 'original' }),
      actor: { kind: 'human', id: 'profile-owner' },
      intent: 'Fixture State',
    });
    const author = createStatePresentation({
      description: 'Historical',
      readme: '# Version',
      tags: ['historic'],
    });
    await insertStatePresentation(db, {
      projectId: id,
      commitDigest: commit.commitDigest,
      presentationDigest: author.digest,
      document: author.document,
      createdBy: 'fixture',
    });
    const before = await businessSnapshot(id);
    const oldPresentation = await findStatePresentation(db, id, commit.commitDigest);
    expect((await read(id)).repository_profile).toEqual({ readme: '', tags: [] });
    expect(
      (await put(id, { repository_profile: { readme: '# Repository', tags: ['current'] } })).status
    ).toBe(200);
    expect(await businessSnapshot(id)).toEqual(before);
    expect(await findStatePresentation(db, id, commit.commitDigest)).toEqual(oldPresentation);
    const historical = await appFor().request(
      `/v1/projects/${id}/commits/${commit.commitDigest}/presentation?presentation_digest=${author.digest}`
    );
    expect(historical.status).toBe(200);
    expect((await historical.json()).data.presentation).toEqual(author);
  });
});
