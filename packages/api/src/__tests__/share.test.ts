/**
 * Share Link Route Tests
 *
 * Integration tests for Share Link API endpoints.
 */

import { createYOpsState } from '@t3x-dev/core';
import type { AnyDB } from '@t3x-dev/storage';
import {
  createComparison,
  createShareToken,
  deleteProject,
  ensureMainBranch,
  insertProject,
  insertRun,
  updateRun,
} from '@t3x-dev/storage';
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
  let testRunId: string;
  const app = new Hono();
  app.route('/', shareRoutes);

  beforeAll(async () => {
    const setup = await setupTestDB();
    mockDB = setup.db;
    cleanup = setup.cleanup;

    // Create a test project
    const project = await insertProject(mockDB, testData.project({ name: 'Share Test Project' }));
    testProjectId = project.projectId;

    // Create a test run
    const run = await insertRun(mockDB, {
      run_id: 'run_share_fixture',
      project_id: testProjectId,
      status: 'completed',
    });
    testRunId = run.runId;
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
          entity_type: 'run',
          entity_id: testRunId,
        }),
      });

      expect(res.status).toBe(201);

      const data: ApiResponse = await res.json();
      expect(data.success).toBe(true);
      expect(data.data.id).toMatch(/^share_/);
      expect(data.data.token).toBeDefined();
      expect(data.data.token.length).toBeGreaterThan(0);
      expect(data.data.entity_type).toBe('run');
      expect(data.data.entity_id).toBe(testRunId);
      expect(data.data.project_id).toBe(testProjectId);
      expect(data.data.created_at).toBeDefined();
      expect(data.data.revoked_at).toBeNull();
    });

    it('stops a link after the hours it was given, and refuses a time that is not a whole hour', async () => {
      const create = (expires_in_hours: unknown) =>
        app.request('/v1/share', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ entity_type: 'run', entity_id: testRunId, expires_in_hours }),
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
          entity_type: 'run',
          entity_id: 'run_nonexistent_id',
        }),
      });

      expect(res.status).toBe(404);

      const data: ApiResponse = await res.json();
      expect(data.success).toBe(false);
      expect(data.error.code).toBe('SHARE_ENTITY_NOT_FOUND');
    });

    it('returns 400 for missing required fields', async () => {
      const res = await app.request('/v1/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entity_type: 'run',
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
          entity_type: 'run',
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
          entity_type: 'run',
          entity_id: testRunId,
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
      expect(data.data.token_info.entity_type).toBe('run');
      expect(data.data.token_info.entity_id).toBe(testRunId);
      expect(data.data.entity.passed).toBe(true);
    });

    it('shows only the result of a run, never its prompt, inputs, trace or workflow', async () => {
      const run = await insertRun(mockDB, {
        run_id: 'run_share_private',
        project_id: testProjectId,
        status: 'completed',
        leaf_json: JSON.stringify({ content: 'PRIVATE prompt' }),
        inputs_json: JSON.stringify({ question: 'PRIVATE input' }),
        workflow_json: JSON.stringify({ webhook_id: 'PRIVATE workflow' }),
        metadata_json: JSON.stringify({ model: 'model-a', test_case: 'PRIVATE case' }),
        full_trace_json: JSON.stringify({ steps: ['PRIVATE trace'] }),
        trace_summary_json: JSON.stringify({
          latency_ms: 1200,
          tokens: { total_tokens: 50 },
          last_output: 'PRIVATE summary',
        }),
        result_json: JSON.stringify({
          run_report: { eval_result: { passed: false, score: 0.4, reason: 'PRIVATE reason' } },
          assertions: [{ id: 'a1', type: 'fail', message: 'Shown message', evidence: 'PRIVATE' }],
          evidence_pack: 'PRIVATE evidence',
        }),
      });
      await updateRun(mockDB, run.runId, { title: 'Shown title', tags: ['shown'] });
      const link = await createShareToken(mockDB, {
        entity_type: 'run',
        entity_id: run.runId,
        project_id: testProjectId,
      });

      const response = await app.request(`/v1/share/${link.token}`);
      const body = await response.text();
      expect(body).not.toContain('PRIVATE');
      expect(JSON.parse(body).data.entity).toEqual({
        title: 'Shown title',
        description: null,
        tags: ['shown'],
        passed: false,
        score: 0.4,
        latency_ms: 1200,
        total_tokens: 50,
        model: 'model-a',
        assertions: [{ passed: false, message: 'Shown message' }],
      });
    });

    it('shows only the figures of a comparison, never the ids of its runs', async () => {
      const side = {
        model: 'model-a',
        prompt_version: 'v1',
        run_count: 2,
        pass_rate: 0.5,
        avg_score: 0.7,
        avg_latency_ms: 900,
        avg_tokens: 40,
      };
      const comparison = await createComparison(mockDB, {
        comparison_id: 'comp_share_private',
        project_id: testProjectId,
        title: 'Two models',
        control_config: { model: 'model-a', prompt_version: 'v1' },
        treatment_config: { model: 'model-b', prompt_version: 'v1' },
        control_run_ids: ['run_PRIVATE'],
        treatment_run_ids: [],
        result_snapshot: {
          winner: 'control',
          control: { ...side, outputs: ['PRIVATE output'] },
          treatment: { ...side, model: 'model-b' },
          runs: ['PRIVATE run'],
        },
      });
      const link = await createShareToken(mockDB, {
        entity_type: 'comparison',
        entity_id: comparison.comparisonId,
        project_id: testProjectId,
      });

      const body = await (await app.request(`/v1/share/${link.token}`)).text();
      expect(body).not.toContain('PRIVATE');
      expect(JSON.parse(body).data.entity).toEqual({
        title: 'Two models',
        winner: 'control',
        control: side,
        treatment: { ...side, model: 'model-b' },
      });
    });

    it('no longer resolves a historical Leaf share token', async () => {
      const share = await createShareToken(mockDB, {
        entity_type: 'leaf',
        entity_id: 'leaf_archived',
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
          entity_type: 'run',
          entity_id: testRunId,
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
          entity_type: 'run',
          entity_id: testRunId,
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
    let entityRunId: string;

    beforeAll(async () => {
      // Create a run specifically for list tests
      const run = await insertRun(mockDB, {
        run_id: 'run_share_list',
        project_id: testProjectId,
        status: 'completed',
      });
      entityRunId = run.runId;

      // Create multiple share tokens for this run
      for (let i = 0; i < 3; i++) {
        await app.request('/v1/share', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            entity_type: 'run',
            entity_id: entityRunId,
          }),
        });
      }
    });

    it('lists share tokens for an entity', async () => {
      const res = await app.request(`/v1/share/entity/run/${entityRunId}`);

      expect(res.status).toBe(200);

      const data: ApiResponse = await res.json();
      expect(data.success).toBe(true);
      expect(Array.isArray(data.data)).toBe(true);
      expect(data.data.length).toBe(3);
      expect(data.data.every((t: ApiResponse) => t.entity_id === entityRunId)).toBe(true);
      expect(data.data.every((t: ApiResponse) => t.entity_type === 'run')).toBe(true);
    });

    it('returns empty array for entity with no tokens', async () => {
      const res = await app.request('/v1/share/entity/run/run_no_tokens');

      expect(res.status).toBe(200);

      const data: ApiResponse = await res.json();
      expect(data.success).toBe(true);
      expect(data.data).toEqual([]);
    });

    it('excludes revoked tokens from list', async () => {
      // Create a run with known tokens
      const run = await insertRun(mockDB, {
        run_id: 'run_share_revoke',
        project_id: testProjectId,
        status: 'completed',
      });

      // Create 2 tokens
      const res1 = await app.request('/v1/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entity_type: 'run',
          entity_id: run.runId,
        }),
      });
      const data1: ApiResponse = await res1.json();

      await app.request('/v1/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entity_type: 'run',
          entity_id: run.runId,
        }),
      });

      // Revoke first token
      await app.request(`/v1/share/${data1.data.id}`, {
        method: 'DELETE',
      });

      // List should show only 1
      const listRes = await app.request(`/v1/share/entity/run/${run.runId}`);
      const listData: ApiResponse = await listRes.json();

      expect(listData.success).toBe(true);
      expect(listData.data).toHaveLength(1);
      expect(listData.data[0].id).not.toBe(data1.data.id);
    });
  });
});
