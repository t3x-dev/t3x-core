import { SchemaCatalogPageSchema } from '@t3x-dev/api-client';
import {
  type AnyDB,
  deleteProject,
  insertPersonalNamespace,
  insertProject,
  listPublicCatalogTagSuggestions,
  listYSchemaCatalogReleases,
  projects,
  updateProject,
  updateYSchemaArtifactIdentity,
  upsertYSchemaArtifactVersion,
} from '@t3x-dev/storage';
import { eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { yschemaArtifacts, yschemaArtifactVersions } from '../../../storage/src/schema';
import { getDB } from '../lib/db';
import * as registry from '../lib/yschema-artifact-registry';
import { setupTestDB, testData } from './setup';

let db: AnyDB;
let cleanup: () => Promise<void>;
let projectId: string;
let otherProjectId: string;
let publisherNamespaceId: string;
vi.mock('../lib/db', () => ({ getDB: vi.fn(() => Promise.resolve(db)) }));

import { yschemaCompositionRoutes } from '../routes/yschema-composition.openapi';

const app = new Hono();
app.route('/', yschemaCompositionRoutes);
let sequence = 0;
async function publish(
  name: string,
  options: {
    version?: string;
    status?: 'active' | 'published' | 'draft' | 'deprecated';
    owner?: string;
    visibility?: 'official' | 'community' | 'team' | 'private';
    tags?: string[];
    provides?: string[];
    kind?: 'schema' | 'core' | 'module';
    namespace?: string;
    registry?: Record<string, string>;
    creator?: string;
    canonicalName?: string;
  } = {}
) {
  const version = options.version ?? '1.0.0';
  const result = await upsertYSchemaArtifactVersion(db, {
    artifact_id: `catalog-${name}`,
    artifact_version_id: `catalog-${name}-${version}`,
    canonical_name: options.canonicalName ?? `catalog/${name}`,
    display_name: `Display ${name}`,
    description: 'A faithful author description',
    family: 'custom-world',
    kind: options.kind ?? 'schema',
    tags: options.tags ?? ['research', 'ecosystem:custom-tool'],
    visibility: options.visibility ?? 'community',
    owner_project_id: options.owner,
    publisher_namespace_id: options.namespace ?? (options.owner ? undefined : publisherNamespaceId),
    created_by: options.creator,
    version,
    status: options.status ?? 'published',
    manifest_json: {
      ...(options.registry ? { registry: options.registry } : {}),
      license: 'Apache-2.0',
      contribution: {
        nodes: {
          service: {
            slots: {
              image: { type: 'string', default: 'PRIVATE_DEFAULT_NEVER_INDEX' },
              ports: { type: 'array' },
            },
          },
        },
      },
      readme: 'PRIVATE_README_NEVER_INDEX',
      resources: [{ base64: 'PRIVATE_RESOURCE_NEVER_INDEX' }],
      starter: { secret: 'PRIVATE_STARTER_NEVER_INDEX' },
    },
    artifact_hash: `sha256:${(++sequence).toString(16).padStart(64, '0')}`,
    path_count: 3,
    provides: options.provides ?? [],
    requires: ['declared.input'],
  });
  // Same timestamps exercise the immutable version-id tiebreaker.
  await db
    .update(yschemaArtifactVersions)
    .set({ createdAt: new Date('2026-01-01T00:00:00Z') })
    .where(eq(yschemaArtifactVersions.artifactVersionId, result.artifactVersionId));
  return result;
}
beforeAll(async () => {
  const setup = await setupTestDB();
  db = setup.db;
  cleanup = setup.cleanup;
  expect(await registry.ensureBuiltInYSchemaArtifacts(db)).toBeGreaterThan(0);
  publisherNamespaceId = (await insertPersonalNamespace(db, { slug: 'catalog' })).namespaceId;
  projectId = (
    await insertProject(db, {
      ...testData.project({ name: 'Catalog owner' }),
      ownerId: 'catalog-owner',
    })
  ).projectId;
  otherProjectId = (
    await insertProject(db, {
      ...testData.project({ name: 'Other catalog' }),
      ownerId: 'other-owner',
    })
  ).projectId;
  await publish('public', { provides: ['declared.preview', 'declared.extra'], kind: 'module' });
  await publish('public', { version: '2.0.0', provides: ['declared.preview'], kind: 'module' });
  await publish('public', { version: '3.0.0', status: 'draft', kind: 'module' });
  await publish('private', { owner: projectId, visibility: 'private' });
  await publish('team', { owner: projectId, visibility: 'team' });
  await publish('other', { owner: otherProjectId, visibility: 'private' });
  await publish('draft', { status: 'draft' });
  await publish('deprecated', { status: 'deprecated' });
  const archived = await publish('archived', { owner: projectId });
  await updateYSchemaArtifactIdentity(db, {
    artifact_id: archived.artifactId,
    project_id: projectId,
    if_revision: 1,
    lifecycle_status: 'archived',
  });
  const deleted = (await insertProject(db, testData.project({ name: 'Deleted catalog' })))
    .projectId;
  await publish('deleted-owner', { owner: deleted });
  await deleteProject(db, deleted);
  await publish('tag-only', { tags: ['declared.preview', 'kubernetes', 'research'] });
  await publish('literal_%', { tags: ['custom-tag'] });
});

afterAll(async () => cleanup?.());

async function page(query = '', project?: string) {
  const path = project ? `/v1/projects/${project}/yschema/catalog` : '/v1/yschema/catalog';
  const response = await app.request(
    `${path}?${project ? 'family=custom-world' : 'publisher=catalog'}&${query}`
  );
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  return SchemaCatalogPageSchema.parse((await response.json()).data);
}
async function browsePage(query = '') {
  const response = await app.request(
    `/v1/public/explore/catalog?publisher=catalog&group=artifact&${query}`
  );
  expect(response.status).toBe(200);
  return SchemaCatalogPageSchema.parse((await response.json()).data);
}
it('groups public Browse by artifact before pagination and keeps exact release versions', async () => {
  const expected = (await browsePage()).items;
  expect(expected.map((item) => item.identity.canonicalName).sort()).toEqual([
    'catalog/literal_%',
    'catalog/public',
    'catalog/tag-only',
  ]);
  expect(
    expected.find((item) => item.identity.canonicalName === 'catalog/public')?.release.version
  ).toBe('2.0.0');
  let current = await browsePage('limit=1');
  const seen = [...current.items];
  while (current.has_more) {
    current = await browsePage(`limit=1&cursor=${encodeURIComponent(current.next_cursor!)}`);
    seen.push(...current.items);
  }
  expect(seen.map((item) => item.release.artifactVersionId)).toEqual(
    expected.map((item) => item.release.artifactVersionId)
  );
  expect(new Set(seen.map((item) => item.identity.artifactId)).size).toBe(seen.length);
  expect((await browsePage('kind=core')).items).toHaveLength(0);
});
it('seeds once and serves public and project catalogs without registry initialization', async () => {
  expect(await registry.ensureBuiltInYSchemaArtifacts(db)).toBe(0);
  const initialize = vi.spyOn(registry, 'ensureBuiltInYSchemaArtifacts');
  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql`SET TRANSACTION READ ONLY`);
      vi.mocked(getDB).mockResolvedValueOnce(tx).mockResolvedValueOnce(tx);
      await Promise.all([page(), page('', projectId)]);
    });
    expect(initialize).not.toHaveBeenCalled();
  } finally {
    initialize.mockRestore();
  }
});
it('returns only visible, active-identity published releases, without manifests or draft versions', async () => {
  const result = await page();
  expect(result.items.map((item) => item.identity.canonicalName).sort()).toEqual([
    'catalog/literal_%',
    'catalog/public',
    'catalog/public',
    'catalog/tag-only',
  ]);
  expect(JSON.stringify(result)).not.toContain('NEVER_INDEX');
  const releases = result.items.filter((item) => item.identity.canonicalName === 'catalog/public');
  expect(releases.map((item) => item.release.version).sort()).toEqual(['1.0.0', '2.0.0']);
  expect(new Set(releases.map((item) => item.release.hash)).size).toBe(2);
  expect(releases[0]).toMatchObject({
    contentKind: 'definition',
    validation: 'not-run',
    license: 'Apache-2.0',
  });
});
it('includes only this project’s private/team releases and keeps public scope independent', async () => {
  const result = await page('', projectId);
  expect(result.items.map((item) => item.identity.canonicalName)).toEqual(
    expect.arrayContaining(['catalog/private', 'catalog/team'])
  );
  expect(result.items.map((item) => item.identity.canonicalName)).not.toContain('catalog/other');
  expect((await page()).items.every((item) => item.identity.visibility === 'community')).toBe(true);
});
it('applies search, literal wildcard escaping and facets before pagination', async () => {
  expect(
    (
      await page(
        'q=faithful&kind=module&tags=research&ecosystem=custom-tool&family=custom-world&format=yaml&limit=1'
      )
    ).items
  ).toHaveLength(1);
  expect((await page('q=Display%20public')).items).toHaveLength(2);
  expect((await page('q=%25')).items.map((item) => item.identity.canonicalName)).toEqual([
    'catalog/literal_%',
  ]);
  expect((await page('tags=research,ecosystem:custom-tool')).items).toHaveLength(2);
  expect((await page('q=PRIVATE_README_NEVER_INDEX')).items).toHaveLength(0);
  expect((await page('ecosystem=not-declared')).items).toHaveLength(0);
});
it('uses version declarations for capabilities; tags never create runtime claims', async () => {
  const result = await page('capability=declared.preview');
  expect(result.items).toHaveLength(2);
  expect(result.items.every((item) => item.identity.canonicalName === 'catalog/public')).toBe(true);
  expect(
    result.items.map(({ release, definition }) => [release.version, definition.provides])
  ).toEqual([
    ['2.0.0', ['declared.preview']],
    ['1.0.0', ['declared.extra', 'declared.preview']],
  ]);
  expect(result.items.map((item) => item.definition.requires)).toEqual([
    ['declared.input'],
    ['declared.input'],
  ]);
  const tagOnly = (await page('tags=declared.preview')).items[0];
  expect(tagOnly.definition.provides).toEqual([]);
  expect(tagOnly.validation).toBe('not-run');
  expect('renderer' in tagOnly).toBe(false);
});
it('pages equal timestamps exactly once across versions', async () => {
  const first = await page('limit=1');
  const item = first.items[0];
  const expected = (await page()).items.map((row) => row.release.artifactVersionId);
  let current = first;
  const seen = [...current.items.map((row) => row.release.artifactVersionId)];
  while (current.has_more) {
    current = await page(`limit=1&cursor=${encodeURIComponent(current.next_cursor!)}`);
    seen.push(...current.items.map((row) => row.release.artifactVersionId));
  }
  expect(seen).toEqual(expected);
  expect(new Set(seen).size).toBe(seen.length);
  expect(current.next_cursor).toBeNull();
  expect(item.release.artifactVersionId).toBeTruthy();
});
it('reflects metadata edits immediately without changing immutable release identity', async () => {
  const before = (await page('', projectId)).items.find(
    (item) => item.identity.canonicalName === 'catalog/private'
  )!;
  await updateYSchemaArtifactIdentity(db, {
    artifact_id: before.identity.artifactId,
    project_id: projectId,
    if_revision: before.identity.metadataRevision,
    description: 'Updated catalog wording',
    tags: ['my-new-tag'],
  });
  const after = (await page('q=Updated%20catalog&tags=my-new-tag', projectId)).items[0];
  expect(after.release).toEqual(before.release);
  expect(after.identity.metadataRevision).toBe(before.identity.metadataRevision + 1);
});
it('curated aliases are optional tag filters; arbitrary tags remain searchable', async () => {
  const collections = await app.request('/v1/yschema/catalog/collections');
  expect(
    (await collections.json()).data.items.find((item: { id: string }) => item.id === 'science').tags
  ).toContain('research');
  expect((await page('collection=science')).items).toHaveLength(3);
  expect((await page('tags=custom-tag')).items).toHaveLength(1);
});
it('rejects malformed filters and cursors instead of silently widening the search', async () => {
  for (const query of [
    'cursor=bad',
    'format=exe',
    'limit=0',
    'collection=unknown',
    'project_id=other',
    'tags=' + Array(17).fill('x').join(','),
  ]) {
    expect((await app.request(`/v1/yschema/catalog?${query}`)).status).toBe(400);
  }
  await expect(listYSchemaCatalogReleases(db, { cursor: 'bad' })).rejects.toThrow('Invalid cursor');
});
it('enforces real project authority with auth enabled, including cursor reuse and missing projects', async () => {
  const owner = new Hono();
  owner.use('*', async (c, next) => {
    c.set('apiKey', { user_id: 'catalog-owner', principal_kind: 'human', project_id: null });
    await next();
  });
  owner.route('/', yschemaCompositionRoutes);
  const cursor = (await page('limit=1', projectId)).next_cursor!;
  const prior = process.env.AUTH_DISABLED;
  process.env.AUTH_DISABLED = 'false';
  try {
    expect((await app.request(`/v1/projects/${projectId}/yschema/catalog`)).status).toBe(403);
    expect((await owner.request(`/v1/projects/${projectId}/yschema/catalog`)).status).toBe(200);
    expect(
      (await owner.request(`/v1/projects/${otherProjectId}/yschema/catalog?cursor=${cursor}`))
        .status
    ).toBe(403);
    expect((await owner.request('/v1/projects/missing/yschema/catalog')).status).toBe(404);
    const publicResponse = await owner.request(
      `/v1/yschema/catalog?publisher=catalog&cursor=${cursor}`
    );
    const publicPage = SchemaCatalogPageSchema.parse((await publicResponse.json()).data);
    expect(publicPage.items.every((item) => item.identity.visibility === 'community')).toBe(true);
  } finally {
    if (prior === undefined) delete process.env.AUTH_DISABLED;
    else process.env.AUTH_DISABLED = prior;
  }
});

it('uses declared release titles for legacy built-ins whose registry metadata is absent', async () => {
  const response = await app.request('/v1/yschema/catalog?publisher=t3x&q=PRD%20Core');
  expect(response.status).toBe(200);
  const result = SchemaCatalogPageSchema.parse((await response.json()).data);
  expect(result.items.some((item) => item.identity.displayName === 'PRD Core')).toBe(true);
  expect(result.items.every((item) => item.release.hash.startsWith('sha256:'))).toBe(true);
});

it('filters exact canonical names without broadening private release visibility', async () => {
  await publish('exact-name');
  await publish('exact-name-extra');
  await publish('private-exact', { owner: otherProjectId, visibility: 'private' });
  const response = await app.request('/v1/yschema/catalog?canonical_name=catalog%2Fexact-name');
  expect(response.status).toBe(200);
  expect(
    (await response.json()).data.items.map(
      (item: { identity: { canonicalName: string } }) => item.identity.canonicalName
    )
  ).toEqual(['catalog/exact-name']);
  const hidden = await app.request(
    `/v1/projects/${projectId}/yschema/catalog?canonical_name=catalog%2Fprivate-exact`
  );
  expect(hidden.status).toBe(200);
  expect((await hidden.json()).data.items).toEqual([]);
});

it('publishes original cross-domain starters with tags, license and reproducible manifest hashes', async () => {
  const { schemaEcosystemStarters } = await import('../lib/schema-ecosystem-starters');
  const { sha256CompositionValue } = await import('@t3x-dev/yschema');
  for (const module of schemaEcosystemStarters) {
    const response = await app.request(
      `/v1/yschema/catalog?canonical_name=${module.canonicalName}`
    );
    expect(response.status).toBe(200);
    const data = SchemaCatalogPageSchema.parse((await response.json()).data);
    expect(data.items).toHaveLength(1);
    expect(data.items[0]).toMatchObject({
      identity: { displayName: module.title, tags: module.tags, family: 'general' },
      release: { version: '1.0.0', hash: await sha256CompositionValue(module) },
      validation: 'not-run',
      license: 'Apache-2.0',
    });
    expect(JSON.stringify(data)).not.toContain(module.readme);
  }
  const response = await app.request(
    '/v1/yschema/catalog?collection=infrastructure&ecosystem=docker-compose'
  );
  expect(
    (await response.json()).data.items.map(
      (item: { identity: { canonicalName: string } }) => item.identity.canonicalName
    )
  ).toContain('t3x/compose-services');
  const workLife = await app.request('/v1/yschema/catalog?collection=work-life');
  expect(
    (await workLife.json()).data.items.map(
      (item: { identity: { canonicalName: string } }) => item.identity.canonicalName
    )
  ).toEqual(
    expect.arrayContaining(['t3x/product-brief', 't3x/care-checklist', 't3x/decision-record'])
  );
});

it('leaves the earlier starters out of Discover, and keeps them in the Schema library', async () => {
  const { libraryOnlyNames } = await import('../lib/schema-ecosystem-starters');
  expect(libraryOnlyNames).toContain('t3x/care-checklist');
  expect(libraryOnlyNames).toContain('t3x/esphome-power-management');
  const names = async (query: string) =>
    (
      await (await app.request(`/v1/public/explore/catalog?limit=100${query}`)).json()
    ).data.items.map(
      (item: { identity: { canonicalName: string } }) => item.identity.canonicalName
    );
  const discover = await names('&group=artifact');
  expect(discover).toEqual(
    expect.arrayContaining(['t3x/trip-plan', 't3x/product-plan', 't3x/kubernetes-app'])
  );
  for (const listed of [discover, await names('&q=checklist'), await names('&publisher=t3x')])
    expect(listed.filter((name: string) => libraryOnlyNames.includes(name))).toEqual([]);
  expect(await names('&view=library')).toEqual(expect.arrayContaining(libraryOnlyNames));
  expect(await names('&canonical_name=t3x%2Fcare-checklist')).toEqual(['t3x/care-checklist']);
});

it('keeps Browse readable when a published official starter hash no longer matches source', async () => {
  const [recorded] = await db
    .select()
    .from(yschemaArtifactVersions)
    .where(eq(yschemaArtifactVersions.artifactVersionId, 'ysa_t3x_prompt_pack_1_0_0'));
  expect(recorded).toBeTruthy();
  await db
    .update(yschemaArtifactVersions)
    .set({ artifactHash: `sha256:${'b'.repeat(64)}` })
    .where(eq(yschemaArtifactVersions.artifactVersionId, 'ysa_t3x_prompt_pack_1_0_0'));
  const response = await app.request('/v1/yschema/catalog?canonical_name=t3x%2Fprompt-pack');
  expect(response.status).toBe(200);
  expect(SchemaCatalogPageSchema.parse((await response.json()).data).items).toHaveLength(1);
  await db
    .update(yschemaArtifactVersions)
    .set({ artifactHash: recorded.artifactHash })
    .where(eq(yschemaArtifactVersions.artifactVersionId, 'ysa_t3x_prompt_pack_1_0_0'));
});

it('projects only bounded node and field names for discovery, without field values', async () => {
  const response = await app.request('/v1/yschema/catalog?q=catalog/public');
  const result = SchemaCatalogPageSchema.parse((await response.json()).data);
  expect(result.items[0]?.definition.nodes).toEqual([
    { path: 'service', slots: ['image', 'ports'] },
  ]);
  expect(JSON.stringify(result)).not.toContain('PRIVATE_DEFAULT_NEVER_INDEX');
});

it('serves reviewed exact public picks independently of recency and rejects mixed search', async () => {
  const response = await app.request('/v1/yschema/catalog?selection=editor-picks');
  expect(response.status).toBe(200);
  const page = SchemaCatalogPageSchema.parse((await response.json()).data);
  expect(page.items.map((item) => item.identity.canonicalName)).toEqual([
    't3x/trip-plan',
    't3x/product-plan',
    't3x/weekly-meeting',
    't3x/agent-skill',
    't3x/docker-compose',
    't3x/kubernetes-app',
  ]);
  expect(
    page.items.every((item) => item.editorial?.reason && item.release.version === '1.0.0')
  ).toBe(true);
  expect(page.has_more).toBe(false);
  const limited = await (
    await app.request('/v1/yschema/catalog?selection=editor-picks&limit=1')
  ).json();
  expect(limited.data.items).toHaveLength(1);
  expect((await app.request('/v1/yschema/catalog?selection=editor-picks&q=secret')).status).toBe(
    400
  );
  const before = page.items[0];
  const [pinned] = await db
    .select()
    .from(yschemaArtifactVersions)
    .where(eq(yschemaArtifactVersions.artifactVersionId, before.release.artifactVersionId));
  await db.insert(yschemaArtifactVersions).values({
    ...pinned,
    artifactVersionId: 'newer-editorial-test',
    version: '2.0.0',
    artifactHash: `sha256:${'a'.repeat(64)}`,
    createdAt: new Date(),
  });
  try {
    const unchanged = SchemaCatalogPageSchema.parse(
      (await (await app.request('/v1/yschema/catalog?selection=editor-picks')).json()).data
    );
    expect(unchanged.items[0]?.release.artifactVersionId).toBe(before.release.artifactVersionId);
  } finally {
    await db
      .delete(yschemaArtifactVersions)
      .where(eq(yschemaArtifactVersions.artifactVersionId, 'newer-editorial-test'));
  }
  await db
    .update(yschemaArtifacts)
    .set({ visibility: 'private' })
    .where(eq(yschemaArtifacts.artifactId, before.identity.artifactId));
  try {
    const hidden = (await (await app.request('/v1/yschema/catalog?selection=editor-picks')).json())
      .data;
    expect(
      hidden.items.some(
        (item: { identity: { artifactId: string } }) =>
          item.identity.artifactId === before.identity.artifactId
      )
    ).toBe(false);
  } finally {
    await db
      .update(yschemaArtifacts)
      .set({ visibility: 'official' })
      .where(eq(yschemaArtifacts.artifactId, before.identity.artifactId));
  }
});

it('pages exact public versions linked to a live public introduction and never guesses legacy provenance', async () => {
  const origin = await insertProject(db, { name: 'schema-work-origin', ownerId: 'work-publisher' });
  const id = origin.projectId;
  const query = async (cursor?: string) => {
    const params = new URLSearchParams({
      publicSourceProjectId: id,
      limit: '1',
      ...(cursor ? { cursor } : {}),
    });
    const response = await app.request(`/v1/public/explore/catalog?${params}`);
    expect(response.status).toBe(200);
    return SchemaCatalogPageSchema.parse((await response.json()).data);
  };
  const publishWork = (name: string, options: Parameters<typeof publish>[1]) =>
    publish(name, { ...options, canonicalName: `test-works/${name}` });
  const namespace = origin.namespaceId!;
  const registry = { publisherNamespaceId: namespace, sourceProjectId: id };
  await publishWork('linked', { namespace, registry, version: '1' });
  await publishWork('linked', { namespace, registry, version: '2' });
  await publishWork('linked', {
    namespace,
    registry: { publisherNamespaceId: namespace },
    version: '3',
    creator: `project:${id}`,
  });
  await publishWork('not-live', { namespace, registry, status: 'draft' });
  await publishWork('legacy-owner', { owner: id, visibility: 'private', tags: [id] });
  await publishWork('other-publisher', {
    namespace,
    registry: { ...registry, publisherNamespaceId: 'other' },
  });
  expect((await query()).items).toEqual([]);
  await db.update(projects).set({ visibility: 'public' }).where(eq(projects.projectId, id));
  const first = await query();
  expect(first.items.map((item) => item.release.version)).toEqual(['2']);
  const listed = async (name: string) => {
    const response = await app.request(
      `/v1/public/explore/catalog?canonical_name=test-works%2F${name}`
    );
    return SchemaCatalogPageSchema.parse((await response.json()).data).items.map((item) => [
      item.release.version,
      item.projectPath,
    ]);
  };
  const path = expect.stringMatching(/^\/[^/]+\/schema-work-origin$/);
  // Only a version that names its public project, under the same publisher, opens it.
  expect(await listed('linked')).toEqual([
    ['3', null],
    ['2', path],
    ['1', path],
  ]);
  expect(await listed('other-publisher')).toEqual([['1.0.0', null]]);
  await updateProject(db, id, { name: 'renamed-schema-work-origin' });
  const second = await query(first.next_cursor!);
  expect(second.items.map((item) => item.release.version)).toEqual(['1']);
  expect(second.has_more).toBe(false);
  await db
    .update(yschemaArtifacts)
    .set({ lifecycleStatus: 'archived' })
    .where(eq(yschemaArtifacts.artifactId, 'catalog-linked'));
  expect((await query()).items).toEqual([]);
  await db
    .update(yschemaArtifacts)
    .set({ lifecycleStatus: 'active' })
    .where(eq(yschemaArtifacts.artifactId, 'catalog-linked'));
  for (const visibility of ['unlisted', 'private'] as const) {
    await db.update(projects).set({ visibility }).where(eq(projects.projectId, id));
    expect((await query(first.next_cursor!)).items).toEqual([]);
  }
  await db.update(projects).set({ visibility: 'public' }).where(eq(projects.projectId, id));
  expect((await query()).items).toHaveLength(1);
  await deleteProject(db, id);
  expect((await query()).items).toEqual([]);
  // The public registry release remains readable in the general directory after source deletion.
  const release = await app.request(
    '/v1/public/explore/catalog?canonical_name=test-works%2Flinked'
  );
  expect(SchemaCatalogPageSchema.parse((await release.json()).data).items).toHaveLength(3);
});

it('uses the stored publisher and one tag identity for search, filter and suggestions', async () => {
  const artifact = await publish('identity-check', {
    canonicalName: 'pretender/identity-check',
    namespace: publisherNamespaceId,
    tags: [' CaseLabel ', 'CASELABEL', ' ', 'Reseach'],
  });
  try {
    expect(artifact.tags).toEqual(['CaseLabel', 'Reseach']);
    await db
      .update(yschemaArtifacts)
      .set({ tags: [' CaseLabel ', 'caselabel', 'Reseach'] })
      .where(eq(yschemaArtifacts.artifactId, artifact.artifactId));
    const result = await listYSchemaCatalogReleases(db, {
      registry_only: true,
      canonical_name: 'pretender/identity-check',
      publisher: 'catalog',
      tags: ['CASELABEL'],
      q: 'CaseLabel',
    });
    expect(result.items).toHaveLength(1);
    expect(result.items[0].identity).toMatchObject({
      publisher: 'catalog',
      tags: ['CaseLabel', 'Reseach'],
    });
    expect(
      (
        await listYSchemaCatalogReleases(db, {
          registry_only: true,
          canonical_name: 'pretender/identity-check',
          q: 'catalog',
        })
      ).items
    ).toHaveLength(1);
    expect(
      (
        await listYSchemaCatalogReleases(db, {
          registry_only: true,
          canonical_name: 'pretender/identity-check',
          publisher: 'pretender',
        })
      ).items
    ).toEqual([]);
    expect(await listPublicCatalogTagSuggestions(db, 'schemas', 'caselabel')).toEqual([
      'CaseLabel',
    ]);
  } finally {
    await db.delete(yschemaArtifacts).where(eq(yschemaArtifacts.artifactId, artifact.artifactId));
  }
});

it('lists a starter that is no longer shipped nowhere, and still reads it by name', async () => {
  const name = 't3x/evaluation-cases';
  await publish('retired-starter', { canonicalName: name, visibility: 'official' });
  const names = async (path: string) =>
    (await (await app.request(path)).json()).data.items.map(
      (item: { identity: { canonicalName: string } }) => item.identity.canonicalName
    );
  const explore = '/v1/public/explore/catalog?limit=100';
  for (const path of [`${explore}&group=artifact`, `${explore}&view=library`])
    expect(await names(path)).not.toContain(name);
  expect(await names('/v1/yschema/catalog?q=retired-starter')).not.toContain(name);
  expect(await names(`${explore}&canonical_name=${encodeURIComponent(name)}`)).toEqual([name]);
});
