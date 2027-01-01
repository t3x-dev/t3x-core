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

import { projectIssueRoutes } from '../../routes/project-issues.openapi';

const person = localDevelopmentRequestPrincipal();
let principal: RequestPrincipal = person;
const app = new Hono<AppEnv>();
app.use('*', async (c, next) => {
  c.set('requestPrincipal', principal);
  await next();
});
app.route('/', projectIssueRoutes);

let cleanup: () => Promise<void>;
let projectId: string;
let head: string;

async function send(method: string, path = '', body?: unknown) {
  const response = await app.request(`/v1/projects/${projectId}/issues${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = await response.json();
  return { status: response.status, data: json.data, error: json.error };
}

async function commit(value: Record<string, unknown>) {
  const committed = await commitRepositoryYOpsState({
    db: mockDB,
    projectId,
    refName: 'main',
    expectedHead: head ?? null,
    target: createYOpsState(value as never),
    actor: { kind: 'human', id: 'human:mia' },
    intent: 'Change',
  });
  head = committed.commitDigest;
}

beforeAll(async () => {
  const setup = await setupTestDB();
  mockDB = setup.db;
  cleanup = setup.cleanup;
  projectId = (await insertProject(mockDB, testData.project({ name: 'Trip' }))).projectId;
  await ensureMainBranch(mockDB, projectId);
  await commit({ bookings: { hotel: 'Near Gion', nights: 3 } });
});
afterAll(async () => cleanup?.());

it('raises an issue about a value and shows that value today', async () => {
  const raised = await send('POST', '', {
    title: 'Is this too far?',
    about: { path: 'bookings/hotel' },
  });
  expect(raised).toMatchObject({
    status: 201,
    data: {
      number: 1,
      status: 'open',
      about: { path: 'bookings/hotel', branch: 'main', commit: head, value: 'Near Gion' },
      now: { path: 'bookings/hotel', value: 'Near Gion' },
      can_answer: true,
    },
  });
  await commit({ bookings: { hotel: 'Near the station', nights: 3 } });
  const later = await send('GET', '/1');
  expect(later.data.about.value).toBe('Near Gion');
  expect(later.data.now).toEqual({
    path: 'bookings/hotel',
    commit: head,
    value: 'Near the station',
  });
  await commit({ bookings: { nights: 3 } });
  expect((await send('GET', '/1')).data.now).toEqual({ path: null, commit: head });
});

it('keeps no value for a section or the whole project, and refuses a place that is not there', async () => {
  const section = await send('POST', '', { title: 'All of it', about: { path: 'bookings' } });
  expect(section.data.about).not.toHaveProperty('value');
  expect((await send('POST', '', { title: 'Everything' })).data).toMatchObject({
    about: null,
    now: null,
  });
  expect((await send('POST', '', { title: 'x', about: { path: 'gone/there' } })).status).toBe(404);
  expect(
    (await send('POST', '', { title: 'x', about: { path: 'bookings', branch: 'none' } })).status
  ).toBe(404);
  expect((await send('POST', '', { title: '  ' })).status).toBe(400);
});

it('answers, closes with a reason and reopens', async () => {
  const event = (kind: string, body?: string) => send('POST', '/2/events', { kind, body });
  expect((await event('answer', 'Two stops by metro')).data.events).toMatchObject([
    { kind: 'answer', body: 'Two stops by metro', pull_request_number: null },
  ]);
  expect((await event('closed')).status).toBe(400);
  expect((await event('closed', 'Fine as it is')).data.status).toBe('closed');
  expect((await event('closed', 'Again')).status).toBe(409);
  const [open, closed] = [await send('GET'), await send('GET', '?status=closed')];
  expect(open.data.counts).toEqual({ open: 2, closed: 1 });
  expect(open.data.issues.map(({ number }: { number: number }) => number)).toEqual([3, 1]);
  expect(closed.data.issues).toMatchObject([{ number: 2 }]);
  const page = await send('GET', '?limit=1');
  expect(page.data.next_before).toBe(3);
  expect((await send('GET', '?limit=1&before=3')).data).toMatchObject({
    issues: [{ number: 1 }],
    next_before: null,
  });
  expect((await event('reopened')).data.status).toBe('open');
  expect((await send('POST', '/99/events', { kind: 'answer', body: 'x' })).status).toBe(404);
  expect((await send('GET', '/99')).status).toBe(404);
});

it('lets only a person write', async () => {
  principal = {
    ...person,
    subject: { kind: 'agent', principal_id: 'app' },
    actor: { kind: 'agent', id: 'agent:app' },
  };
  expect((await send('POST', '', { title: 'From an app' })).status).toBe(403);
  expect((await send('POST', '/1/events', { kind: 'answer', body: 'x' })).status).toBe(403);
  principal = person;
});
