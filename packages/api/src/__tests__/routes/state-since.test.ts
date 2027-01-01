import { createYOpsState } from '@t3x-dev/core';
import { type AnyDB, ensureMainBranch, insertProject } from '@t3x-dev/storage';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { commitRepositoryYOpsState } from '../../lib/repository-state-transition';
import {
  localDevelopmentRequestPrincipal,
  type RequestPrincipal,
} from '../../lib/request-principal';
import type { AppEnv } from '../../types';
import { setupTestDB, testData } from '../setup';

let mockDB: AnyDB;
vi.mock('../../lib/db', () => ({ getDB: vi.fn(() => Promise.resolve(mockDB)) }));

import { stateSinceRoutes } from '../../routes/state-since.openapi';

const local = localDevelopmentRequestPrincipal();
const person = (name: string): RequestPrincipal => ({
  ...local,
  actor: { kind: 'human', id: `human:${name}` },
});
let principal: RequestPrincipal = person('ana');
const app = new Hono<AppEnv>();
app.use('*', async (c, next) => {
  c.set('requestPrincipal', principal);
  await next();
});
app.route('/', stateSinceRoutes);

let cleanup: () => Promise<void>;
let projectId: string;
let head: string | null = null;

async function commit(price: number, by = 'mia') {
  const result = await commitRepositoryYOpsState({
    db: mockDB,
    projectId,
    refName: 'main',
    expectedHead: head,
    target: createYOpsState({ price }),
    actor: { kind: 'human', id: `human:${by}` },
    intent: 'Change',
  });
  head = result.commitDigest;
  return result.commitDigest;
}
const since = async (branch = 'main') => {
  const response = await app.request(`/v1/projects/${projectId}/since?branch=${branch}`);
  expect(response.status).toBe(200);
  return (await response.json()).data;
};
const see = (digest: string, branch = 'main') =>
  app.request(`/v1/projects/${projectId}/since`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ digest, branch }),
  });

beforeAll(async () => {
  const setup = await setupTestDB();
  mockDB = setup.db;
  cleanup = setup.cleanup;
  const project = await insertProject(mockDB, testData.project({ name: 'Since' }));
  projectId = project.projectId;
  await ensureMainBranch(mockDB, projectId);
});
afterAll(async () => cleanup?.());

it('lists each commit after the version this person last saw', async () => {
  const first = await commit(19);
  expect(await since()).toMatchObject({ head: first, last_seen: null, commits: [] });
  expect((await see(first)).status).toBe(200);
  expect(await since()).toMatchObject({
    last_seen: { digest: first },
    commits: [],
    complete: true,
  });

  const second = await commit(22);
  const third = await commit(24, 'tom');
  const listed = await since();
  expect(listed).toMatchObject({ person_id: 'human:ana', head: third, complete: true });
  expect(listed.commits).toMatchObject([
    { digest: third, decided_by: { id: 'human:tom' } },
    { digest: second, decided_by: { id: 'human:mia' } },
  ]);

  await see(third);
  expect((await since()).commits).toEqual([]);
});

it('keeps people and branches apart', async () => {
  principal = person('ben');
  expect((await since()).last_seen).toBeNull();
  await see(head!, 'draft');
  expect((await since()).last_seen).toBeNull();
  principal = person('ana');
  expect((await since()).last_seen).not.toBeNull();
});

it('takes only a commit of this project, and only from a person', async () => {
  expect((await see(`sha256:${'f'.repeat(64)}`)).status).toBe(404);
  principal = {
    ...local,
    subject: { kind: 'service', principal_id: 'service:test' },
    actor: { kind: 'service', id: 'service:test' },
    credential: { ...local.credential, kind: 'service' },
  };
  expect((await see(head!)).status).toBe(403);
  expect((await app.request(`/v1/projects/${projectId}/since`)).status).toBe(403);
});
