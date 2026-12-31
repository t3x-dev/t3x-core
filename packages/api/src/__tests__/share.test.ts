/**
 * Share Link Route Tests
 *
 * Integration tests for Share Link API endpoints.
 */

import { createYOpsState } from '@t3x-dev/core';
import type { AnyDB } from '@t3x-dev/storage';
import { createShareToken, deleteProject, ensureMainBranch, insertProject } from '@t3x-dev/storage';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { commitRepositoryYOpsState } from '../lib/repository-state-transition';
import { setupTestDB, testData } from './setup';

// biome-ignore lint/suspicious/noExplicitAny: test helper
type ApiResponse = any;

// Mock the database module before importing routes
let mockDB: AnyDB;

vi.mock('../lib/db', () => ({
  getDB: vi.fn(() => Promise.resolve(mockDB)),
  closeDB: vi.fn(() => Promise.resolve()),
}));

// Import routes after mocking
import { shareRoutes } from '../routes/share.openapi';

describe('Share Routes', () => {
  let cleanup: () => Promise<void>;
  let testProjectId: string;
  let testDigest: string;
  const app = new Hono();
  app.route('/', shareRoutes);

  beforeAll(async () => {
    const setup = await setupTestDB();
    mockDB = setup.db;
    cleanup = setup.cleanup;

    // Create a test project
    const project = await insertProject(mockDB, testData.project({ name: 'Share Test Project' }));
    testProjectId = project.projectId;

    await ensureMainBranch(mockDB, testProjectId);
    ({ commitDigest: testDigest } = await commitRepositoryYOpsState({
      db: mockDB,
      projectId: testProjectId,
      refName: 'main',
      expectedHead: null,
      target: createYOpsState({ price: '$12' }),
      actor: { kind: 'human', id: 'human:test' },
      intent: 'First version',
    }));
  });

  afterAll(async () => {
    await cleanup();
  });

  describe('POST /v1/share', () => {
    it('creates a share token when entity exists', async () => {
      const res = await app.request('/v1/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entity_type: 'commit',
          entity_id: testDigest,
        }),
      });

      expect(res.status).toBe(201);

      const data: ApiResponse = await res.json();
      expect(data.success).toBe(true);
      expect(data.data.id).toMatch(/^share_/);
      expect(data.data.token).toBeDefined();
      expect(data.data.token.length).toBeGreaterThan(0);
      expect(data.data.entity_type).toBe('commit');
      expect(data.data.entity_id).toBe(testDigest);
      expect(data.data.project_id).toBe(testProjectId);
      expect(data.data.created_at).toBeDefined();
      expect(data.data.revoked_at).toBeNull();
    });

    it('stops a link after the hours it was given, and refuses a time that is not a whole hour', async () => {
      const create = (expires_in_hours: unknown) =>
        app.request('/v1/share', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ entity_type: 'commit', entity_id: testDigest, expires_in_hours }),
        });
      const created = await create(24);
      expect(created.status).toBe(201);
      const link = ((await created.json()) as ApiResponse).data;
      expect(Date.parse(link.expires_at) - Date.now()).toBeGreaterThan(23.9 * 3_600_000);
      expect(Date.parse(link.expires_at) - Date.now()).toBeLessThanOrEqual(24 * 3_600_000);
      for (const hours of [0, 1.5, -1, null, '24']) expect((await create(hours)).status).toBe(400);
    });

    it('returns 404 when entity not found', async () => {
      const res = await app.request('/v1/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entity_type: 'commit',
          entity_id: `sha256:${'f'.repeat(64)}`,
        }),
      });

      expect(res.status).toBe(404);

      const data: ApiResponse = await res.json();
      expect(data.success).toBe(false);
      expect(data.error.code).toBe('NOT_FOUND');
    });

    it('returns 400 for missing required fields', async () => {
      const res = await app.request('/v1/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entity_type: 'commit',
          // missing entity_id
        }),
      });

      expect(res.status).toBe(400);

      const data: ApiResponse = await res.json();
      expect(data.success).toBe(false);
    });

    it('returns 400 for empty entity_id', async () => {
      const res = await app.request('/v1/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entity_type: 'commit',
          entity_id: '',
        }),
      });

      expect(res.status).toBe(400);

      const data: ApiResponse = await res.json();
      expect(data.success).toBe(false);
    });
  });

  describe('GET /v1/share/:token', () => {
    let createdToken: string;

    beforeAll(async () => {
      // Create a share token to test with
      const res = await app.request('/v1/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entity_type: 'commit',
          entity_id: testDigest,
        }),
      });
      const data: ApiResponse = await res.json();
      createdToken = data.data.token;
    });

    it('resolves a valid share token', async () => {
      const res = await app.request(`/v1/share/${createdToken}`);

      expect(res.status).toBe(200);

      const data: ApiResponse = await res.json();
      expect(data.success).toBe(true);
      expect(data.data.token_info).toBeDefined();
      expect(data.data.token_info.token).toBe(createdToken);
      expect(data.data.token_info.entity_type).toBe('commit');
      expect(data.data.token_info.entity_id).toBe(testDigest);
      expect(data.data.entity).toEqual({ digest: testDigest });
    });

    it.each([
      'leaf',
      'run',
      'comparison',
    ])('no longer resolves an old link to a %s', async (type) => {
      const share = await createShareToken(mockDB, {
        entity_type: type as 'leaf',
        entity_id: `${type}_archived`,
        project_id: testProjectId,
      });

      const response = await app.request(`/v1/share/${share.token}`);
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({
        success: false,
        error: { code: 'SHARE_ENTITY_NOT_FOUND' },
      });
    });

    it('returns 404 for invalid token', async () => {
      const res = await app.request('/v1/share/invalid_token_value_here');

      expect(res.status).toBe(404);

      const data: ApiResponse = await res.json();
      expect(data.success).toBe(false);
      expect(data.error.code).toBe('SHARE_TOKEN_NOT_FOUND');
    });

    it('returns 404 for revoked token', async () => {
      // Create a new share token
      const createRes = await app.request('/v1/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entity_type: 'commit',
          entity_id: testDigest,
        }),
      });
      const createData: ApiResponse = await createRes.json();
      const tokenValue = createData.data.token;
      const tokenId = createData.data.id;

      // Revoke it
      await app.request(`/v1/share/${tokenId}`, {
        method: 'DELETE',
      });

      // Try to resolve the revoked token
      const res = await app.request(`/v1/share/${tokenValue}`);

      expect(res.status).toBe(404);

      const data: ApiResponse = await res.json();
      expect(data.success).toBe(false);
      expect(data.error.code).toBe('SHARE_TOKEN_NOT_FOUND');
    });
  });

  describe('a shared version', () => {
    async function sharedVersion(name: string) {
      const project = await insertProject(mockDB, testData.project({ name }));
      await ensureMainBranch(mockDB, project.projectId);
      const { commitDigest } = await commitRepositoryYOpsState({
        db: mockDB,
        projectId: project.projectId,
        refName: 'main',
        expectedHead: null,
        target: createYOpsState({ price: '$24 <b>' }),
        actor: { kind: 'human', id: 'secret-person' },
        intent: 'Private reason',
      });
      const response = await app.request('/v1/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entity_type: 'commit',
          entity_id: commitDigest,
          project_id: project.projectId,
        }),
      });
      expect(response.status).toBe(201);
      const { data }: ApiResponse = await response.json();
      return { projectId: project.projectId, commitDigest, link: data };
    }

    it('gives readers the page only, without people, reasons or history', async () => {
      const { link, commitDigest } = await sharedVersion('Shared trip');
      const response = await app.request(`/v1/share/${link.token}`);
      const body = await response.text();
      const { data } = JSON.parse(body);
      expect(data.entity).toEqual({ digest: commitDigest });
      expect(data.page).toContain('$24 &lt;b&gt;');
      expect(body).not.toMatch(/secret-person|Private reason/);
      expect(data.token_info.created_by).toBeNull();
    });

    it('stops working when the project is deleted', async () => {
      const { link, projectId } = await sharedVersion('Deleted trip');
      await deleteProject(mockDB, projectId);
      expect((await app.request(`/v1/share/${link.token}`)).status).toBe(404);
    });

    it('lists a link only for people who can read the project', async () => {
      const { link, commitDigest } = await sharedVersion('Listed trip');
      const path = `/v1/share/entity/commit/${encodeURIComponent(commitDigest)}`;
      const list = async () => ((await (await app.request(path)).json()) as ApiResponse).data;
      expect(await list()).toEqual([expect.objectContaining({ id: link.id })]);
      const previous = process.env.AUTH_DISABLED;
      process.env.AUTH_DISABLED = 'false';
      try {
        expect(await list()).toEqual([]);
      } finally {
        if (previous === undefined) delete process.env.AUTH_DISABLED;
        else process.env.AUTH_DISABLED = previous;
      }
    });
  });

  describe('DELETE /v1/share/:id', () => {
    it('revokes a share token', async () => {
      // Create a share token
      const createRes = await app.request('/v1/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entity_type: 'commit',
          entity_id: testDigest,
        }),
      });
      const createData: ApiResponse = await createRes.json();
      const tokenId = createData.data.id;

      // Revoke it
      const res = await app.request(`/v1/share/${tokenId}`, {
        method: 'DELETE',
      });

      expect(res.status).toBe(200);

      const data: ApiResponse = await res.json();
      expect(data.success).toBe(true);
      expect(data.data.id).toBe(tokenId);
      expect(data.data.revoked_at).not.toBeNull();
    });

    it('returns 404 for non-existent id', async () => {
      const res = await app.request('/v1/share/share_nonexistent_id', {
        method: 'DELETE',
      });

      expect(res.status).toBe(404);

      const data: ApiResponse = await res.json();
      expect(data.success).toBe(false);
      expect(data.error.code).toBe('SHARE_TOKEN_NOT_FOUND');
    });
  });

  describe('GET /v1/share/entity/:type/:id', () => {
    it('lists the active links of a version, without the revoked ones', async () => {
      const project = await insertProject(mockDB, testData.project({ name: 'Listed links' }));
      await ensureMainBranch(mockDB, project.projectId);
      const { commitDigest } = await commitRepositoryYOpsState({
        db: mockDB,
        projectId: project.projectId,
        refName: 'main',
        expectedHead: null,
        target: createYOpsState({ price: '$36' }),
        actor: { kind: 'human', id: 'human:test' },
        intent: 'Another version',
      });
      const path = `/v1/share/entity/commit/${encodeURIComponent(commitDigest)}`;
      const list = async (): Promise<ApiResponse> => (await app.request(path)).json();
      expect(await list()).toEqual({ success: true, data: [] });

      const create = async () =>
        (
          (await (
            await app.request('/v1/share', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ entity_type: 'commit', entity_id: commitDigest }),
            })
          ).json()) as ApiResponse
        ).data.id;
      const first = await create();
      const second = await create();
      const ids = async () => (await list()).data.map(({ id }: { id: string }) => id).sort();
      expect(await ids()).toEqual([first, second].sort());

      await app.request(`/v1/share/${first}`, { method: 'DELETE' });
      expect(await ids()).toEqual([second]);
    });
  });
});
