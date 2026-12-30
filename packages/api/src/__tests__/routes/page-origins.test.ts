import { createYOpsState } from '@t3x-dev/core';
import { type AnyDB, ensureMainBranch, insertProject } from '@t3x-dev/storage';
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

it('tells readers outside the project that a person approved it, but not who', async () => {
  const input = { projectId, commit: commits[2]!, places: [['people']] };
  const open = (await factNotes(db, input)).get('["people"]')!;
  expect(open.lines).toEqual([
    'People',
    expect.stringMatching(/^Approved by a person, \d+ \w+ \d{4}$/),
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
