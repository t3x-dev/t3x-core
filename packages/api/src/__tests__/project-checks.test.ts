import {
  type AnyDB,
  createPullRequest,
  createValidationFinding,
  createValidationRun,
  createValidationStepRun,
  createYSchemaValidationRun,
  insertProject,
  listProjectCheckRecords,
  recordPullRequestCheckRun,
  replacePullRequestChecks,
} from '@t3x-dev/storage';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setupTestDB, testData } from './setup';

let db: AnyDB;
vi.mock('../lib/db', () => ({ getDB: () => Promise.resolve(db) }));

import { projectChecksRoutes } from '../routes/project-checks.openapi';
import { projectReviewsRoutes } from '../routes/project-reviews.openapi';

interface RecordData {
  id: string;
  kind: string;
  created_at: string;
  payload: Record<string, unknown>;
}
interface ListResponse {
  data: { records: RecordData[]; next_cursor: string | null };
}

describe('Project checks read surface', () => {
  const app = new Hono().route('/', projectChecksRoutes).route('/', projectReviewsRoutes);
  let cleanup: () => Promise<void>;
  let projectId: string;
  let otherProjectId: string;
  let runId: string;
  let prId: string;
  beforeAll(async () => {
    const setup = await setupTestDB();
    db = setup.db;
    cleanup = setup.cleanup;
    projectId = (await insertProject(db, testData.project({ name: 'Checks' }))).projectId;
    otherProjectId = (await insertProject(db, testData.project({ name: 'Other checks' })))
      .projectId;
    const input = {
      workspace_id: 'ws:main',
      subject_hash: 'subject',
      workflow_name: 'config',
      workflow_hash: 'workflow',
      input_hash: 'input',
      validator_hash: 'validator',
      provider: 'local',
      status: 'failed' as const,
      gate_status: 'blocked' as const,
    };
    runId = (await createValidationRun(db, { ...input, project_id: projectId })).id;
    await createValidationRun(db, { ...input, project_id: otherProjectId });
    const step = await createValidationStepRun(db, {
      run_id: runId,
      step_id: 'validate',
      name: 'Validate',
      status: 'failed',
      log_excerpt: 'bad field',
      log_truncated: true,
    });
    await createValidationFinding(db, {
      run_id: runId,
      step_run_id: step.id,
      severity: 'error',
      code: 'BAD_FIELD',
      message: 'Bad field',
      state_path: 'device/name',
    });
    await createYSchemaValidationRun(db, {
      project_id: projectId,
      commit_hash: 'commit',
      schema_name: 'device',
      schema_version: '1',
      schema_hash: 'schema',
      validator_version: '1',
      status: 'passed',
      valid: true,
      ready: true,
      error_count: 0,
      gap_count: 0,
      fix_count: 0,
      result_json: {},
    });
    const pr = await createPullRequest(db, {
      projectId,
      title: 'Device update',
      sourceBranch: 'feature',
      targetBranch: 'main',
      sourceCommitHash: 'source',
      targetBaseCommitHash: 'target',
      authorId: 'test',
    });
    prId = pr.pullRequestId;
    await replacePullRequestChecks(db, prId, [
      { kind: 'merge_simulation', status: 'passed', title: 'Merge preparation' },
    ]);
    // Equal timestamps exercise the ID tiebreaker across different evidence tables.
    await setup.sql`UPDATE validation_runs SET created_at = '2026-10-23T00:00:00.123456Z' WHERE project_id = ${projectId}`;
    await setup.sql`UPDATE yschema_validation_runs SET created_at = '2026-10-23T00:00:00.123456Z' WHERE project_id = ${projectId}`;
    await setup.sql`UPDATE pull_requests SET updated_at = '2026-10-23T00:00:00.123456Z' WHERE project_id = ${projectId}`;
  });
  afterAll(async () => {
    await cleanup();
  });

  it('paginates tied timestamps across record types without losing or duplicating records', async () => {
    const ids: string[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 4; page++) {
      const res = await app.request(
        `/v1/projects/${projectId}/checks?limit=1${cursor ? `&cursor=${cursor}` : ''}`
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as ListResponse;
      ids.push(...body.data.records.map((r) => r.id));
      cursor = body.data.next_cursor;
      if (!cursor) break;
    }
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
    expect(ids).toContain(`validation:${runId}`);
    expect(cursor).toBeNull();
  });
  it('filters workspace and PR scopes and keeps their record identities distinct', async () => {
    const workspace = (await (
      await app.request(`/v1/projects/${projectId}/checks?workspace=ws%3Amain`)
    ).json()) as ListResponse;
    expect(workspace.data.records.map((r) => r.id)).toEqual([`validation:${runId}`]);
    const pr = (await (
      await app.request(`/v1/projects/${projectId}/checks?pr=1`)
    ).json()) as ListResponse;
    expect(pr.data.records.map((r) => r.id)).toEqual([`pull-request:${prId}`]);
  });
  it('leaves out one record type on request', async () => {
    const { data } = (await (
      await app.request(`/v1/projects/${projectId}/checks?exclude=pull-request`)
    ).json()) as ListResponse;
    expect(data.records.map((record) => record.kind).sort()).toEqual(['schema', 'validation']);
  });

  it('keeps every run of a pull request with the versions it compared', async () => {
    const read = async () =>
      (
        (await (await app.request(`/v1/projects/${projectId}/checks/pr-1`)).json()) as {
          data: RecordData & { payload: { runs: Record<string, unknown>[] } };
        }
      ).data.payload.runs;
    expect(await read()).toEqual([]);
    const pullRequest = {
      pullRequestId: prId,
      sourceCommitHash: 'source',
      targetBaseCommitHash: 'target',
      updatedAt: new Date('2026-10-23T00:00:00Z'),
    };
    for (const [sourceCommitHash, status] of [
      ['source', 'blocked'],
      ['later', 'passed'],
    ] as const) {
      const checks = await replacePullRequestChecks(db, prId, [
        { kind: 'review_requirement', status, title: 'Merged content against merged Schema' },
      ]);
      await recordPullRequestCheckRun(db, { ...pullRequest, sourceCommitHash }, 'user:kim', checks);
    }
    expect(await read()).toMatchObject([
      { number: 2, source_commit_hash: 'later', checks: [{ status: 'passed' }] },
      {
        number: 1,
        source_commit_hash: 'source',
        target_commit_hash: 'target',
        actor_id: 'user:kim',
        checks: [{ status: 'blocked' }],
        created_at: '2026-10-23T00:00:00.000Z',
      },
    ]);
  });

  it('pages reviews within the owning project', async () => {
    const pullRequest = {
      projectId: otherProjectId,
      targetBranch: 'main',
      sourceCommitHash: 'source',
      targetBaseCommitHash: 'target',
      authorId: 'user:kim',
    };
    const older = await createPullRequest(db, {
      ...pullRequest,
      title: 'First',
      sourceBranch: 'a',
    });
    await createPullRequest(db, { ...pullRequest, title: 'Second', sourceBranch: 'b' });
    const read = async (query: string) =>
      (await app.request(`/v1/projects/${otherProjectId}/reviews?${query}`)).json() as Promise<{
        data: {
          reviews: { id: string; title: string }[];
          counts: { open: number; done: number };
          next_cursor: string | null;
        };
      }>;
    const first = await read('limit=1');
    expect(first.data).toMatchObject({
      reviews: [{ title: 'Second' }],
      counts: { open: 2, done: 0 },
    });
    const next = await read(`limit=1&cursor=${first.data.next_cursor}`);
    expect(next.data.reviews.map((item) => item.id)).toEqual([
      `pull-request:${older.pullRequestId}`,
    ]);
    expect(next.data.next_cursor).toBeNull();
    const found = await read('kind=pull-request&q=first');
    expect(found.data).toMatchObject({
      reviews: [{ title: 'First' }],
      counts: { open: 1, done: 0 },
    });
    expect((await read('kind=draft')).data.reviews).toEqual([]);
    const invalid = await app.request(`/v1/projects/${otherProjectId}/reviews?cursor=nope`);
    expect(invalid.status).toBe(400);
    expect((await app.request('/v1/projects/missing/reviews')).status).toBe(404);
  });

  it('lists only headings and status when the Run history requests summaries', async () => {
    const response = await app.request(`/v1/projects/${projectId}/checks?view=summary`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as ListResponse;
    expect(
      body.data.records.find((record) => record.id === `validation:${runId}`)?.payload
    ).toEqual({
      workspace_id: 'ws:main',
      workflow_name: 'config',
      status: 'failed',
      gate_status: 'blocked',
    });
    expect(
      body.data.records.find((record) => record.id === `pull-request:${prId}`)?.payload
    ).toEqual({
      number: 1,
      title: 'Device update',
      status: expect.any(String),
      source_branch: 'feature',
      target_branch: 'main',
      readiness_current: expect.any(Boolean),
      checks: expect.any(Array),
    });
  });

  it('returns stored steps and findings only within the owning project', async () => {
    const res = await app.request(`/v1/projects/${projectId}/checks/validation%3A${runId}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: RecordData };
    expect(body.data).toMatchObject({ address: 'validation-1' });
    expect(body.data.payload.details).toMatchObject({
      steps: [{ log_excerpt: 'bad field', log_truncated: true }],
      findings: [{ code: 'BAD_FIELD', state_path: 'device/name' }],
    });
    expect(
      (await app.request(`/v1/projects/${otherProjectId}/checks/validation%3A${runId}`)).status
    ).toBe(404);
    const addressed = await app.request(`/v1/projects/${projectId}/checks/validation-1`);
    expect((await addressed.json()).data).toEqual(body.data);
    const foreignNumber = await app.request(`/v1/projects/${otherProjectId}/checks/validation-1`);
    expect((await foreignNumber.json()).data.id).not.toBe(body.data.id);
  });

  it('resolves PR aliases and returns 404 for malformed or out-of-range record addresses', async () => {
    const path = `/v1/projects/${projectId}/checks`;
    const explicit = await app.request(`${path}/pull-request%3A${prId}`);
    const alias = await app.request(`${path}/pr-1`);
    expect(alias.status).toBe(200);
    expect(await alias.json()).toEqual(await explicit.json());
    for (const address of ['pr-01', 'pr-2147483648', 'validation-9223372036854775808']) {
      expect((await app.request(`${path}/${address}`)).status).toBe(404);
    }
  });
  it('searches record identifiers and names without treating wildcard characters as match-all', async () => {
    const matched = (await (
      await app.request(`/v1/projects/${projectId}/checks?q=Device%20update`)
    ).json()) as ListResponse;
    expect(matched.data.records.map((r) => r.id)).toEqual([`pull-request:${prId}`]);
    const addressed = await app.request(
      `/v1/projects/${projectId}/checks?kind=validation&view=summary&q=validation-1`
    );
    expect(addressed.status).toBe(200);
    expect(((await addressed.json()) as ListResponse).data.records).toMatchObject([
      { id: `validation:${runId}`, address: 'validation-1', payload: { workflow_name: 'config' } },
    ]);
    const unmatched = (await (
      await app.request(`/v1/projects/${projectId}/checks?q=%25`)
    ).json()) as ListResponse;
    expect(unmatched.data.records).toEqual([]);
  });
  it('filters private validation evidence before paging and redacts ownership metadata', async () => {
    const owner = { kind: 'human', id: 'checks-owner' } as const;
    const privateRun = await createValidationRun(db, {
      project_id: otherProjectId,
      workspace_id: 'ws:private',
      workspace_owner: owner,
      subject_hash: 'subject',
      workflow_name: 'private-check',
      workflow_hash: 'workflow',
      input_hash: 'input',
      validator_hash: 'validator',
      provider: 'local',
      status: 'passed',
      gate_status: 'ready',
      result_json: {
        evidence: 'example',
        draft_revision: { workspace_revision: 30, composition_revision: 12, internal: 'private' },
      },
    });
    const query = { projectId: otherProjectId, q: 'private-check', limit: 1 };
    expect(await listProjectCheckRecords(db, query)).toEqual([]);
    expect(await listProjectCheckRecords(db, { ...query, summary: true })).toEqual([]);
    const [summary] = await listProjectCheckRecords(db, {
      ...query,
      validationOwner: owner,
      summary: true,
    });
    expect(summary.payload).toEqual({
      workspace_id: 'ws:private',
      workflow_name: 'private-check',
      status: 'passed',
      gate_status: 'ready',
      draft_revision: { workspace_revision: 30, composition_revision: 12 },
    });
    expect(await listProjectCheckRecords(db, { ...query, validationOwner: owner })).toMatchObject([
      { id: `validation:${privateRun.id}`, payload: { result_json: { evidence: 'example' } } },
    ]);
    const [detail] = await listProjectCheckRecords(db, {
      projectId: otherProjectId,
      id: `validation:${privateRun.id}`,
      validationOwner: owner,
      limit: 1,
    });
    expect(detail?.payload.result_json).toEqual({
      evidence: 'example',
      draft_revision: { workspace_revision: 30, composition_revision: 12, internal: 'private' },
    });
  });
  it('rejects malformed cursors and denies unauthenticated project reads', async () => {
    expect((await app.request(`/v1/projects/${projectId}/checks?cursor=bad`)).status).toBe(400);
    const previous = process.env.AUTH_DISABLED;
    process.env.AUTH_DISABLED = 'false';
    try {
      expect((await app.request(`/v1/projects/${projectId}/checks`)).status).toBe(403);
      expect((await app.request(`/v1/projects/${projectId}/checks/validation-1`)).status).toBe(403);
    } finally {
      process.env.AUTH_DISABLED = previous;
    }
  });
});
