import { createYOpsState } from '@t3x-dev/core';
import {
  type AnyDB,
  changeProjectVisibility,
  ensureMainBranch,
  insertBranch,
  insertPersonalNamespace,
  insertProject,
  namespaceMemberships,
  type ProjectPublicIssues,
  projectGrants,
  users,
} from '@t3x-dev/storage';
import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { commitRepositoryYOpsState } from '../lib/repository-state-transition';
import { requestPrincipalFromSession } from '../lib/request-principal';
import { authMiddleware } from '../middleware/auth';
import { projectIssueRoutes } from '../routes/project-issues.openapi';
import { publicIssueRoutes } from '../routes/public-issues.openapi';
import type { AppEnv } from '../types';
import { setupTestDB } from './setup';

let db: AnyDB;
let cleanup: () => Promise<void>;
let projectId: string;
let namespaceId: string;
vi.mock('../lib/db', () => ({ getDB: vi.fn(() => Promise.resolve(db)) }));

let person: string | null = null;
let credential = {};
const signedIn = (user_id: string) =>
  requestPrincipalFromSession({ id: `s-${user_id}`, user_id } as never, 'web' as never);
const app = new Hono<AppEnv>();
app.use('*', async (c, next) => {
  if (person) c.set('requestPrincipal', { ...signedIn(person), ...credential });
  await next();
});
app.route('/', projectIssueRoutes);
app.route('/', publicIssueRoutes);

async function send(as: string | null, path: string, body?: unknown) {
  person = as;
  const response = await app.request(path.replace('{id}', projectId), {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = await response.json();
  return {
    status: response.status,
    data: json.data,
    error: json.error,
    text: JSON.stringify(json),
  };
}
const GUEST = '/v1/public/explore/projects/{id}/issues';
const VISITOR = '/v1/explore/projects/{id}/issues';
const TEAM = '/v1/projects/{id}/issues';

const share = (
  visibility: 'private' | 'public',
  publicReading: 'introduction' | 'values' = 'introduction',
  publicIssues?: ProjectPublicIssues
) =>
  changeProjectVisibility(db, {
    projectId,
    namespaceId,
    visibility,
    publicReading,
    publicIssues,
    actor: { kind: 'human', id: 'mira' },
    publicationConfirmed: true,
  });

const commit = (refName: string, hotel: string, expectedHead: string | null) =>
  commitRepositoryYOpsState({
    db,
    projectId,
    refName,
    expectedHead,
    target: createYOpsState({ trip: { hotel } }),
    actor: { kind: 'human', id: 'user:mira' },
    intent: 'Change',
  });

beforeAll(async () => {
  vi.stubEnv('AUTH_DISABLED', 'false');
  const setup = await setupTestDB();
  db = setup.db;
  cleanup = setup.cleanup;
  for (const id of ['mira', 'ben', 'zoe'])
    await db.insert(users).values({ id, username: `${id}-name`, email: `${id}@private.test` });
  ({ namespaceId } = await insertPersonalNamespace(db, { slug: 'mira', ownerId: 'mira' }));
  await db.insert(namespaceMemberships).values({
    membershipId: 'member_mira',
    namespaceId,
    principalKind: 'human',
    principalId: 'mira',
    role: 'owner',
    status: 'active',
  });
  ({ projectId } = await insertProject(db, { name: 'trip', namespaceId, ownerId: 'mira' }));
  await ensureMainBranch(db, projectId);
  const { commitDigest } = await commit('main', 'Near Gion', null);
  await insertBranch(db, { projectId, name: 'surprise', headCommitHash: commitDigest });
  await commit('surprise', 'SECRET HOTEL', commitDigest);
  await send('mira', TEAM, { title: 'Too far?', about: { path: 'trip/hotel' } });
  await send('mira', TEAM, {
    title: 'And this one?',
    about: { path: 'trip/hotel', branch: 'surprise' },
  });
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await cleanup?.();
});
beforeEach(() => share('private'));

it('hides issues until the owner lets visitors see them', async () => {
  const hidden = async () => {
    for (const path of [GUEST, `${GUEST}/1`]) expect((await send(null, path)).status).toBe(404);
    for (const path of [VISITOR, `${VISITOR}/1/events`])
      expect(
        (await send('ben', path, { title: 'Hi', kind: 'answer', body: 'Hi' })).status
      ).not.toBe(200);
    expect((await send('ben', VISITOR, { title: 'Hi' })).status).toBe(404);
  };
  await hidden();
  await share('public');
  await hidden();
  await share('public', 'values');
  await hidden();
  await share('public', 'values', 'everyone');
  expect((await send(null, GUEST)).status).toBe(200);
  // Hiding the values again closes the issues with them, also when the project comes back.
  await share('public', 'introduction');
  await hidden();
  await share('public', 'values');
  await hidden();
});

it('shows names, and nothing of another branch', async () => {
  await share('public', 'values', 'members');
  const list = await send(null, GUEST);
  expect(list.data.counts).toEqual({ open: 2, closed: 0 });
  expect(list.data.issues[1]).toMatchObject({
    author_id: '@mira-name',
    about: { path: 'trip/hotel', value: 'Near Gion' },
  });
  const other = await send(null, `${GUEST}/2`);
  expect(other.data).toMatchObject({
    about: null,
    now: null,
    can_answer: false,
    can_change_status: false,
  });
  for (const { text } of [list, other]) {
    expect(text).not.toContain('SECRET HOTEL');
    expect(text).not.toContain('surprise');
    expect(text).not.toContain('user:');
    expect(text).not.toContain('private.test');
  }
});

it('lets visitors read but not write when only collaborators may', async () => {
  await share('public', 'values', 'members');
  expect((await send('ben', `${VISITOR}/1`)).data.can_answer).toBe(false);
  expect((await send('ben', VISITOR, { title: 'Hi' })).status).toBe(403);
  const answer = { kind: 'answer', body: 'Hi' };
  expect((await send('ben', `${VISITOR}/1/events`, answer)).status).toBe(403);
});

it('lets a signed-in visitor raise, answer and close their own issue, as on GitHub', async () => {
  await share('public', 'values', 'everyone');
  const events = (number: number) => `${VISITOR}/${number}/events`;
  expect((await send(null, VISITOR, { title: 'Hi' })).status).toBe(403);
  const raised = await send('ben', VISITOR, { title: 'Why?', about: { path: 'trip/hotel' } });
  expect(raised).toMatchObject({
    status: 201,
    data: { author_id: '@ben-name', can_answer: true, can_change_status: true },
  });
  const { number } = raised.data;
  for (const path of ['trip/hotel', 'trip/nothing'])
    expect(
      (await send('ben', VISITOR, { title: 'x', about: { path, branch: 'surprise' } })).error
        .message
    ).toBe('Only values on main can be chosen.');

  // Another visitor answers, but decides nothing.
  const zoe = await send('zoe', events(number), { kind: 'answer', body: 'Me too' });
  expect(zoe.data).toMatchObject({ can_answer: true, can_change_status: false });
  expect((await send('zoe', events(number), { kind: 'closed', body: 'No' })).status).toBe(403);

  const closed = await send('ben', events(number), { kind: 'closed', body: 'Found it' });
  expect(closed.data).toMatchObject({ status: 'closed', can_change_status: true });
  expect((await send('ben', events(number), { kind: 'closed', body: 'x' })).status).toBe(409);
  expect((await send('ben', events(number), { kind: 'reopened' })).data.status).toBe('open');

  // What the team closed, its author cannot open again.
  const team = `${TEAM}/${number}/events`;
  expect((await send('mira', team, { kind: 'closed', body: 'Done' })).status).toBe(200);
  expect((await send('ben', events(number), { kind: 'reopened' })).status).toBe(403);

  // A visitor still has no way into the project itself.
  expect((await send('ben', TEAM)).status).toBe(403);
  expect((await send('ben', TEAM, { title: 'Hi' })).status).toBe(403);
});

it('lets a guest who may only read the project take part in the same way', async () => {
  await db.insert(projectGrants).values({
    grantId: 'grant_zoe',
    projectId,
    namespaceId,
    principalKind: 'human',
    principalId: 'zoe',
    role: 'viewer',
    status: 'active',
  });
  const raised = await send('zoe', TEAM, { title: 'May I ask?' });
  expect(raised).toMatchObject({ status: 201, data: { can_change_status: true } });
  const closed = { kind: 'closed', body: 'No' };
  expect((await send('zoe', `${TEAM}/1/events`, closed)).status).toBe(403);
  expect((await send('zoe', `${TEAM}/${raised.data.number}/events`, closed)).status).toBe(200);
});

it('does not let a key for one project write in another', async () => {
  await share('public', 'values', 'everyone');
  credential = { credential: { kind: 'api_key', id: 'k', projectId: 'other', namespaceId: null } };
  const refused = await send('ben', VISITOR, { title: 'Hi' });
  credential = {};
  expect(refused.status).toBe(403);
});

it('opens only the reading to people without an account', async () => {
  await share('public', 'values', 'everyone');
  const gate = new Hono().basePath('/api');
  gate.use('*', authMiddleware as never);
  gate.route('/', publicIssueRoutes);
  const ask = async (path: string, method = 'GET') =>
    (await gate.request(`/api${path.replace('{id}', projectId)}`, { method })).status;
  expect(await ask(GUEST)).toBe(200);
  expect(await ask(`${GUEST}/1`)).toBe(200);
  expect(await ask(`${VISITOR}/1`)).toBe(401);
  expect(await ask(VISITOR, 'POST')).toBe(401);
  expect(await ask(GUEST, 'POST')).toBe(401);
});
