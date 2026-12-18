import { ExploreEditorPicksSchema } from '@t3x-dev/api-client';
import {
  type AnyDB,
  insertProject,
  projects,
  yschemaArtifacts,
  yschemaArtifactVersions,
} from '@t3x-dev/storage';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { ExploreEditorialSelection } from '../lib/explore-editor-picks';
import { schemaEditorPicks } from '../lib/schema-editor-picks';
import { ensureBuiltInYSchemaArtifacts } from '../lib/yschema-artifact-registry';
import { authMiddleware } from '../middleware/auth';
import { contentSnapshotPreviewRoutes } from '../routes/content-snapshot-preview.openapi';
import { contentSnapshotRoutes } from '../routes/content-snapshots.openapi';
import { exploreRoutes } from '../routes/explore.openapi';
import { createExploreEditorPicksRoutes } from '../routes/explore-editor-picks.openapi';
import type { AppEnv } from '../types';
import { setupTestDB } from './setup';
import { commitSemanticFixture } from './transition-fixture';

let db: AnyDB;
let cleanup: () => Promise<void>;
vi.mock('../lib/db', () => ({ getDB: () => Promise.resolve(db) }));

function publicRoutes(selections?: ExploreEditorialSelection[]) {
  const app = new Hono<AppEnv>();
  app.use('*', authMiddleware);
  app.route('/api', createExploreEditorPicksRoutes(selections));
  app.route('/api', exploreRoutes);
  app.route('/api', contentSnapshotRoutes);
  return app;
}
const author = new Hono<{ Variables: { apiKey: unknown } }>();
author.use('*', async (c, next) => {
  c.set('apiKey', {
    id: 'reader',
    user_id: 'editorial-test-publisher',
    principal_kind: 'human',
    project_id: null,
    transition_scopes: [],
  });
  return next();
});
author.route('/', contentSnapshotPreviewRoutes);
author.route('/', contentSnapshotRoutes);
const publicBase = '/api/v1/public/explore';
const picks = publicBase + '/picks';
beforeAll(async () => {
  const setup = await setupTestDB();
  ({ db, cleanup } = setup);
  vi.stubEnv('AUTH_DISABLED', 'false');
  await ensureBuiltInYSchemaArtifacts(db);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await cleanup?.();
});

it('serves the three reviewed pins through the guest GET only', async () => {
  const app = publicRoutes();
  const response = await app.request(picks);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const { items } = ExploreEditorPicksSchema.parse((await response.json()).data);
  expect(
    items.map(
      (pick) =>
        pick.kind === 'schema' && [
          pick.item.identity.canonicalName,
          pick.item.release.hash,
          pick.reason,
          pick.editor,
        ]
    )
  ).toEqual(
    schemaEditorPicks.map((pick) => [pick.canonicalName, pick.hash, pick.reason, pick.editor])
  );
  expect((await app.request(picks, { method: 'POST' })).status).toBe(401);
  expect((await app.request(picks + '/extra')).status).toBe(401);
  expect((await app.request(picks + '?type=unknown')).status).toBe(400);
});

it('resolves each configured stable target under its own public contract and removes ineligible pins', async () => {
  const repo = await insertProject(db, {
    name: 'Field-notes',
    ownerId: 'editorial-test-publisher',
    metadata: { description: 'A public journal', secret: 'PRIVATE_METADATA' },
  });
  await db
    .update(projects)
    .set({ visibility: 'public' })
    .where(eq(projects.projectId, repo.projectId));
  const commit = await commitSemanticFixture(db, {
    projectId: repo.projectId,
    content: {
      trees: [{ key: 'survey', slots: { note: 'BODY_ONLY' }, children: [] }],
      relations: [],
    },
  });
  const endpoint = `/v1/projects/${repo.projectId}/content-snapshots`;
  const metadata = {
    title: 'Survey, first edition',
    summary: 'Field observations',
    tags: ['field'],
    commitDigest: commit.commitDigest,
  };
  const post = (value: unknown) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
  });
  const preview = await author.request(endpoint + '/preview', post(metadata));
  expect(preview.status).toBe(200);
  const { previewDigest } = (await preview.json()).data;
  const publish = await author.request(endpoint, post({ ...metadata, previewDigest }));
  expect(publish.status).toBe(200);
  const { snapshotId } = (await publish.json()).data;
  const schema = schemaEditorPicks[0];
  const selections: ExploreEditorialSelection[] = [
    { kind: 'content', snapshotId, reason: 'Read this survey', editor: 'Test editor' },
    {
      kind: 'project',
      projectId: repo.projectId,
      reason: 'Read the journal introduction',
      editor: 'Test editor',
    },
    { kind: 'schema', ...schema },
  ];
  const app = publicRoutes(selections);
  const read = async (type = 'all') => {
    const response = await app.request(picks + '?type=' + type);
    expect(response.status).toBe(200);
    return ExploreEditorPicksSchema.parse((await response.json()).data).items;
  };
  const visible = await read();
  expect(visible.map((pick) => pick.kind)).toEqual(['content', 'project', 'schema']);
  expect(visible.map((pick) => pick.reason)).toEqual(selections.map((pick) => pick.reason));
  expect(JSON.stringify(visible)).not.toMatch(/BODY_ONLY|PRIVATE_METADATA/);
  const summary = (await (await app.request(publicBase + '/content')).json()).data.items[0];
  expect(visible[0].item).toEqual(summary);
  const introduction = (
    await (await app.request(publicBase + '/projects/' + repo.projectId)).json()
  ).data;
  const { readme: _, access: _access, ...publicCard } = introduction;
  expect(visible[1].item).toEqual(publicCard);
  expect('access' in visible[1].item).toBe(false);
  expect(await read('content')).toEqual([visible[0]]);
  expect(await read('projects')).toEqual([visible[1]]);
  expect(await read('schemas')).toEqual([visible[2]]);
  await db
    .update(projects)
    .set({ visibility: 'private' })
    .where(eq(projects.projectId, repo.projectId));
  expect(await read('projects')).toEqual([]);
  expect(await read('content')).toEqual([visible[0]]);
  expect((await app.request(publicBase + '/projects/' + repo.projectId)).status).toBe(404);
  const withdrawn = await author.request(
    `/v1/namespaces/${repo.namespaceId}/content-snapshots/${snapshotId}/withdraw`,
    { method: 'POST' }
  );
  expect(withdrawn.status).toBe(200);
  expect(await read('content')).toEqual([]);
  expect((await app.request(publicBase + '/content/' + snapshotId)).status).toBe(404);
  if (visible[2].kind !== 'schema') throw new Error('Expected a pinned Schema');
  await db
    .update(yschemaArtifactVersions)
    .set({ manifestJson: { altered: true } })
    .where(
      eq(yschemaArtifactVersions.artifactVersionId, visible[2].item.release.artifactVersionId)
    );
  expect(await read('schemas')).toEqual([]);
  await db
    .update(yschemaArtifacts)
    .set({ lifecycleStatus: 'archived', archivedAt: new Date() })
    .where(eq(yschemaArtifacts.canonicalName, schema.canonicalName));
  expect(await read()).toEqual([]);
});
