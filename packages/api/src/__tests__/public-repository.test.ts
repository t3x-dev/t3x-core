import type { AnyDB } from '@t3x-dev/storage';
import {
  changeProjectVisibility,
  ensureMainBranch,
  insertBranch,
  insertPersonalNamespace,
  insertProject,
  users,
} from '@t3x-dev/storage';
import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import {
  commitRepositoryYOpsState,
  createRepositoryYOpsStateFromSemanticContent,
} from '../lib/repository-state-transition';
import { authMiddleware } from '../middleware/auth';
import { exploreRoutes } from '../routes/explore.openapi';
import { setupTestDB } from './setup';

let db: AnyDB;
let cleanup: () => Promise<void>;
let projectId: string;
let namespaceId: string;
vi.mock('../lib/db', () => ({ getDB: vi.fn(() => Promise.resolve(db)) }));

const app = new Hono().basePath('/api');
app.use('*', authMiddleware as never);
app.route('/', exploreRoutes);
const open = (path: string) => app.request(`/api/v1/public/explore/${path}`);
const body = async (response: Response) => (await response.json()).data;

const share = (
  visibility: 'private' | 'unlisted' | 'public',
  publicReading?: 'introduction' | 'values'
) =>
  changeProjectVisibility(db, {
    projectId,
    namespaceId,
    visibility,
    publicReading,
    actor: { kind: 'human', id: 'mira' },
    publicationConfirmed: true,
  });

async function commit(refName: string, budget: number, expectedHead: string | null) {
  const result = await commitRepositoryYOpsState({
    db,
    projectId,
    refName,
    expectedHead,
    target: createRepositoryYOpsStateFromSemanticContent({
      trees: [
        {
          key: 'trip',
          slots: { city: 'Kyoto', budget },
          children: [{ key: 'hotel', slots: { nights: 3 }, children: [] }],
        },
      ],
      relations: [
        { from: 'trip', to: 'trip.hotel', type: 'depends', to_project: 'proj_RELATED_SECRET' },
      ],
    }),
    actor: { kind: 'human', id: 'user:mira' },
    intent: `Set the ${refName} budget to ${budget}`,
  });
  return result.commitDigest;
}

beforeAll(async () => {
  vi.stubEnv('AUTH_DISABLED', 'false');
  const setup = await setupTestDB();
  db = setup.db;
  cleanup = setup.cleanup;
  await db.insert(users).values({ id: 'mira', username: 'mira', email: 'mira@private.test' });
  ({ namespaceId } = await insertPersonalNamespace(db, { slug: 'mira', ownerId: 'mira' }));
  ({ projectId } = await insertProject(db, {
    name: 'garden-trip',
    namespaceId,
    ownerId: 'mira',
    metadata: { description: 'Four days away', secret: 'METADATA_SECRET' },
    repositoryProfile: { readme: '# Trip', tags: [] },
  }));
  await ensureMainBranch(db, projectId);
  const head = await commit('main', 900, null);
  await insertBranch(db, { projectId, name: 'surprise', headCommitHash: head });
  await commit('surprise', 4321, head);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await cleanup?.();
});
beforeEach(() => share('private'));

it('answers a private, an unlisted and a missing repository in the same way', async () => {
  const missing = await open('repositories/mira/nothing-here');
  expect(missing.status).toBe(404);
  const expected = await missing.json();
  for (const visibility of ['private', 'unlisted'] as const) {
    await share(visibility);
    const response = await open('repositories/mira/garden-trip');
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual(expected);
  }
});

it('shows the introduction only, until the owner shares values', async () => {
  await share('public');
  const data = await body(await open('repositories/mira/garden-trip'));
  expect(data).toMatchObject({
    project: { path: '/mira/garden-trip', fields: null, updatedAt: null, repositoryPath: null },
    readme: '# Trip',
    values: null,
  });
  const [card] = (await body(await open('projects'))).items;
  expect(card).toMatchObject({ path: '/mira/garden-trip', fields: null, updatedAt: null });
});

it('shows main once it is shared, and nothing from other branches, relations or accounts', async () => {
  await share('public', 'values');
  const response = await open('repositories/mira/garden-trip');
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const data = await body(response);
  expect(data.project).toMatchObject({ name: 'garden-trip', fields: 3 });
  expect(data.values.content.trees).toEqual([
    {
      key: 'trip',
      slots: { city: 'Kyoto', budget: 900 },
      children: [{ key: 'hotel', slots: { nights: 3 }, children: [] }],
    },
  ]);
  expect(data.values.commits).toMatchObject([
    { message: 'Set the main budget to 900', who: '@mira' },
  ]);
  expect(JSON.stringify(data)).not.toMatch(/SECRET|4321|surprise|private\.test|user:mira/);
  expect((await body(await open('projects'))).items).toMatchObject([{ fields: 3 }]);

  await share('private');
  expect((await open('repositories/mira/garden-trip')).status).toBe(404);
});
