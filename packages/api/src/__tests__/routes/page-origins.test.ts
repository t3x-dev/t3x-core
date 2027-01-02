import { createYOpsState } from '@t3x-dev/core';
import { type AnyDB, apiKeys, ensureMainBranch, insertProject, users } from '@t3x-dev/storage';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { factNotes, factOrigins } from '../../lib/fact-origins';
import { commitRepositoryYOpsState } from '../../lib/repository-state-transition';
import { setupTestDB, testData } from '../setup';

let db: AnyDB;
let cleanup: () => Promise<void>;
let projectId: string;
let head: string | null = null;
const commits: string[] = [];

beforeAll(async () => {
  const setup = await setupTestDB();
  db = setup.db;
  cleanup = setup.cleanup;
  projectId = (await insertProject(db, testData.project({ name: 'Trip' }))).projectId;
  await ensureMainBranch(db, projectId);
  const commit = async (value: Parameters<typeof createYOpsState>[0], who = 'mia') => {
    const result = await commitRepositoryYOpsState({
      db,
      projectId,
      refName: 'main',
      expectedHead: head,
      target: createYOpsState(value),
      actor: { kind: 'human', id: `human:${who}` },
      intent: 'Change',
    });
    head = result.commitDigest;
    commits.push(head);
  };
  await commit({ people: 5, budget: 3900, days: [{ place: 'Kyoto', cost: 200 }] });
  await commit({ people: 7, budget: 3900, days: [{ place: 'Kyoto', cost: 200 }] }, 'lee');
  await commit({
    people: 7,
    budget: 3900,
    days: [
      { place: 'Osaka', cost: 90 },
      { place: 'Kyoto', cost: 200 },
    ],
  });
});
afterAll(async () => cleanup?.());

it('finds the commit that last changed each value, also when a list item moved', async () => {
  const places = [['people'], ['budget'], ['days', '0', 'cost'], ['days', '1', 'cost'], ['days']];
  const origins = await factOrigins(db, projectId, commits[2]!, places);
  expect(
    places.map((place) => commits.indexOf(origins.get(JSON.stringify(place))!.digest))
  ).toEqual([1, 0, 2, 0, 2]);
  // An older version keeps its own answer.
  const older = await factOrigins(db, projectId, commits[0]!, [['people']]);
  expect(older.get('["people"]')!.digest).toBe(commits[0]);
});

it('tells readers outside the project that a person committed it, but not who', async () => {
  const input = { projectId, commit: commits[2]!, places: [['people']] };
  const open = (await factNotes(db, input)).get('["people"]')!;
  expect(open.lines).toEqual([
    'People',
    expect.stringMatching(/^Committed by a person, \d+ \w+ \d{4}$/),
  ]);
  expect(open).not.toHaveProperty('quote');
  expect(open).not.toHaveProperty('links');
  const inside = await factNotes(db, { ...input, member: { repositoryPath: '/mia/trip' } });
  const [change, yaml] = inside.get('["people"]')!.links!;
  expect(change!.href).toBe(`/mia/trip/history?commit=${encodeURIComponent(commits[1]!)}`);
  const line = new URL(yaml!.href, 'https://t3x.local');
  expect(line.pathname).toBe('/mia/trip');
  expect(Object.fromEntries(line.searchParams)).toEqual({
    commit: commits[2],
    share: 'yaml',
    line: '["people"]',
  });
});

it('names an AI app to people in the project only', async () => {
  await db.insert(users).values({ id: 'user_page_origins', username: 'mia' });
  await db.insert(apiKeys).values({
    id: 'page_origins_app',
    keyPrefix: 't3xk_page',
    keyHash: 'page_origins',
    name: 'Claude',
    projectId,
    principalKind: 'agent',
    delegatorUserId: 'user_page_origins',
    createdAt: new Date(),
  });
  const { commitDigest: commit } = await commitRepositoryYOpsState({
    db,
    projectId,
    refName: 'main',
    expectedHead: head,
    target: createYOpsState({ people: 7, budget: 4200 }),
    actor: { kind: 'agent', id: 'agent:api-key:page_origins_app' },
    intent: 'Change',
  });
  const input = { projectId, commit, places: [['budget']] };
  const open = (await factNotes(db, input)).get('["budget"]')!;
  expect(open.lines[1]).toMatch(/^Committed \d/);
  const inside = await factNotes(db, { ...input, member: {} });
  expect(inside.get('["budget"]')!.lines[1]).toMatch(/^Committed by Claude for @mia, /);
});
