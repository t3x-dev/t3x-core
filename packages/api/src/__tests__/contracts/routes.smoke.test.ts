/**
 * Routes Smoke Tests (Route Existence Tests)
 *
 * These tests ensure critical API routes exist and haven't been accidentally deleted or renamed.
 * They don't test functionality, just that the routes respond (not 404).
 *
 * IMPORTANT: If these tests fail, it means a critical route was removed or renamed.
 * Before removing a route, update the frontend API adapters in
 * apps/web/src/infrastructure/*.ts.
 */

import type { AnyDB } from '@t3x-dev/storage';
import { ensureMainBranch, insertProject } from '@t3x-dev/storage';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setupTestDB } from '../setup';

// Mock the database module
let mockDB: AnyDB;

vi.mock('../../lib/db', () => ({
  getDB: vi.fn(() => Promise.resolve(mockDB)),
  closeDB: vi.fn(() => Promise.resolve()),
}));

import { generationRoutes } from '../../routes/chat.openapi';
import { contextRoutes } from '../../routes/context.openapi';
import { materialsRoutes } from '../../routes/materials.openapi';
import { projectRoutes } from '../../routes/projects.openapi';
// Import all route modules
import { statusRoutes } from '../../routes/status.openapi';

describe('Critical Routes Smoke Tests', () => {
  let cleanup: () => Promise<void>;
  let smokeProjectId: string;
  const app = new Hono();

  // Mount all routes
  app.route('/', statusRoutes);
  app.route('/', projectRoutes);
  app.route('/', generationRoutes);
  app.route('/', contextRoutes);
  app.route('/', materialsRoutes);

  beforeAll(async () => {
    const setup = await setupTestDB();
    mockDB = setup.db;
    cleanup = setup.cleanup;
    smokeProjectId = (await insertProject(mockDB, { name: 'Query surface smoke project' }))
      .projectId;
    await ensureMainBranch(mockDB, smokeProjectId);
  });

  afterAll(async () => {
    await cleanup();
  });

  describe('Core Routes', () => {
    const coreRoutes = [
      { method: 'GET', path: '/v1/status', description: 'Health/status check' },
      { method: 'GET', path: '/v1/projects', description: 'List projects' },
    ];

    it.each(coreRoutes)('$method $path exists ($description)', async ({ method, path }) => {
      const res = await app.request(path, { method });
      expect(res.status).not.toBe(404);
    });
  });

  describe('Project query and generation surfaces', () => {
    it('serves context and material reads through their mounted routes', async () => {
      const requests = [
        app.request(`/v1/projects/${smokeProjectId}/context`),
        app.request(`/v1/projects/${smokeProjectId}/materials`),
      ];

      for (const response of await Promise.all(requests)) {
        expect(response.status).toBe(200);
      }
    });

    it('mounts the generation route before provider work', async () => {
      const invalidBody = JSON.stringify({});
      const nonStreaming = await app.request('/v1/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: invalidBody,
      });

      expect(nonStreaming.status).toBe(400);
    });
  });
});
