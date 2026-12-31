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
import { exploreRoutes } from '../routes/explore.openapi';
import { createExploreEditorPicksRoutes } from '../routes/explore-editor-picks.openapi';
import type { AppEnv } from '../types';
import { setupTestDB } from './setup';

let db: AnyDB;
let cleanup: () => Promise<void>;
vi.mock('../lib/db', () => ({ getDB: () => Promise.resolve(db) }));

function publicRoutes(selections?: ExploreEditorialSelection[]) {
  const app = new Hono<AppEnv>();
  app.use('*', authMiddleware);
  app.route('/api', createExploreEditorPicksRoutes(selections));
  app.route('/api', exploreRoutes);
  return app;
}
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

it('serves the reviewed pins through the guest GET only', async () => {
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
  const schema = schemaEditorPicks[0];
  const selections: ExploreEditorialSelection[] = [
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
  expect(visible.map((pick) => pick.kind)).toEqual(['project', 'schema']);
  expect(visible.map((pick) => pick.reason)).toEqual(selections.map((pick) => pick.reason));
  expect(JSON.stringify(visible)).not.toContain('PRIVATE_METADATA');
  const introduction = (
    await (await app.request(publicBase + '/projects/' + repo.projectId)).json()
  ).data;
  const { readme: _, access: _access, ...publicCard } = introduction;
  expect(visible[0].item).toEqual(publicCard);
  expect('access' in visible[0].item).toBe(false);
  expect(await read('projects')).toEqual([visible[0]]);
  expect(await read('schemas')).toEqual([visible[1]]);
  await db
    .update(projects)
    .set({ visibility: 'private' })
    .where(eq(projects.projectId, repo.projectId));
  expect(await read('projects')).toEqual([]);
  expect((await app.request(publicBase + '/projects/' + repo.projectId)).status).toBe(404);
  if (visible[1].kind !== 'schema') throw new Error('Expected a pinned Schema');
  await db
    .update(yschemaArtifactVersions)
    .set({ manifestJson: { altered: true } })
    .where(
      eq(yschemaArtifactVersions.artifactVersionId, visible[1].item.release.artifactVersionId)
    );
  expect(await read('schemas')).toEqual([]);
  await db
    .update(yschemaArtifacts)
    .set({ lifecycleStatus: 'archived', archivedAt: new Date() })
    .where(eq(yschemaArtifacts.canonicalName, schema.canonicalName));
  expect(await read()).toEqual([]);
});
