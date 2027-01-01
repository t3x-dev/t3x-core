import {
  type AnyDB,
  createSession,
  createUser,
  createWebhook,
  insertProject,
} from '@t3x-dev/storage';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createApp } from '../app';

const runtime = vi.hoisted(() => ({ db: null as unknown as AnyDB }));
vi.mock('../lib/db', () => ({ getDB: async () => runtime.db, closeDB: async () => {} }));

import { createTestRateLimitStore, setupTestDB } from './setup';

let setup: Awaited<ReturnType<typeof setupTestDB>>;
const token = (name: string) => `t3xs_automations_${name}`;

async function account(name: string) {
  const { id: userId } = await createUser(setup.db, { name, email: `${name}@example.test` });
  await createSession(setup.db, {
    userId,
    rawToken: token(name),
    authMethod: 'local_password',
    expiresAt: new Date(Date.now() + 3_600_000),
  });
  const { projectId } = await insertProject(setup.db, { name: name, ownerId: userId });
  await createWebhook(setup.db, {
    projectId,
    url: `https://${name}.example.test`,
    events: ['merge.completed'],
  });
  return projectId;
}

async function list(name?: string) {
  const { app } = createApp({ rateLimitStore: createTestRateLimitStore() });
  const response = await app.request('/api/v1/automations', {
    headers: name ? { Authorization: `Bearer ${token(name)}` } : {},
  });
  return { status: response.status, data: (await response.json()).data };
}

beforeAll(async () => {
  setup = await setupTestDB();
  runtime.db = setup.db;
  await createWebhook(setup.db, { url: 'https://server.example.test', events: ['*'] });
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await setup?.cleanup();
});

it('lists only the webhooks of projects the caller may list', async () => {
  vi.stubEnv('AUTH_DISABLED', 'false');
  const first = await account('first');
  await account('second');
  expect((await list()).status).toBe(401);
  const { data } = await list('first');
  expect(data).toMatchObject({
    projects: [{ project_id: first, name: 'first', can_edit: true }],
    webhooks: [{ project_id: first, url: 'https://first.example.test', signed: true }],
  });
  expect(JSON.stringify(data)).not.toContain('secret');
  expect([data.projects, data.webhooks].map((rows) => rows.length)).toEqual([1, 1]);

  vi.stubEnv('AUTH_DISABLED', 'true');
  const local = (await list()).data;
  expect(local.projects).toHaveLength(2);
  expect(local.webhooks.map((hook: { url: string }) => hook.url)).toContain(
    'https://server.example.test'
  );
});
