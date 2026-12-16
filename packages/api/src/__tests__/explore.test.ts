import {
  type AnyDB,
  contentSnapshots,
  deleteProject,
  findProjectById,
  insertPersonalNamespace,
  insertProject,
  namespaceMemberships,
  projectGrants,
  projects,
  updateYSchemaArtifactIdentity,
  upsertYSchemaArtifactVersion,
  yschemaArtifactVersions,
} from '@t3x-dev/storage';
import { sha256CompositionValue } from '@t3x-dev/yschema';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { setupTestDB } from './setup';

let db: AnyDB;
let cleanup: () => Promise<void>;
vi.mock('../lib/db', () => ({ getDB: () => Promise.resolve(db) }));

import { ensureBuiltInYSchemaArtifacts } from '../lib/yschema-artifact-registry';
import { authMiddleware } from '../middleware/auth';
import { contentSnapshotRoutes } from '../routes/content-snapshots.openapi';
import { exploreRoutes } from '../routes/explore.openapi';
import { schemaStudioRoutes } from '../routes/schema-studio.openapi';
import { yschemaCompositionRoutes } from '../routes/yschema-composition.openapi';
import type { AppEnv } from '../types';

const app = new Hono<{ Variables: { apiKey: unknown } }>();
app.use('*', async (c, next) => {
  c.set('apiKey', {
    id: 'explorer',
    user_id: 'explorer',
    principal_kind: 'human',
    project_id: null,
    transition_scopes: [],
  });
  return next();
});
app.route('/', exploreRoutes);
app.route('/', schemaStudioRoutes);
let publicId: string;
let ownId: string;
let sourceId: string;
let hash: string;
const sourceManifest = {
  apiVersion: 'test/v1',
  canonicalName: 'explore-test/example',
  version: '1.0.0',
  license: 'MIT',
  readme: '# Published definition',
  contribution: { nodes: {} },
};
const requestRelease = (overrides: Record<string, string> = {}) =>
  app.request(
    `/v1/explore/schema-release?${new URLSearchParams({ canonicalName: sourceManifest.canonicalName, version: '1.0.0', expectedHash: hash, sourceProjectId: sourceId, ...overrides })}`
  );
beforeAll(async () => {
  const setup = await setupTestDB();
  db = setup.db;
  cleanup = setup.cleanup;
  const publicProject = await insertProject(db, {
    name: 'public-explore-project',
    ownerId: 'publisher',
    metadata: { description: 'A garden project', secret: 'NEVER_PUBLIC' },
    repositoryProfile: { readme: '# Garden', tags: ['plants'] },
  });
  publicId = publicProject.projectId;
  await db.update(projects).set({ visibility: 'public' }).where(eq(projects.projectId, publicId));
  ownId = (await insertProject(db, { name: 'editable-project', ownerId: 'explorer' })).projectId;
  sourceId = (await insertProject(db, { name: 'schema-source', ownerId: 'explorer' })).projectId;
  const readOnly = await insertProject(db, { name: 'readonly-project', ownerId: 'someone-else' });
  await db.insert(projectGrants).values({
    grantId: 'explore-readonly',
    projectId: readOnly.projectId,
    namespaceId: readOnly.namespaceId!,
    principalKind: 'human',
    principalId: 'explorer',
    role: 'viewer',
    status: 'active',
  });
  const hidden = await insertProject(db, { name: 'not-public-project', ownerId: 'someone-else' });
  await db
    .update(projects)
    .set({ visibility: 'unlisted' })
    .where(eq(projects.projectId, hidden.projectId));
  const deleted = await insertProject(db, { name: 'deleted-public', ownerId: 'publisher' });
  await db
    .update(projects)
    .set({ visibility: 'public' })
    .where(eq(projects.projectId, deleted.projectId));
  await deleteProject(db, deleted.projectId);
  hash = await sha256CompositionValue(sourceManifest);
  await upsertYSchemaArtifactVersion(db, {
    artifact_id: 'explore-source',
    artifact_version_id: 'explore-source-1',
    canonical_name: sourceManifest.canonicalName,
    version: '1.0.0',
    family: 'custom',
    kind: 'schema',
    visibility: 'community',
    owner_project_id: sourceId,
    status: 'published',
    manifest_json: sourceManifest,
    artifact_hash: hash,
    path_count: 0,
    provides: [],
    requires: [],
  });
});
afterAll(async () => cleanup?.());
it('exposes only public nondeleted introductions, filters before paging, and never grants State access', async () => {
  const response = await app.request('/v1/explore/projects?tag=plants&q=garden&limit=1');
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const page = (await response.json()).data;
  expect(page.items).toHaveLength(1);
  expect(page.items[0]).toMatchObject({
    projectId: publicId,
    tags: ['plants'],
    repositoryPath: null,
  });
  expect(JSON.stringify(page)).not.toMatch(/NEVER_PUBLIC|readme|metadata/);
  const detail = await app.request(`/v1/explore/projects/${publicId}`);
  const introduced = (await detail.json()).data;
  expect(introduced).toMatchObject({
    readme: '# Garden',
    repositoryPath: null,
    access: {
      readable: ['overview', 'published-schemas', 'published-content'],
      actions: [],
    },
  });
  expect(JSON.stringify(introduced)).not.toContain('NEVER_PUBLIC');
  const all = (await (await app.request('/v1/explore/projects')).json()).data;
  expect(all.items.map((p: { projectId: string }) => p.projectId)).toEqual([publicId]);
  expect((await app.request(`/v1/explore/projects/${ownId}`)).status).toBe(404);
  expect((await app.request('/v1/explore/projects?cursor=not-valid')).status).toBe(400);
});
it('projects current repository rights without widening the public introduction', async () => {
  const grantId = 'explore-public-access';
  await db.insert(projectGrants).values({
    grantId,
    projectId: publicId,
    namespaceId: (await findProjectById(db, publicId))!.namespaceId!,
    principalKind: 'human',
    principalId: 'explorer',
    role: 'viewer',
    status: 'active',
  });
  try {
    const detail = async () =>
      (await (await app.request(`/v1/explore/projects/${publicId}`)).json()).data;
    expect(await detail()).toMatchObject({
      access: {
        readable: [
          'overview',
          'published-schemas',
          'published-content',
          'state',
          'branches',
          'history',
        ],
        actions: [],
      },
      repositoryPath: `/project/${publicId}`,
    });
    await db
      .update(projectGrants)
      .set({ role: 'editor' })
      .where(eq(projectGrants.grantId, grantId));
    expect((await detail()).access.actions).toEqual(['edit-repository']);
    await db.update(projectGrants).set({ role: 'admin' }).where(eq(projectGrants.grantId, grantId));
    expect((await detail()).access.actions).toEqual(['edit-repository', 'open-settings']);
    await db
      .update(projectGrants)
      .set({ status: 'revoked', revokedAt: new Date() })
      .where(eq(projectGrants.grantId, grantId));
    expect(await detail()).toMatchObject({
      repositoryPath: null,
      access: { readable: ['overview', 'published-schemas', 'published-content'], actions: [] },
    });
  } finally {
    await db.delete(projectGrants).where(eq(projectGrants.grantId, grantId));
  }
});
it('keeps public Project tag and description searches identical for visitors and members', async () => {
  const namespace = await insertPersonalNamespace(db, { slug: 'search-space' });
  const description = `VisibleStart ${'x'.repeat(4096)} HIDDEN_SUFFIX`;
  const project = await insertProject(db, {
    name: 'search-identity-project',
    ownerId: 'publisher',
    namespaceId: namespace.namespaceId,
    metadata: { description },
    repositoryProfile: { readme: '', tags: [' CaseLabel ', 'caselabel', 'Reseach'] },
  });
  await db
    .update(projects)
    .set({
      visibility: 'public',
      metadataJson: JSON.stringify({
        description,
        repository_profile: { readme: '', tags: [' CaseLabel ', 'CASELABEL', 'Reseach'] },
      }),
    })
    .where(eq(projects.projectId, project.projectId));
  try {
    const base = '/v1/public/explore/projects';
    const guest = (await (await app.request(`${base}/${project.projectId}`)).json()).data;
    const member = (await (await app.request(`/v1/explore/projects/${project.projectId}`)).json())
      .data;
    expect(guest.tags).toEqual(['CaseLabel', 'Reseach']);
    expect(member.description).toBe(guest.description);
    expect(guest.namespace).toBe('search-space');
    expect(guest.description).not.toContain('HIDDEN_SUFFIX');
    for (const route of [base, '/v1/explore/projects']) {
      const filtered = (await (await app.request(`${route}?tag=caselabel&q=VisibleStart`)).json())
        .data;
      expect(filtered.items.map((item: { projectId: string }) => item.projectId)).toEqual([
        project.projectId,
      ]);
      const hidden = (await (await app.request(`${route}?q=HIDDEN_SUFFIX`)).json()).data;
      expect(hidden.items).toEqual([]);
      const publisher = (await (await app.request(`${route}?q=search-space`)).json()).data;
      expect(publisher.items.map((item: { projectId: string }) => item.projectId)).toEqual([
        project.projectId,
      ]);
    }
    expect(
      (await (await app.request('/v1/public/explore/tags?type=projects&q=caselabel')).json()).data
        .items
    ).toEqual(['CaseLabel']);
  } finally {
    await db.delete(projects).where(eq(projects.projectId, project.projectId));
  }
});
it('serves guest introductions and published registry definitions through the authenticated deployment', async () => {
  const anon = new Hono<AppEnv>();
  anon.use('*', authMiddleware);
  anon.route('/api', exploreRoutes);
  anon.route('/api', contentSnapshotRoutes);
  anon.route('/api', yschemaCompositionRoutes);
  vi.stubEnv('AUTH_DISABLED', 'false');
  const base = '/api/v1/public/explore';
  try {
    const publisher = await insertPersonalNamespace(db, { slug: 'schema-publisher' });
    const projectsPage = await (await anon.request(`${base}/projects`)).json();
    expect(projectsPage.data.items.map((item: { projectId: string }) => item.projectId)).toEqual([
      publicId,
    ]);
    const projectTags = await anon.request(`${base}/tags?type=projects&q=PLA`);
    expect(projectTags.status).toBe(200);
    expect((await projectTags.json()).data.items).toEqual(['plants']);
    const introduced = await (await anon.request(`${base}/projects/${publicId}`)).json();
    expect(introduced.data).toMatchObject({
      projectId: publicId,
      readme: '# Garden',
      repositoryPath: null,
    });
    expect(JSON.stringify(introduced)).not.toContain('NEVER_PUBLIC');
    expect((await anon.request(`${base}/projects/${ownId}`)).status).toBe(404);
    expect((await anon.request('/api/v1/explore/schema-targets')).status).toBe(401);
    expect((await anon.request(`${base}/projects`, { method: 'POST' })).status).toBe(401);

    const publish = async (name: string, status: 'draft' | 'published') => {
      const manifest = {
        ...sourceManifest,
        canonicalName: name,
        contribution: {
          nodes: {
            record: {
              required: true,
              slots: {
                owner: { type: 'string', minLength: 1, default: 'PRIVATE_DEFAULT' },
                count: { type: 'integer', minimum: 0, enum: [0, 1] },
              },
              children: { child: { repeated: true, slots: { label: { type: 'string' } } } },
            },
          },
        },
        blueprint: { authoring: { workspaceId: 'PRIVATE_WORKSPACE' } },
        registry: { sourceProjectId: 'PRIVATE_SOURCE', releaseNotes: 'First release' },
        starter: { hidden: 'PRIVATE_STARTER' },
      };
      const artifactHash = await sha256CompositionValue(manifest);
      await upsertYSchemaArtifactVersion(db, {
        artifact_id: name,
        artifact_version_id: `${name}-1`,
        canonical_name: name,
        version: '1.0.0',
        family: 'custom',
        kind: 'schema',
        visibility: 'community',
        publisher_namespace_id: publisher.namespaceId,
        status,
        manifest_json: manifest,
        artifact_hash: artifactHash,
        path_count: 1,
        provides: [],
        requires: [],
      });
      return artifactHash;
    };
    const name = 'visitor/public-release';
    const artifactHash = await publish(name, 'published');
    await publish('visitor/draft-release', 'draft');
    const exactSchema = { canonicalName: name, version: '1.0.0', artifactHash };
    await db.insert(contentSnapshots).values([
      {
        snapshotId: 'e06-public-case',
        namespaceId: publisher.namespaceId,
        sourceProjectId: publicId,
        commitDigest: `sha256:${'1'.repeat(64)}`,
        stateDigest: `sha256:${'2'.repeat(64)}`,
        previewDigest: `sha256:${'3'.repeat(64)}`,
        showSource: true,
        title: 'Public case',
        summary: 'Visible source',
        tags: [],
        bodyFormat: 't3x.semantic-content/v1',
        body: { trees: [], relations: [] },
        bodyHash: `sha256:${'4'.repeat(64)}`,
        schemaStatus: 'bound',
        schemaHash: artifactHash,
        schemaRelease: exactSchema,
        publishedBy: 'test',
      },
      {
        snapshotId: 'e06-private-source-case',
        namespaceId: publisher.namespaceId,
        sourceProjectId: sourceId,
        commitDigest: `sha256:${'5'.repeat(64)}`,
        stateDigest: `sha256:${'6'.repeat(64)}`,
        previewDigest: `sha256:${'7'.repeat(64)}`,
        showSource: true,
        title: 'Private source case',
        summary: 'Hidden source',
        tags: [],
        bodyFormat: 't3x.semantic-content/v1',
        body: { trees: [], relations: [] },
        bodyHash: `sha256:${'8'.repeat(64)}`,
        schemaStatus: 'bound',
        schemaHash: artifactHash,
        schemaRelease: exactSchema,
        publishedBy: 'test',
      },
    ]);
    const list = await (
      await anon.request(`${base}/catalog?publisher=schema-publisher&limit=1`)
    ).json();
    expect(
      list.data.items.map(
        (item: { identity: { canonicalName: string } }) => item.identity.canonicalName
      )
    ).toEqual([name]);
    expect(list.data.items[0].identity.publisher).toBe('schema-publisher');
    expect(
      (await (await anon.request(`${base}/catalog?publisher=visitor`)).json()).data.items
    ).toEqual([]);
    expect(list.data.has_more).toBe(false);
    const projectOwned = await (
      await anon.request(`${base}/catalog?canonical_name=${sourceManifest.canonicalName}`)
    ).json();
    expect(projectOwned.data.items).toEqual([]);
    const query = new URLSearchParams({ canonicalName: name, version: '1.0.0' });
    const address = `${base}/schema-release?${query}`;
    const released = await (await anon.request(address)).json();
    expect(released.data).toMatchObject({
      artifactHash,
      readme: '# Published definition',
      manifest: {
        contribution: {
          nodes: {
            record: {
              required: true,
              slots: {
                owner: { type: 'string', minLength: 1 },
                count: { type: 'integer', minimum: 0, enum: [0, 1] },
              },
              children: { child: { repeated: true } },
            },
          },
        },
        registry: { releaseNotes: 'First release' },
      },
      item: { presentationRef: null, identity: { ownerProjectId: null } },
    });
    const cases = Object.fromEntries(
      released.data.contentCases.map((entry: { snapshotId: string }) => [entry.snapshotId, entry])
    );
    expect(cases['e06-private-source-case']).toMatchObject({ sourceProject: null });
    expect(cases['e06-public-case']).toMatchObject({ sourceProject: { projectId: publicId } });
    const readContent = async () =>
      (await (await anon.request(`${base}/content/e06-public-case`)).json()).data;
    expect(await readContent()).toMatchObject({
      schemaStatus: 'bound',
      schemaRelease: exactSchema,
      sourceProject: { projectId: publicId },
    });
    await db
      .update(projects)
      .set({ visibility: 'private' })
      .where(eq(projects.projectId, publicId));
    expect(await readContent()).toMatchObject({
      schemaRelease: exactSchema,
      sourceProject: null,
    });
    const hiddenSource = (await (await anon.request(address)).json()).data.contentCases;
    expect(
      hiddenSource.find((entry: { snapshotId: string }) => entry.snapshotId === 'e06-public-case')
    ).toMatchObject({ sourceProject: null });
    await db.update(projects).set({ visibility: 'public' }).where(eq(projects.projectId, publicId));
    await db
      .update(yschemaArtifactVersions)
      .set({ status: 'draft' })
      .where(eq(yschemaArtifactVersions.artifactVersionId, `${name}-1`));
    expect(await readContent()).toMatchObject({
      schemaStatus: 'bound',
      schemaRelease: null,
    });
    await db
      .update(yschemaArtifactVersions)
      .set({ status: 'published' })
      .where(eq(yschemaArtifactVersions.artifactVersionId, `${name}-1`));
    expect(JSON.stringify(released.data)).not.toContain('PRIVATE_');
    expect((await anon.request(`${address}&expectedHash=sha256:${'0'.repeat(64)}`)).status).toBe(
      404
    );
    expect((await anon.request(`${address}&sourceProjectId=${sourceId}`)).status).toBe(400);
    expect(
      (
        await anon.request(
          `${base}/schema-release?canonicalName=${sourceManifest.canonicalName}&version=1.0.0&expectedHash=${hash}`
        )
      ).status
    ).toBe(404);
    expect((await anon.request(`${base}/collections`)).status).toBe(200);

    await ensureBuiltInYSchemaArtifacts(db);
    const picks = await (
      await anon.request(`${base}/catalog?selection=editor-picks&limit=1`)
    ).json();
    const first = picks.data.items[0];
    const starter = await (
      await anon.request(
        `${base}/schema-release?${new URLSearchParams({ canonicalName: first.identity.canonicalName, version: first.release.version, expectedHash: first.release.hash })}`
      )
    ).json();
    expect(starter.data.manifest.starter).toBeDefined();
    expect(starter.data.manifest.contribution.nodes).toBeDefined();
    await db.delete(contentSnapshots).where(eq(contentSnapshots.schemaHash, artifactHash));
  } finally {
    vi.unstubAllEnvs();
  }
});
it('limits visitor search to the description actually shown in the introduction', async () => {
  for (const description of [
    { note: 'private-structured-value' },
    `${'🌱'.repeat(4096)}private-long-suffix`,
  ]) {
    const project = await insertProject(db, {
      name: `visitor-description-${typeof description}`,
      metadata: { description },
    });
    await db
      .update(projects)
      .set({ visibility: 'public' })
      .where(eq(projects.projectId, project.projectId));
    try {
      const page = await (await app.request('/v1/public/explore/projects?q=private-')).json();
      expect(page.data.items).toEqual([]);
      const intro = await (
        await app.request(`/v1/public/explore/projects/${project.projectId}`)
      ).json();
      expect(intro.data.description).toBe(typeof description === 'string' ? '🌱'.repeat(4096) : '');
    } finally {
      await deleteProject(db, project.projectId);
    }
  }
});
it('pages editable destinations without selecting readonly projects and rechecks write authority', async () => {
  const first = (await (await app.request('/v1/explore/schema-targets?limit=1')).json()).data;
  expect(first.items).toHaveLength(1);
  expect(first.has_more).toBe(true);
  const second = (
    await (
      await app.request(
        `/v1/explore/schema-targets?limit=1&cursor=${encodeURIComponent(first.next_cursor)}`
      )
    ).json()
  ).data;
  expect(
    new Set([...first.items, ...second.items].map((p: { projectId: string }) => p.projectId))
  ).toEqual(new Set([ownId, sourceId]));
  const searched = (await (await app.request('/v1/explore/schema-targets?q=readonly')).json()).data;
  expect(searched.items).toEqual([]);
  const body = {
    canonicalName: sourceManifest.canonicalName,
    version: '1.0.0',
    expectedHash: hash,
    sourceProjectId: sourceId,
  };
  const add = (input = body) =>
    app.request(`/v1/projects/${ownId}/schema-studio/candidates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  const one = (await (await add()).json()).data;
  const two = (await (await add()).json()).data;
  expect(one).toBeDefined();
  expect(two).toEqual(one);
  expect((await add({ ...body, expectedHash: `sha256:${'0'.repeat(64)}` })).status).toBe(409);
  expect((await add({ ...body, version: '2.0.0' })).status).toBe(404);
  const membership = await db
    .select()
    .from(namespaceMemberships)
    .where(eq(namespaceMemberships.principalId, 'explorer'));
  await db
    .update(namespaceMemberships)
    .set({ role: 'viewer' })
    .where(eq(namespaceMemberships.membershipId, membership[0].membershipId));
  expect((await add()).status).toBe(403);
  expect((await (await app.request('/v1/explore/schema-targets')).json()).data.items).toEqual([]);
  await db
    .update(namespaceMemberships)
    .set({ role: 'owner' })
    .where(eq(namespaceMemberships.membershipId, membership[0].membershipId));
});
it('reads exact releases without a destination and rejects mismatches, revocation and archival', async () => {
  const response = await requestRelease();
  expect(response.status).toBe(200);
  expect((await response.json()).data).toMatchObject({
    artifactHash: hash,
    readme: '# Published definition',
  });
  expect((await requestRelease({ expectedHash: `sha256:${'0'.repeat(64)}` })).status).toBe(404);
  expect((await requestRelease({ version: 'latest' })).status).toBe(400);
  expect((await requestRelease({ sourceProjectId: publicId })).status).toBe(404);
  await db
    .update(namespaceMemberships)
    .set({ status: 'revoked', revokedAt: new Date() })
    .where(eq(namespaceMemberships.principalId, 'explorer'));
  expect((await requestRelease()).status).toBe(404);
  await db
    .update(namespaceMemberships)
    .set({ status: 'active', revokedAt: null })
    .where(eq(namespaceMemberships.principalId, 'explorer'));
  await db
    .update(yschemaArtifactVersions)
    .set({ manifestJson: { ...sourceManifest, readme: 'Tampered content' } })
    .where(eq(yschemaArtifactVersions.artifactVersionId, 'explore-source-1'));
  expect((await requestRelease()).status).toBe(404);
  await db
    .update(yschemaArtifactVersions)
    .set({ manifestJson: sourceManifest })
    .where(eq(yschemaArtifactVersions.artifactVersionId, 'explore-source-1'));
  await updateYSchemaArtifactIdentity(db, {
    artifact_id: 'explore-source',
    project_id: sourceId,
    if_revision: 1,
    lifecycle_status: 'archived',
  });
  expect((await requestRelease()).status).toBe(404);
});
it('reads an exact public release by name and version without trusting a caller-supplied hash', async () => {
  const canonicalName = 'explore-test/public-example';
  const publish = async (version: string) => {
    const manifest = { ...sourceManifest, canonicalName, version, readme: `# Version ${version}` };
    const artifactHash = await sha256CompositionValue(manifest);
    await upsertYSchemaArtifactVersion(db, {
      artifact_id: 'explore-public-example',
      artifact_version_id: `explore-public-example-${version}`,
      canonical_name: canonicalName,
      version,
      family: 'custom',
      kind: 'schema',
      visibility: 'community',
      status: 'published',
      manifest_json: manifest,
      artifact_hash: artifactHash,
      path_count: 0,
      provides: [],
      requires: [],
    });
    return artifactHash;
  };
  const first = await publish('1.0.0');
  const second = await publish('2.0.0');
  const request = (query: Record<string, string> = {}) =>
    app.request(
      `/v1/explore/schema-release?${new URLSearchParams({ canonicalName, version: '1.0.0', ...query })}`
    );
  const exact = await request();
  expect(exact.status).toBe(200);
  expect((await exact.json()).data).toMatchObject({
    artifactHash: first,
    readme: '# Version 1.0.0',
  });
  expect((await request({ expectedHash: first })).status).toBe(200);
  expect((await request({ expectedHash: second })).status).toBe(404);
  expect((await request({ version: '3.0.0' })).status).toBe(404);
  expect((await request({ sourceProjectId: sourceId })).status).toBe(400);
  await db
    .update(yschemaArtifactVersions)
    .set({ manifestJson: { ...sourceManifest, canonicalName, readme: 'Tampered' } })
    .where(eq(yschemaArtifactVersions.artifactVersionId, 'explore-public-example-1.0.0'));
  expect((await request()).status).toBe(404);
});
it('withdraws the public detail and directory as soon as visibility changes', async () => {
  await db.update(projects).set({ visibility: 'private' }).where(eq(projects.projectId, publicId));
  expect((await app.request(`/v1/explore/projects/${publicId}`)).status).toBe(404);
  expect((await (await app.request('/v1/explore/projects')).json()).data.items).toEqual([]);
});
