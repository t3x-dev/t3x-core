import { createRepositorySemanticState } from '@t3x-dev/core';
import {
  type AnyDB,
  ensureMainBranch,
  getVerifiedTransitionCommitGraph,
  insertProject,
} from '@t3x-dev/storage';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

vi.mock('../../lib/fact-origins', async (load) => {
  const real = await load<typeof import('../../lib/fact-origins')>();
  return { ...real, factNotes: vi.fn(real.factNotes) };
});

import { factNotes } from '../../lib/fact-origins';
import { fillDesign, pagesWithOrigins } from '../../lib/page-design';
import { commitRepositoryYOpsState } from '../../lib/repository-state-transition';
import { setupTestDB, testData } from '../setup';

let db: AnyDB;
let cleanup: () => Promise<void>;
let projectId: string;
let head: string | null = null;

beforeAll(async () => {
  const setup = await setupTestDB();
  db = setup.db;
  cleanup = setup.cleanup;
  projectId = (await insertProject(db, testData.project({ name: 'Clinic' }))).projectId;
  await ensureMainBranch(db, projectId);
  for (const staff of [7, 21]) {
    const result = await commitRepositoryYOpsState({
      db,
      projectId,
      refName: 'main',
      expectedHead: head,
      // One root, whose name the YAML file leaves out.
      target: createRepositorySemanticState({
        trees: [{ key: 'clinic', slots: { staff, beds: 12 }, children: [] }],
        relations: [],
      }),
      actor: { kind: 'human', id: 'human:mia' },
      intent: 'Change',
    });
    head = result.commitDigest;
  }
});
afterAll(async () => cleanup?.());

async function pages() {
  const source = '<p>{{clinic/staff}}</p><p>{{clinic/beds}}</p>';
  const graph = (await getVerifiedTransitionCommitGraph(db, projectId, head!))!;
  return pagesWithOrigins(db, {
    projectId,
    source,
    commitDigest: head!,
    graph,
    title: 'Clinic',
    filled: fillDesign(source, head!, graph, 'Clinic'),
    member: { repositoryPath: '/mia/clinic' },
  });
}

it('compares values with the file and follows each link', async () => {
  const { page, checked, check } = await pages();
  expect(check).toEqual({
    total: 2,
    matched: 2,
    different: [],
    links: { total: 4, matched: 4, different: [] },
  });
  expect(checked).toContain('See in YAML');
  expect(page).not.toContain('See in YAML');
});

it('leaves out a link that leads to another value or another version', async () => {
  const real =
    await vi.importActual<typeof import('../../lib/fact-origins')>('../../lib/fact-origins');
  vi.mocked(factNotes).mockImplementation(async (...args) => {
    const notes = await real.factNotes(...args);
    const staff = notes.get('["clinic","staff"]')!;
    const beds = notes.get('["clinic","beds"]')!;
    // The line of another field, and the commit that changed another field.
    if (staff.links && beds.links)
      [staff.links, beds.links] = [
        [staff.links[0]!, beds.links[1]!],
        [staff.links[0]!, beds.links[1]!],
      ];
    return notes;
  });
  const { checked, check } = await pages();
  expect(check).toMatchObject({ total: 2, matched: 2, links: { total: 4, matched: 2 } });
  expect(check!.links!.different.map(({ place }) => place)).toEqual([
    ['clinic', 'staff'],
    ['clinic', 'beds'],
  ]);
  expect(checked!.match(/<a /g)).toHaveLength(2);
});
