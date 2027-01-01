import {
  type AnyDB,
  changeProjectVisibility,
  findBranchByName,
  findProjectById,
  insertBranch,
  insertPersonalNamespace,
  namespaceMemberships,
  type ProjectPublicIssues,
  type ProjectPublicReading,
  users,
} from '@t3x-dev/storage';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { requestPrincipalFromSession } from '../lib/request-principal';
import { commitRoutes } from '../routes/commits.openapi';
import { copyPullRequestRoutes } from '../routes/copy-pull-requests.openapi';
import { projectRoutes } from '../routes/projects.openapi';
import { pullRequestRoutes } from '../routes/pull-requests.openapi';
import type { AppEnv } from '../types';
import { setupTestDB } from './setup';

let db: AnyDB;
let cleanup: () => Promise<void>;
vi.mock('../lib/db', () => ({ getDB: async () => db }));

let person = 'mira';
const app = new Hono<AppEnv>();
app.use('*', async (c, next) => {
  c.set(
    'requestPrincipal',
    requestPrincipalFromSession({ id: `s-${person}`, user_id: person } as never, 'web' as never)
  );
  c.set('apiKey', {
    id: `ak_${person}`,
    user_id: person,
    project_id: null,
    principal_kind: 'human',
    transition_scopes: [],
    key_prefix: 'test',
    name: 'test',
  } as never);
  await next();
});
for (const routes of [projectRoutes, commitRoutes, pullRequestRoutes, copyPullRequestRoutes])
  app.route('/', routes);

async function send(as: string, path: string, body?: unknown) {
  person = as;
  const response = await app.request(path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = await response.json();
  return { status: response.status, data: json.data, error: json.error };
}

async function write(as: string, project_id: string, slots: Record<string, unknown>) {
  const head = (await findBranchByName(db, project_id, 'main'))?.headCommitHash ?? null;
  const made = await send(as, '/v1/commits', {
    project_id,
    branch: 'main',
    expected_head: head,
    message: 'Change',
    content: { trees: [{ key: 'trip', slots, children: [] }], relations: [] },
  });
  expect(made.status, JSON.stringify(made.error)).toBe(200);
}

let original: string;
let copy: string;
async function share(publicReading: ProjectPublicReading, publicIssues?: ProjectPublicIssues) {
  const project = await findProjectById(db, original);
  await changeProjectVisibility(db, {
    projectId: original,
    namespaceId: project!.namespaceId!,
    visibility: 'public',
    publicReading,
    publicIssues,
    actor: { kind: 'human', id: 'mira' },
    publicationConfirmed: true,
  });
}
const offer = async (as = 'ben', title = 'A quieter hotel', branch = 'main', new_branch?: string) =>
  send(as, `/v1/projects/${copy}/original/pull-requests`, {
    branch,
    new_branch,
    title,
    expected_commit: (await findBranchByName(db, copy, branch))!.headCommitHash,
  });
const look = async () => (await send('ben', `/v1/projects/${copy}/original`)).data;

beforeAll(async () => {
  vi.stubEnv('AUTH_DISABLED', 'false');
  ({ db, cleanup } = await setupTestDB());
  for (const id of ['mira', 'ben', 'zoe']) {
    await db.insert(users).values({ id, username: `${id}-name`, email: `${id}@private.test` });
    const { namespaceId } = await insertPersonalNamespace(db, { slug: id, ownerUserId: id });
    await db
      .insert(namespaceMemberships)
      .values({
        membershipId: `member_${id}`,
        namespaceId,
        principalKind: 'human',
        principalId: id,
        role: 'owner',
        status: 'active',
      })
      .onConflictDoNothing();
  }
  original = (await send('mira', '/v1/projects', { name: 'trip' })).data.project_id;
  await write('mira', original, { hotel: 'Near Gion', days: 3 });
  await share('all', 'everyone');
  const made = await send('ben', '/v1/projects', {
    name: 'my-trip',
    copy: { project_id: original, with_content: true },
  });
  expect(made.status, JSON.stringify(made.error)).toBe(201);
  copy = made.data.project_id;
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await cleanup?.();
});

it('has nothing to send before the copy changes', async () => {
  expect(await look()).toMatchObject({
    name: 'mira/trip',
    changes: 0,
    pull_request: null,
    up_to_date: false,
    branch: 'fix/my-trip',
    branch_exists: false,
  });
  expect((await offer()).status).toBe(400);
});

it('sends nothing where the owner does not take changes, or for someone else', async () => {
  await write('ben', copy, { hotel: 'Near the river', days: 3 });
  for (const [reading, issues] of [
    ['values', 'everyone'],
    ['all', 'members'],
    ['all', 'off'],
  ] as const) {
    await share(reading, issues);
    expect(await look()).toBeNull();
    expect((await offer()).status).toBe(404);
  }
  await share('all', 'everyone');
  expect((await offer('zoe')).status).toBeGreaterThanOrEqual(403);
  expect((await send('mira', `/v1/projects/${original}/original`)).data).toBeNull();
});

it('opens a pull request in the original with only the changes of the copy', async () => {
  // The original moved on after the copy was made. That is not undone.
  await write('mira', original, { hotel: 'Near Gion', days: 5 });
  for (const name of ['main', 'Main', 'not a name'])
    expect((await offer('ben', 'A quieter hotel', 'main', name)).status, name).toBe(400);
  const sent = await offer('ben', 'A quieter hotel', 'main', 'fix/quieter-hotel');
  expect(sent.status, JSON.stringify(sent.error)).toBe(201);
  expect(sent.data).toMatchObject({ name: 'mira/trip' });
  const path = `/v1/projects/${original}/pull-requests/${sent.data.number}`;
  const pull = await send('mira', path);
  expect(pull.data).toMatchObject({
    status: 'ready',
    author_id: 'user:ben',
    source_branch: 'fix/quieter-hotel',
    target_branch: 'main',
  });
  const review = await send('mira', `${path}/merge-review`);
  const proposed = review.data.changes.filter(({ from }: { from: string }) => from !== 'target');
  expect(proposed).toEqual([
    expect.objectContaining({ path: '/hotel', source: 'Near the river', conflict: false }),
  ]);
  expect((await offer()).status).toBe(400);
  expect(await look()).toMatchObject({
    up_to_date: true,
    pull_request: sent.data.number,
    branch: 'fix/quieter-hotel',
    branch_exists: true,
  });
});

it('adds later changes to the same pull request while it is open', async () => {
  const before = await look();
  await write('ben', copy, { hotel: 'Near the station', days: 3 });
  expect((await look()).up_to_date).toBe(false);
  const again = await offer('ben', 'Even better');
  expect(again.status).toBe(201);
  expect(again.data.number).toBe(before.pull_request);
  const path = `/v1/projects/${original}/pull-requests/${again.data.number}`;
  const review = await send('mira', `${path}/merge-review`);
  expect(JSON.stringify(review.data.changes)).toContain('Near the station');
});

it('offers only newer work after the owner merged, on a branch with a new name', async () => {
  const { pull_request } = await look();
  const path = `/v1/projects/${original}/pull-requests/${pull_request}`;
  const pull = (await send('mira', path)).data;
  const merged = await send('mira', `${path}/merge`, {
    expected_source_commit_id: pull.source_commit_id,
    expected_target_commit_id: (await findBranchByName(db, original, 'main'))!.headCommitHash,
  });
  expect(merged.status, JSON.stringify(merged.error)).toBe(200);
  expect(await look()).toMatchObject({ changes: 0, pull_request: null, up_to_date: false });
  expect((await offer()).status).toBe(400);

  await write('ben', copy, { hotel: 'Near the station', days: 4 });
  expect(await look()).toMatchObject({ changes: 1, pull_request: null });
  const next = await offer('ben', 'One more day', 'main', 'feature/one-more-day');
  expect(next.status, JSON.stringify(next.error)).toBe(201);
  expect(
    (await send('mira', `/v1/projects/${original}/pull-requests/${next.data.number}`)).data
      .source_branch
  ).toBe('feature/one-more-day');
  expect(next.data.number).not.toBe(pull_request);
  const review = await send(
    'mira',
    `/v1/projects/${original}/pull-requests/${next.data.number}/merge-review`
  );
  const paths = review.data.changes
    .filter(({ from }: { from: string }) => from !== 'target')
    .map((change: { path: string }) => change.path);
  expect(paths).toEqual(['/days']);
});

it('sends only what the person saw, and any branch of the copy', async () => {
  const main = (await findBranchByName(db, copy, 'main'))!.headCommitHash;
  await insertBranch(db, { projectId: copy, name: 'food', headCommitHash: main });
  const made = await send('ben', '/v1/commits', {
    project_id: copy,
    branch: 'food',
    expected_head: main,
    message: 'Food',
    content: {
      trees: [
        { key: 'trip', slots: { hotel: 'Near the station', days: 4, food: 'Ramen' }, children: [] },
      ],
      relations: [],
    },
  });
  expect(made.status, JSON.stringify(made.error)).toBe(200);
  const old = await send('ben', `/v1/projects/${copy}/original/pull-requests`, {
    branch: 'food',
    title: 'Food',
    expected_commit: main,
  });
  expect(old.status).toBe(409);
  const sent = await offer('ben', 'Food', 'food');
  expect(sent.status, JSON.stringify(sent.error)).toBe(201);
  const pull = await send('mira', `/v1/projects/${original}/pull-requests/${sent.data.number}`);
  expect(pull.data.source_branch).toBe('food');
  const food = await send('ben', `/v1/projects/${copy}/original?branch=food`);
  expect(food.data).toMatchObject({ pull_request: sent.data.number, up_to_date: true });
  expect((await look()).pull_request).not.toBe(sent.data.number);
});

it('never overwrites what someone else committed to the branch', async () => {
  const { pull_request } = await look();
  const name = (await send('mira', `/v1/projects/${original}/pull-requests/${pull_request}`)).data
    .source_branch;
  const head = (await findBranchByName(db, original, name))!.headCommitHash;
  const fixed = await send('mira', '/v1/commits', {
    project_id: original,
    branch: name,
    expected_head: head,
    message: 'Fix',
    content: {
      trees: [{ key: 'trip', slots: { hotel: 'Fixed', days: 4 }, children: [] }],
      relations: [],
    },
  });
  expect(fixed.status, JSON.stringify(fixed.error)).toBe(200);
  const after = (await findBranchByName(db, original, name))!.headCommitHash;
  expect(await look()).toMatchObject({ pull_request, up_to_date: true });
  await write('ben', copy, { hotel: 'Near the park', days: 4 });
  const sent = await offer('ben', 'Near the park');
  expect(sent.status, JSON.stringify(sent.error)).toBe(201);
  expect(sent.data.number).not.toBe(pull_request);
  expect((await findBranchByName(db, original, name))!.headCommitHash).toBe(after);
});

it('gives the sender no other way to write in the original', async () => {
  const { pull_request } = await look();
  const path = `/v1/projects/${original}/pull-requests/${pull_request}`;
  expect((await send('ben', `${path}/merge`, {})).status).not.toBe(200);
  const head = (await findBranchByName(db, original, 'main'))!.headCommitHash;
  const direct = await send('ben', '/v1/commits', {
    project_id: original,
    branch: 'main',
    expected_head: head,
    content: { trees: [], relations: [] },
  });
  expect(direct.status).toBeGreaterThanOrEqual(403);
  expect((await findBranchByName(db, original, 'main'))!.headCommitHash).toBe(head);
});
