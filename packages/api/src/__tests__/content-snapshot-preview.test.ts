import {
  ContentSnapshotPreviewSchema,
  type WorkspaceSchemaDefinitionSnapshot,
} from '@t3x-dev/api-client';
import { createRepositorySemanticState, createYOpsState } from '@t3x-dev/core';
import {
  type AnyDB,
  ensureMainBranch,
  insertProject,
  namespaceMemberships,
  projectGrants,
  upsertYSchemaArtifactVersion,
} from '@t3x-dev/storage';
import { normalizeYSchemaObject, sha256CompositionValue } from '@t3x-dev/yschema';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { findPublicContentSchema } from '../lib/content-snapshot-preview';
import { commitRepositoryYOpsState } from '../lib/repository-state-transition';
import { contentSnapshotPreviewRoutes } from '../routes/content-snapshot-preview.openapi';
import { setupTestDB } from './setup';

let db: AnyDB;
let cleanup: () => Promise<void>;
let projectId: string;
let otherId: string;
let first: string;
let head: string | null = null;
const body = {
  trees: [
    {
      key: 'handbook',
      slots: { details: { hours: [0, 12.5], open: false } },
      children: [{ key: 'appendix', slots: { text: '全文' }, children: [] }],
    },
  ],
  relations: [{ from: '/handbook', to: '/handbook/appendix', type: 'includes' }],
};
vi.mock('../lib/db', () => ({ getDB: async () => db }));
const app = new Hono<{ Variables: { apiKey: unknown } }>();
app.use('*', async (c, next) => {
  const userId = c.req.header('x-test-user');
  if (userId)
    c.set('apiKey', { id: userId, user_id: userId, principal_kind: 'human', project_id: null });
  return next();
});
app.route('/', contentSnapshotPreviewRoutes);
const preview = (user = 'owner', hash = first, repo = projectId, title = 'Public handbook') =>
  app.request(`/v1/projects/${repo}/content-snapshots/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-test-user': user },
    body: JSON.stringify({ title, summary: 'Schedule', tags: ['guide'], commitDigest: hash }),
  });
async function commit(state: ReturnType<typeof createYOpsState>) {
  const revision = await commitRepositoryYOpsState({
    db,
    projectId,
    refName: 'main',
    expectedHead: head,
    target: state,
    actor: { kind: 'human', id: 'owner' },
    intent: 'internal history',
  });
  head = revision.commitDigest;
  return revision.commitDigest;
}

beforeAll(async () => {
  const setup = await setupTestDB();
  db = setup.db;
  cleanup = setup.cleanup;
  vi.stubEnv('AUTH_DISABLED', 'false');
  const project = await insertProject(db, { name: 'private-handbook', ownerId: 'owner' });
  projectId = project.projectId;
  otherId = (await insertProject(db, { name: 'other-private-project', ownerId: 'owner' }))
    .projectId;
  await ensureMainBranch(db, projectId);
  first = await commit(createRepositorySemanticState(body));
  await commit(createRepositorySemanticState({ trees: [], relations: [] }));
  for (const role of ['admin', 'editor', 'viewer'] as const) {
    await db.insert(namespaceMemberships).values({
      membershipId: role,
      namespaceId: project.namespaceId!,
      principalKind: 'human',
      principalId: role,
      role,
      status: 'active',
    });
    await db.insert(projectGrants).values({
      grantId: role,
      projectId,
      namespaceId: project.namespaceId!,
      principalKind: 'human',
      principalId: `single-${role}`,
      role,
      status: 'active',
    });
  }
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await cleanup?.();
});

it('previews the complete selected revision of a private repository after HEAD advances', async () => {
  const response = await preview();
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const data = (await response.json()).data;
  expect(ContentSnapshotPreviewSchema.parse(data).publication.body).toEqual(body);
  // Older data or other writers can use any JSON mapping key for business fields.
  const specialKey = JSON.parse(JSON.stringify(data));
  specialKey.publication.body.trees[0].slots = JSON.parse('{"__proto__":"A business field"}');
  expect(ContentSnapshotPreviewSchema.parse(specialKey).publication.body).toEqual(
    specialKey.publication.body
  );
  expect(data.publication).toMatchObject({
    title: 'Public handbook',
    body,
    schemaStatus: 'unknown',
    schemaRelease: null,
    sourceProject: null,
    bodyHash: expect.stringMatching(/^sha256:/),
  });
  const bytes = JSON.stringify(data);
  for (const internal of [projectId, first, 'private-handbook', 'internal history'])
    expect(bytes).not.toContain(internal);
  expect((await (await preview('admin')).json()).data).toEqual(data);
  expect(
    (await (await preview('owner', first, projectId, 'Edited')).json()).data.previewDigest
  ).not.toBe(data.previewDigest);
});
it('documents recursive trees in OpenAPI without truncating the client payload', () => {
  const spec = contentSnapshotPreviewRoutes.getOpenAPIDocument({
    openapi: '3.0.3',
    info: { title: 'Content preview', version: '1' },
  });
  expect(spec.components?.schemas?.ContentSnapshotTree).toMatchObject({
    properties: { children: { items: { $ref: '#/components/schemas/ContentSnapshotTree' } } },
  });
});
it.each([
  '',
  'outsider',
  'viewer',
  'editor',
  'single-viewer',
  'single-editor',
  'single-admin',
])('denies publishing authority to %j before resolving the Commit', async (user) => {
  expect((await preview(user)).status).toBe(403);
  expect((await preview(user, `sha256:${'f'.repeat(64)}`)).status).toBe(403);
});
it('enforces exact repository membership and digest syntax', async () => {
  expect((await preview('owner', first, otherId)).status).toBe(404);
  expect((await preview('owner', 'main')).status).toBe(400);
});
it('explains unsupported relations and historical document formats without leaking repository identities', async () => {
  const relationHash = await commit(
    createRepositorySemanticState({
      ...body,
      relations: [{ ...body.relations[0]!, to_project: otherId }],
    })
  );
  const qualified = await preview('owner', relationHash);
  expect(qualified.status).toBe(400);
  const rejection = await qualified.text();
  expect(rejection).toContain('repository-qualified relation');
  expect(rejection).not.toContain(otherId);
  const generic = await preview('owner', await commit(createYOpsState({ internal: 'data' })));
  expect(generic.status).toBe(400);
  expect((await generic.json()).error.code).toBe('VALIDATION_INPUT_NOT_SUPPORTED');
});
it('rejects repository resource URIs on either relation endpoint, including private resource aliases', async () => {
  const targets = [
    `t3x://projects/${otherId}`,
    `t3x://projects/${otherId}/commits/${first}`,
    `t3x://projects/${otherId}/transitions/private-transition`,
    `t3x://projects/${otherId}/workspaces/private-workspace`,
    't3x://workspaces/private-workspace/revisions/1/validation',
    't3x://source-threads/private-source',
    't3x://conversations/private-source',
    't3x://leaves/private-leaf',
    't3x://merge-drafts/private-draft',
  ];
  for (const [index, endpoint] of targets.entries()) {
    const relation = { ...body.relations[0]!, [index % 2 === 0 ? 'from' : 'to']: endpoint };
    const hash = await commit(createRepositorySemanticState({ ...body, relations: [relation] }));
    const response = await preview('owner', hash);
    expect(response.status).toBe(400);
    const result = await response.json();
    expect(result.error.code).toBe('VALIDATION_INPUT_NOT_SUPPORTED');
    expect(JSON.stringify(result)).not.toContain(endpoint);
    expect(JSON.stringify(result)).not.toContain(otherId);
  }
});
it('preserves business text, local node relations and external URLs verbatim', async () => {
  const content = {
    trees: [{ key: 'guide', slots: { example: 'URI format: t3x://projects/{id}' }, children: [] }],
    relations: [
      { from: '/guide', to: '/guide', type: 'mentions' },
      { from: '/guide', to: 'https://example.org/projects/guide', type: 'references' },
    ],
  };
  const response = await preview('owner', await commit(createRepositorySemanticState(content)));
  expect(response.status).toBe(200);
  expect((await response.json()).data.publication.body).toEqual(content);
});
it('links only an eligible release with the exact bound definition, regardless of matching names or asserted hashes', async () => {
  const name = 'snapshot-tests/handbook';
  const schema = normalizeYSchemaObject({
    yschema: '0.1',
    name,
    version: '1',
    nodes: { entry: {} },
  });
  const manifest = { canonicalName: name, version: '1', schema };
  const hash = await sha256CompositionValue(manifest);
  await upsertYSchemaArtifactVersion(db, {
    artifact_id: 'handbook',
    artifact_version_id: 'handbook-1',
    canonical_name: name,
    version: '1',
    family: 'open',
    kind: 'schema',
    visibility: 'official',
    status: 'published',
    manifest_json: manifest,
    artifact_hash: hash,
    path_count: 1,
    provides: [],
    requires: [],
  });
  const match: WorkspaceSchemaDefinitionSnapshot = {
    status: 'bound',
    definition: { ...schema },
    bindings: [{ canonicalName: name, version: '1' }],
    schemaHash: await sha256CompositionValue(schema),
  };
  // Exercise the resolver against real registry bytes and the anonymous catalog eligibility query.
  let binding = match;
  const reader = new Hono().get('/', async (c) =>
    c.json(await findPublicContentSchema(c, db, binding))
  );
  const read = async () => (await reader.request('/')).json();
  expect(await read()).toEqual({ canonicalName: name, version: '1', artifactHash: hash });
  const different = { ...schema, description: 'Different semantics on this Commit' };
  binding = {
    ...match,
    definition: different,
    schemaHash: await sha256CompositionValue(different),
  };
  expect(await read()).toBeNull();
  binding = { ...match, schemaHash: hash };
  expect(await read()).toBeNull();
  for (const status of ['unbound', 'unknown'] as const) {
    binding = { status, definition: null, schemaHash: null, bindings: [] };
    expect(await read()).toBeNull();
  }
});
