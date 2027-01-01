/**
 * Cursor Pagination — P2 Queries
 *
 * Verifies cursor-based pagination for the P2 list functions:
 * findProjects and findBranchesByProject.
 *
 * Pattern: create 3 items, paginate with limit=2, verify two pages.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AnyDB } from '../adapters';
import { findBranchesByProject, insertBranch } from '../queries/branches';
import { decodeCursor } from '../queries/pagination';
import { findProjects, insertProject } from '../queries/projects';
import { createTestDB, sleep } from './setup';

describe('Cursor Pagination — P2 queries', () => {
  let db: AnyDB;
  let cleanup: () => Promise<void>;
  let testProjectId: string;

  beforeAll(async () => {
    const setup = await createTestDB();
    db = setup.db;
    cleanup = setup.cleanup;

    // Create a test project for queries that need projectId
    const proj = await insertProject(db, { name: 'Cursor P2 Test' });
    testProjectId = proj.projectId;
  });

  afterAll(async () => {
    await cleanup();
  });

  // =========================================================================
  // findProjects
  // =========================================================================
  it('findProjects with cursor paginates correctly', async () => {
    // Create 3 projects with distinct timestamps
    await insertProject(db, { name: 'Proj A' });
    await sleep(10);
    await insertProject(db, { name: 'Proj B' });
    await sleep(10);
    await insertProject(db, { name: 'Proj C' });

    // Page 1: cursor="" (first page), limit=2
    const page1 = await findProjects(db, { cursor: '', limit: 2 });
    expect(page1.items).toHaveLength(2);
    expect(page1.has_more).toBe(true);
    expect(page1.next_cursor).toBeTruthy();

    // Page 2: use next_cursor
    const page2 = await findProjects(db, { cursor: page1.next_cursor!, limit: 2 });
    expect(page2.items.length).toBeGreaterThanOrEqual(1);
    // Combined pages should not have duplicates
    const allIds = [...page1.items.map((p) => p.projectId), ...page2.items.map((p) => p.projectId)];
    expect(new Set(allIds).size).toBe(allIds.length);

    // Cursor is decodable
    const decoded = decodeCursor(page1.next_cursor!);
    expect(decoded.t).toBeTruthy();
    expect(decoded.k).toBeTruthy();
  });

  it('findProjects without cursor returns plain array (legacy)', async () => {
    const result = await findProjects(db, { limit: 10 });
    expect(Array.isArray(result)).toBe(true);
  });

  // =========================================================================
  // findBranchesByProject
  // =========================================================================
  it('findBranchesByProject with cursor paginates correctly', async () => {
    // Create 3 branches
    await insertBranch(db, { projectId: testProjectId, name: 'branch-a' });
    await sleep(10);
    await insertBranch(db, { projectId: testProjectId, name: 'branch-b' });
    await sleep(10);
    await insertBranch(db, { projectId: testProjectId, name: 'branch-c' });

    // Page 1
    const page1 = await findBranchesByProject(db, {
      projectId: testProjectId,
      cursor: '',
      limit: 2,
    });
    expect(page1.items).toHaveLength(2);
    expect(page1.has_more).toBe(true);
    expect(page1.next_cursor).toBeTruthy();

    // Page 2
    const page2 = await findBranchesByProject(db, {
      projectId: testProjectId,
      cursor: page1.next_cursor!,
      limit: 2,
    });
    expect(page2.items.length).toBeGreaterThanOrEqual(1);

    // No duplicates
    const allIds = [...page1.items.map((b) => b.branchId), ...page2.items.map((b) => b.branchId)];
    expect(new Set(allIds).size).toBe(allIds.length);
  });

  it('findBranchesByProject without cursor returns plain array (legacy)', async () => {
    const result = await findBranchesByProject(db, { projectId: testProjectId });
    expect(Array.isArray(result)).toBe(true);
  });
});
