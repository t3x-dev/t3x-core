/** biome-ignore-all lint/suspicious/noExplicitAny: compact API contract assertions */

import { type ApiKey, createYOpsState, prepareMerge, yvalueToTrees } from '@t3x-dev/core';
import type { AnyDB } from '@t3x-dev/storage';
import {
  bindTransitionPolicy,
  createMaterial,
  createMergeDraft,
  createProjectIssue,
  createPullRequest,
  findBranchByName,
  findProjectIssue,
  getMergeDraft,
  getVerifiedTransitionCommitGraph,
  insertBranch,
  insertProject,
  listCommitHistory,
  listProjectIssueEvents,
  listPullRequestCheckRuns,
  replacePullRequestChecks,
  updateMergeDraft,
  updatePullRequest,
  upsertWorkspaceDraft,
} from '@t3x-dev/storage';
import { t3xPrdP0Fixtures } from '@t3x-dev/yschema';
import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { grantTestScopedCredentialProjectAccess, setupTestDB, testData } from './setup';
import { commitSemanticFixture } from './transition-fixture';

type ApiResponse = any;

let mockDB: AnyDB;
let mockSql: Awaited<ReturnType<typeof setupTestDB>>['sql'];

vi.mock('../lib/db', () => ({
  getDB: vi.fn(() => Promise.resolve(mockDB)),
  closeDB: vi.fn(() => Promise.resolve()),
}));

import {
  commitRepositoryYOpsMerge,
  commitRepositoryYOpsState,
  getRepositorySemanticCommit,
} from '../lib/repository-state-transition';
import { inspectTransition } from '../lib/transition-control-plane';
import {
  INDEPENDENT_REVIEW_REF_POLICY,
  PULL_REQUEST_REF_POLICY,
} from '../lib/transition-control-plane/applicable-policy';
import { blockFromResult } from '../lib/workspace-assistant/presentation';
import { createPullRequestTools } from '../lib/workspace-assistant/pull-request-tools';
import { createRepositoryTools } from '../lib/workspace-assistant/repository-tools';
import {
  decideWorkspaceTransition,
  reviewWorkspaceTransition,
  WorkspaceTransitionReviewStaleError,
} from '../lib/workspace-transition';
import { pullRequestRoutes } from '../routes/pull-requests.openapi';
import { readingRoutes } from '../routes/reading.openapi';

describe('Pull request routes', () => {
  let requestApiKey: ApiKey | undefined;
  const app = new Hono();
  app.use('*', async (context, next) => {
    if (requestApiKey !== undefined) {
      await grantTestScopedCredentialProjectAccess(mockDB, requestApiKey);
      context.set('apiKey', requestApiKey);
      if (requestApiKey.user_id !== null) context.set('userId', requestApiKey.user_id);
    }
    await next();
  });
  app.route('/', pullRequestRoutes);
  app.route('/', readingRoutes);
  let cleanup: () => Promise<void>;

  beforeAll(async () => {
    const setup = await setupTestDB();
    mockDB = setup.db;
    mockSql = setup.sql;
    cleanup = setup.cleanup;
  });

  afterAll(async () => {
    await cleanup();
  });

  beforeEach(() => {
    requestApiKey = undefined;
  });

  function machineKey(projectId: string, scopes: ApiKey['transition_scopes'] = []): ApiKey {
    return {
      id: 'ak_pr_machine',
      key_prefix: 't3xk_prm',
      key_hash: 'pr-machine-hash',
      name: 'Pull request machine',
      project_id: projectId,
      user_id: null,
      principal_kind: 'agent',
      transition_scopes: scopes,
      created_at: '2026-08-29T00:00:00.000Z',
      last_used_at: null,
      revoked_at: null,
    };
  }

  function humanKey(projectId: string, userId: 'test-a' | 'test-b'): ApiKey {
    return {
      id: `ak_pr_${userId}`,
      key_prefix: `t3xk_${userId}`,
      key_hash: `pr-${userId}-hash`,
      name: `Pull request ${userId}`,
      project_id: projectId,
      user_id: userId,
      principal_kind: 'human',
      transition_scopes: [],
      created_at: '2026-10-30T00:00:00.000Z',
      last_used_at: null,
      revoked_at: null,
    };
  }

  async function createRepositoryCommit(input: {
    projectId: string;
    branch: string;
    content: Parameters<typeof commitSemanticFixture>[1]['content'];
    message: string;
  }) {
    const committed = await commitSemanticFixture(mockDB, {
      projectId: input.projectId,
      refName: input.branch,
      content: input.content,
      intent: input.message,
    });
    return {
      hash: committed.commitDigest,
      content: input.content,
      branch: input.branch,
    };
  }

  async function createWorkspaceCommit(input: {
    projectId: string;
    branch: string;
    workspaceId: string;
    candidate: typeof t3xPrdP0Fixtures.validCandidateTree;
  }) {
    const material = await createMaterial(mockDB, {
      project_id: input.projectId,
      source_type: 'document',
      title: `Source ${input.workspaceId}`,
      content_text: `Source evidence for ${input.workspaceId}`,
      content_hash: `sha256:${input.workspaceId}`,
    });
    const draft = await upsertWorkspaceDraft(mockDB, {
      project_id: input.projectId,
      workspace_id: input.workspaceId,
      title: `Workspace ${input.workspaceId}`,
      target_branch: input.branch,
      workspace_state: {
        id: input.workspaceId,
        projectId: input.projectId,
        title: `Workspace ${input.workspaceId}`,
        targetBranch: input.branch,
        schemaBindings: [
          {
            canonicalName: 't3x/prd',
            version: t3xPrdP0Fixtures.normalizedYSchema.version,
            mode: 'pinned',
          },
        ],
        sourceBundle: [
          {
            id: `material:${material.id}`,
            type: 'document',
            materialId: material.id,
            contentHash: material.content_hash,
          },
        ],
      },
    });
    const content = {
      trees: yvalueToTrees({ prd: structuredClone(input.candidate) }),
      relations: [],
    };
    const actor = { kind: 'human' as const, id: 'human:workspace-pr-test' };
    const reviewed = await reviewWorkspaceTransition(mockDB, {
      projectId: input.projectId,
      workspaceId: input.workspaceId,
      content,
      why: `Commit ${input.workspaceId}`,
      expectedRevision: draft.revision,
      actor,
    });
    const durable = await inspectTransition({
      db: mockDB,
      projectId: input.projectId,
      transitionId: reviewed.transitionId,
      actor,
    });
    expect(durable.transitionId).toBe(reviewed.transitionId);
    expect(durable.precondition.effectDigest).toBe(reviewed.precondition.effectDigest);
    expect(durable.precondition.statementDigests).toEqual(reviewed.precondition.statementDigests);
    await expect(
      decideWorkspaceTransition(mockDB, {
        projectId: input.projectId,
        workspaceId: input.workspaceId,
        transitionId: `trn_${'0'.repeat(32)}`,
        content,
        why: `Commit ${input.workspaceId}`,
        outcome: 'accepted',
        precondition: reviewed.precondition,
        actor,
      })
    ).rejects.toBeInstanceOf(WorkspaceTransitionReviewStaleError);
    const decisionInput = {
      projectId: input.projectId,
      workspaceId: input.workspaceId,
      transitionId: reviewed.transitionId,
      content,
      why: `Commit ${input.workspaceId}`,
      outcome: 'accepted',
      precondition: reviewed.precondition,
      actor,
    } as const;
    const decided = await decideWorkspaceTransition(mockDB, decisionInput);
    if (!decided.commit) throw new Error('Workspace fixture did not create a CommitV2');
    const retried = await decideWorkspaceTransition(mockDB, decisionInput);
    expect(retried.commit).toEqual(decided.commit);
    expect(retried.decisionDigest).toBe(decided.decisionDigest);
    expect(retried.workspace).toEqual(decided.workspace);
    return decided;
  }

  async function mergeRepositoryBranches(input: {
    projectId: string;
    sourceHash: string;
    targetHash: string;
    branch?: string;
  }) {
    return commitRepositoryYOpsMerge({
      db: mockDB,
      projectId: input.projectId,
      refName: input.branch ?? 'main',
      sourceDigest: input.sourceHash,
      targetDigest: input.targetHash,
      decisions: {
        conflictResolutions: {},
        keepFromSource: [],
        keepFromTarget: [],
        keepRelationsFromSource: true,
        keepRelationsFromTarget: true,
      },
      actor: { kind: 'human', id: 'human:test' },
      message: 'test merge',
    });
  }

  async function createBranchFixture(options: { conflict?: boolean } = {}) {
    const project = await insertProject(mockDB, testData.project());
    await insertBranch(mockDB, { projectId: project.projectId, name: 'main' });
    const target = await createRepositoryCommit({
      projectId: project.projectId,
      branch: 'main',
      content: {
        trees: [{ key: 'product', slots: { version: 1 }, children: [] }],
        relations: [],
      },
      message: 'main baseline',
    });

    await insertBranch(mockDB, {
      projectId: project.projectId,
      name: 'feature/pr-flow',
      parentBranch: 'main',
      description: 'Feature PR flow',
    });
    const source = await createRepositoryCommit({
      projectId: project.projectId,
      branch: 'feature/pr-flow',
      content: {
        trees: [
          {
            key: 'product',
            slots: { version: options.conflict ? 2 : 1 },
            children: [],
          },
          { key: 'release', slots: { ready: true }, children: [] },
        ],
        relations: [],
      },
      message: 'feature update',
    });
    const targetHead = options.conflict
      ? await createRepositoryCommit({
          projectId: project.projectId,
          branch: 'main',
          content: {
            trees: [{ key: 'product', slots: { version: 3 }, children: [] }],
            relations: [],
          },
          message: 'conflicting main update',
        })
      : target;
    return { projectId: project.projectId, source, target: targetHead };
  }

  async function openPullRequest(
    projectId: string,
    expected?: { source: string; target: string },
    description = 'Review the feature branch'
  ) {
    const [sourceBranch, targetBranch] = await Promise.all([
      findBranchByName(mockDB, projectId, 'feature/pr-flow'),
      findBranchByName(mockDB, projectId, 'main'),
    ]);
    if (!sourceBranch?.headCommitHash || !targetBranch?.headCommitHash) {
      throw new Error('Pull request fixture branches must have heads');
    }
    const response = await app.request(`/v1/projects/${projectId}/pull-requests`, {
      body: JSON.stringify({
        description,
        expected_source_commit_id: expected?.source ?? sourceBranch.headCommitHash,
        expected_target_commit_id: expected?.target ?? targetBranch.headCommitHash,
        source_branch: 'feature/pr-flow',
        target_branch: 'main',
        title: 'Feature PR flow',
      }),
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
    });
    return { response, data: (await response.json()) as ApiResponse };
  }

  it('lets the Workspace assistant read what commits, branches and a pull request change', async () => {
    const { projectId } = await createBranchFixture({ conflict: true });
    await openPullRequest(projectId);
    const context = {
      capability: (name: string, description: string, schema: any, execute: any) => ({
        definition: { name, description, input_schema: {} },
        execute: (input: unknown, id: string) => execute(schema.parse(input), id),
      }),
      prepared: { input: { projectId, richMessages: true }, basis: { refName: 'feature/pr-flow' } },
      version: {},
    } as any;
    const tools = {
      ...createRepositoryTools(mockDB, { kind: 'human', id: 'human:test' }, context),
      ...createPullRequestTools(mockDB, context),
    };
    const run = (name: string, input = {}): Promise<any> => tools[name]!.execute(input, 'op');

    const main = await run('readCommits', { branch: 'main' });
    expect(main.otherBranches).toEqual(['feature/pr-flow']);
    expect(main.commits.map(({ message }: any) => message)).toEqual([
      'conflicting main update',
      'main baseline',
    ]);
    const [latest, first] = main.commits;
    expect(latest.commit).toMatch(/^\d+$/);
    const version = 'content/trees/[key=product]/slots/version';
    const change = await run('readCommits', { commit: latest.commit });
    expect(change).toMatchObject({ message: 'conflicting main update', total: 1 });
    expect(change.changes[0]).toMatchObject({ before: 1, after: 3 });
    const at = change.changes[0].path;
    expect(version).toContain(at.replace(/^content\//, ''));
    expect(await run('readCommits', { commit: first.commit, path: at })).toMatchObject({
      value: 1,
    });

    // Counted from the common commit: the newer change on main is not part of it.
    const branch = await run('compareVersions');
    expect(branch).toMatchObject({ newCommits: 1, behind: 1, total: 2 });
    expect(branch.changes).toContainEqual({ path: at, before: 1, after: 2 });
    expect(await run('compareVersions', { from: first.commit, to: latest.commit })).toMatchObject({
      total: 1,
    });
    expect((await run('readPullRequests', { number: 1 })).changes).toMatchObject({ total: 2 });
    expect((await run('readCommits', { commit: '999' })).error).toContain('999');
    expect((await run('compareVersions', { to: 'nowhere' })).error).toContain('nowhere');
  });

  it('lets a connected app read the same small parts as the Workspace assistant', async () => {
    const { projectId } = await createBranchFixture({ conflict: true });
    const read = async (view: string, query = {}): Promise<any> => {
      const response = await app.request(
        `/v1/projects/${projectId}/reading/${view}?${new URLSearchParams(query)}`
      );
      const body = (await response.json()) as ApiResponse;
      return { status: response.status, ...body.data, error: body.error };
    };

    const { commits } = await read('commits');
    expect(commits.map(({ message }: any) => message)).toEqual([
      'conflicting main update',
      'main baseline',
    ]);
    const change = await read('commit', { at: commits[0].commit });
    expect(change).toMatchObject({ total: 1, changes: [{ before: 1, after: 3 }] });
    const { path } = change.changes[0];
    expect(await read('content', { path })).toMatchObject({ value: 3 });
    expect(await read('content', { path, at: 'feature/pr-flow' })).toMatchObject({ value: 2 });
    expect(await read('content', { path, at: commits[1].commit })).toMatchObject({ value: 1 });
    expect(await read('compare', { to: 'feature/pr-flow' })).toMatchObject({
      newCommits: 1,
      behind: 1,
      total: 2,
    });
    expect(await read('schema')).toMatchObject({ status: 200, schema: null });
    expect((await read('schema', { at: 'nowhere' })).status).toBe(404);
    expect(await read('files', { query: 'refund' })).toMatchObject({ status: 200, total: 0 });

    expect((await read('content', { at: 'nowhere' })).status).toBe(404);
    expect((await read('search')).status).toBe(400);
    expect((await read('compare')).status).toBe(400);
    // An app that was connected to another project reads nothing here.
    requestApiKey = machineKey((await createBranchFixture()).projectId);
    expect([403, 404]).toContain((await read('content')).status);
  });

  it('lets the Workspace assistant read and prepare a pull request without creating one', async () => {
    const fixture = await createBranchFixture();
    const tools = (refName: string) =>
      createPullRequestTools(mockDB, {
        capability: (name: string, description: string, schema: any, execute: any) => ({
          definition: { name, description, input_schema: {} },
          execute: (input: unknown, id: string) => execute(schema.parse(input), id),
        }),
        prepared: {
          input: { projectId: fixture.projectId, richMessages: true },
          basis: { refName },
        },
        version: {},
      } as any);
    const prepare = (refName: string, input = {}) =>
      tools(refName).preparePullRequest!.execute(
        { message: 'Ready.', title: 'Update the product', ...input },
        'op'
      );

    const listed: any = await tools('main').readPullRequests!.execute({}, 'op');
    const source = listed.branches[0].name;
    expect(listed).toMatchObject({ pullRequests: [], branches: [{ state: 'Available' }] });

    const ready: any = await prepare(source);
    const [sourceBranch, targetBranch] = await Promise.all([
      findBranchByName(mockDB, fixture.projectId, source),
      findBranchByName(mockDB, fixture.projectId, 'main'),
    ]);
    expect(ready).toMatchObject({
      status: 'available',
      pullRequest: {
        title: 'Update the product',
        sourceBranch: source,
        targetBranch: 'main',
        sourceCommitId: sourceBranch?.headCommitHash,
        targetCommitId: targetBranch?.headCommitHash,
      },
    });
    expect(blockFromResult('preparePullRequest', 'op', ready)).toMatchObject({
      kind: 'pull_request',
    });
    // Preparing is a read. Nothing exists until the person asks for it.
    expect(await tools('main').readPullRequests!.execute({}, 'op')).toMatchObject({
      pullRequests: [],
    });

    const blocked: any = await prepare('main');
    expect(blocked).toMatchObject({ status: 'unavailable' });
    expect(blocked.message).toContain('two different branches');
    expect(blockFromResult('preparePullRequest', 'op', blocked)).toBeUndefined();
    expect(await prepare('missing')).toMatchObject({ status: 'unavailable' });

    const response = await app.request(`/v1/projects/${fixture.projectId}/pull-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: ready.pullRequest.title,
        source_branch: ready.pullRequest.sourceBranch,
        target_branch: ready.pullRequest.targetBranch,
        expected_source_commit_id: ready.pullRequest.sourceCommitId,
        expected_target_commit_id: ready.pullRequest.targetCommitId,
      }),
    });
    expect(response.status).toBe(201);
    const { number } = ((await response.json()) as ApiResponse).data;
    // The same card then offers the merge, under the title that the pull request has.
    expect(await prepare(source, { title: 'Another title' })).toMatchObject({
      status: 'available',
      pullRequest: ready.pullRequest,
    });
    const detail: any = await tools(source).readPullRequests!.execute({ number }, 'op');
    expect(detail.checks.length).toBeGreaterThan(0);
  });

  it('rejects pull request access for a project that does not exist', async () => {
    const response = await app.request('/v1/projects/proj_missing/pull-requests');
    expect(response.status).toBe(404);
    expect(((await response.json()) as ApiResponse).error.code).toBe('NOT_FOUND');
  });

  it('lists real project branches and commit comparisons', async () => {
    const fixture = await createBranchFixture();
    const response = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/compare?base=main`
    );
    expect(response.status).toBe(200);
    const data = (await response.json()) as ApiResponse;
    expect(data.data.base_branches).toEqual(expect.arrayContaining(['main', 'feature/pr-flow']));
    expect(data.data.compare_branches).toEqual([
      expect.objectContaining({
        branch: 'feature/pr-flow',
        base_branch: 'main',
        head_commit_id: fixture.source.hash,
        base_commit_id: fixture.target.hash,
        head_commit_number: expect.stringMatching(/^\d+$/),
        base_commit_number: expect.stringMatching(/^\d+$/),
        merge_base_commit_number: expect.stringMatching(/^\d+$/),
        ahead_by: 1,
        behind_by: 0,
        changed_nodes: 1,
        status: 'ready',
      }),
    ]);
  });

  it('measures a diverged branch from the merge base so target-only work is not removed', async () => {
    const fixture = await createBranchFixture();
    const movedTarget = await createRepositoryCommit({
      projectId: fixture.projectId,
      branch: 'main',
      content: {
        trees: [
          { key: 'product', slots: { version: 1 }, children: [] },
          { key: 'pricing', slots: { tier: 'pro' }, children: [] },
        ],
        relations: [],
      },
      message: 'main-only update',
    });
    const response = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/compare?base=main`
    );
    const data = (await response.json()) as ApiResponse;
    expect(data.data.compare_branches).toEqual([
      expect.objectContaining({
        head_commit_id: fixture.source.hash,
        base_commit_id: movedTarget.hash,
        merge_base_commit_id: fixture.target.hash,
        ahead_by: 1,
        behind_by: 1,
        changed_nodes: 1,
        status: 'ready',
      }),
    ]);
  });

  it('keeps the main branch head before listing pull request comparisons', async () => {
    const project = await insertProject(mockDB, testData.project({ name: 'Main PR project' }));
    await insertBranch(mockDB, { projectId: project.projectId, name: 'main' });
    const target = await createRepositoryCommit({
      projectId: project.projectId,
      branch: 'main',
      content: {
        trees: [{ key: 'product', slots: { version: 1 }, children: [] }],
        relations: [],
      },
      message: 'main baseline',
    });
    await insertBranch(mockDB, {
      projectId: project.projectId,
      name: 'feature/pr-flow',
      parentBranch: 'main',
    });
    await createRepositoryCommit({
      projectId: project.projectId,
      branch: 'feature/pr-flow',
      content: {
        trees: [
          { key: 'product', slots: { version: 1 }, children: [] },
          { key: 'release', slots: { ready: true }, children: [] },
        ],
        relations: [],
      },
      message: 'feature update',
    });

    const response = await app.request(
      `/v1/projects/${project.projectId}/pull-requests/compare?base=main`
    );

    expect(response.status).toBe(200);
    expect((await findBranchByName(mockDB, project.projectId, 'main'))?.headCommitHash).toBe(
      target.hash
    );
    expect(((await response.json()) as ApiResponse).data.base_branches).toContain('main');
  });

  it('does not offer or create a pull request when the source is only behind the target', async () => {
    const fixture = await createBranchFixture();
    await mergeRepositoryBranches({
      projectId: fixture.projectId,
      sourceHash: fixture.source.hash,
      targetHash: fixture.target.hash,
    });

    const comparison = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/compare?base=main`
    );
    const comparisonData = (await comparison.json()) as ApiResponse;
    expect(comparisonData.data.compare_branches).toEqual([
      expect.objectContaining({
        branch: 'feature/pr-flow',
        ahead_by: 0,
        behind_by: 1,
        status: 'no_changes',
        status_label: 'Behind base',
      }),
    ]);

    const opened = await openPullRequest(fixture.projectId);
    expect(opened.response.status).toBe(400);
    expect(opened.data.error.code).toBe('PULL_REQUEST_NO_CHANGES');
  });

  it('recognizes relation-only semantic changes as a valid comparison', async () => {
    const project = await insertProject(mockDB, testData.project({ name: 'Relation PR project' }));
    await insertBranch(mockDB, { projectId: project.projectId, name: 'main' });
    const trees = [
      { key: 'product', slots: { version: 1 }, children: [] },
      { key: 'release', slots: { ready: true }, children: [] },
    ];
    const target = await createRepositoryCommit({
      projectId: project.projectId,
      branch: 'main',
      content: { trees, relations: [] },
      message: 'relation baseline',
    });
    await insertBranch(mockDB, {
      projectId: project.projectId,
      name: 'feature/pr-flow',
      parentBranch: 'main',
    });
    const source = await createRepositoryCommit({
      projectId: project.projectId,
      branch: 'feature/pr-flow',
      content: {
        trees,
        relations: [{ from: 'release', to: 'product', type: 'depends' }],
      },
      message: 'add relation',
    });

    const comparison = await app.request(
      `/v1/projects/${project.projectId}/pull-requests/compare?base=main`
    );
    const comparisonData = (await comparison.json()) as ApiResponse;
    expect(comparisonData.data.compare_branches).toEqual([
      expect.objectContaining({ status: 'ready', changed_nodes: 0 }),
    ]);

    const opened = await openPullRequest(project.projectId, {
      source: source.hash,
      target: target.hash,
    });
    expect(opened.response.status).toBe(201);
  });

  it('returns an empty comparison set when the base branch has no commits yet', async () => {
    const project = await insertProject(mockDB, testData.project({ name: 'Empty PR project' }));
    await insertBranch(mockDB, { projectId: project.projectId, name: 'main' });

    const response = await app.request(
      `/v1/projects/${project.projectId}/pull-requests/compare?base=main`
    );
    expect(response.status).toBe(200);
    expect(((await response.json()) as ApiResponse).data).toEqual({
      base_branches: ['main'],
      compare_branches: [],
    });
  });

  it('lists a lone base branch without decoding an older non-semantic head', async () => {
    const project = await insertProject(
      mockDB,
      testData.project({ name: 'Legacy lone base PR project' })
    );
    await insertBranch(mockDB, { projectId: project.projectId, name: 'main' });
    await commitRepositoryYOpsState({
      db: mockDB,
      projectId: project.projectId,
      refName: 'main',
      expectedHead: null,
      target: createYOpsState({ prd: { summary: { problem: 'Older Workspace State' } } }),
      actor: { kind: 'human', id: 'human:legacy-workspace-fixture' },
      intent: 'Preserve a pre-fix Workspace State fixture',
    });

    const response = await app.request(
      `/v1/projects/${project.projectId}/pull-requests/compare?base=main`
    );

    expect(response.status).toBe(200);
    expect(((await response.json()) as ApiResponse).data).toEqual({
      base_branches: ['main'],
      compare_branches: [],
    });
  });

  it('compares, reviews and merges ordinary Workspace documents without changing their format', async () => {
    const { projectId } = await insertProject(mockDB, testData.project());
    await insertBranch(mockDB, { projectId, name: 'main' });
    const commit = (refName: string, expectedHead: string | null, title: string) =>
      commitRepositoryYOpsState({
        db: mockDB,
        projectId,
        refName,
        expectedHead,
        target: createYOpsState({
          candidate: { task: { title } },
          label: '周会计划',
          archived: false,
          note: null,
        }),
        actor: { kind: 'human', id: 'human:manual-draft' },
        intent: title,
      });
    const base = await commit('main', null, '发送周会讲稿');
    await insertBranch(mockDB, { projectId, name: 'feature/pr-flow', parentBranch: 'main' });
    const source = await commit('feature/pr-flow', base.commitDigest, '归档周会讲稿');
    const url = `/v1/projects/${projectId}/pull-requests`;
    const compare = await app.request(url + '/compare?base=main');
    expect(compare.status).toBe(200);
    expect(((await compare.json()) as ApiResponse).data.compare_branches[0]).toMatchObject({
      status: 'ready',
      changed_nodes: 1,
      ahead_by: 1,
      merge_base_commit_id: base.commitDigest,
    });
    const opened = await openPullRequest(projectId);
    expect(opened.response.status).toBe(201);
    const pr = url + '/' + opened.data.data.number;
    const ready = await app.request(pr + '/checks/rerun', { method: 'POST' });
    expect(((await ready.json()) as ApiResponse).data.status).toBe('ready');
    const review = await app.request(pr + '/merge-review');
    expect(review.status).toBe(200);
    expect(JSON.stringify(await review.json())).toContain('归档周会讲稿');
    const result = await app.request(pr + '/merge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expected_source_commit_id: source.commitDigest,
        expected_target_commit_id: base.commitDigest,
        strategy: 'deterministic_merge',
      }),
    });
    expect(result.status).toBe(200);
    const merged = ((await result.json()) as ApiResponse).data;
    expect(merged.status).toBe('merged');
    const graph = (await getVerifiedTransitionCommitGraph(
      mockDB,
      projectId,
      merged.merge_commit_id
    ))!;
    expect(graph.commit.parents.map((p) => p.digest)).toEqual([
      base.commitDigest,
      source.commitDigest,
    ]);
    expect(graph.state.value).toEqual({
      candidate: { task: { title: '归档周会讲稿' } },
      label: '周会计划',
      archived: false,
      note: null,
    });
    expect((await findBranchByName(mockDB, projectId, 'main'))?.headCommitHash).toBe(
      merged.merge_commit_id
    );
    expect((await findBranchByName(mockDB, projectId, 'feature/pr-flow'))?.headCommitHash).toBe(
      source.commitDigest
    );
    await expect(
      getRepositorySemanticCommit(mockDB, merged.merge_commit_id, projectId)
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_DOMAIN' });
  });

  it('isolates an unsupported State without hiding other comparisons or inventing zero changes', async () => {
    const { projectId, target } = await createBranchFixture();
    await insertBranch(mockDB, { projectId, name: 'older' });
    const older = await commitRepositoryYOpsState({
      db: mockDB,
      projectId,
      refName: 'older',
      expectedHead: null,
      target: createYOpsState({ prd: { summary: { problem: 'Earlier State' } } }),
      actor: { kind: 'human', id: 'human:legacy-workspace-fixture' },
      intent: 'Unrelated non-semantic content',
    });
    const compare = async (base: string) => {
      const response = await app.request(
        `/v1/projects/${projectId}/pull-requests/compare?base=${base}`
      );
      expect(response.status).toBe(200);
      return ((await response.json()) as ApiResponse).data.compare_branches;
    };
    const invalid = await app.request(`/v1/projects/${projectId}/pull-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Unsupported pair',
        source_branch: 'older',
        target_branch: 'main',
        expected_source_commit_id: older.commitDigest,
        expected_target_commit_id: target.hash,
      }),
    });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ error: { code: 'UNSUPPORTED_DOMAIN' } });
    expect((await findBranchByName(mockDB, projectId, 'main'))?.headCommitHash).toBe(target.hash);
    expect(await compare('main')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ branch: 'feature/pr-flow', status: 'ready' }),
        expect.objectContaining({
          branch: 'older',
          status: 'unavailable',
          changed_nodes: null,
          ahead_by: null,
          head_commit_id: older.commitDigest,
          base_commit_id: target.hash,
        }),
      ])
    );
    expect(await compare('older')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          branch: 'main',
          status: 'unavailable',
          changed_nodes: null,
          base_commit_id: older.commitDigest,
        }),
      ])
    );
  });

  it('lists an inherited branch with the same older non-semantic head as no changes', async () => {
    const project = await insertProject(
      mockDB,
      testData.project({ name: 'Legacy inherited branch PR project' })
    );
    await insertBranch(mockDB, { projectId: project.projectId, name: 'main' });
    const committed = await commitRepositoryYOpsState({
      db: mockDB,
      projectId: project.projectId,
      refName: 'main',
      expectedHead: null,
      target: createYOpsState({ prd: { summary: { problem: 'Older Workspace State' } } }),
      actor: { kind: 'human', id: 'human:legacy-workspace-fixture' },
      intent: 'Preserve a pre-fix Workspace State fixture',
    });
    await insertBranch(mockDB, {
      projectId: project.projectId,
      name: 'feature/empty',
      parentBranch: 'main',
    });

    const response = await app.request(
      `/v1/projects/${project.projectId}/pull-requests/compare?base=main`
    );

    expect(response.status).toBe(200);
    expect(((await response.json()) as ApiResponse).data).toEqual({
      base_branches: ['main', 'feature/empty'],
      compare_branches: [
        expect.objectContaining({
          branch: 'feature/empty',
          base_branch: 'main',
          head_commit_id: committed.commitDigest,
          base_commit_id: committed.commitDigest,
          ahead_by: 0,
          behind_by: 0,
          changed_nodes: 0,
          status: 'no_changes',
          status_label: 'No semantic changes',
        }),
      ],
    });
  });

  it('compares branches created through the real Workspace CommitV2 flow', async () => {
    const project = await insertProject(
      mockDB,
      testData.project({ name: 'Workspace to PR comparison' })
    );
    await insertBranch(mockDB, { projectId: project.projectId, name: 'main' });
    await createWorkspaceCommit({
      projectId: project.projectId,
      branch: 'main',
      workspaceId: 'workspace-pr-main',
      candidate: t3xPrdP0Fixtures.validCandidateTree,
    });

    const onlyMain = await app.request(
      `/v1/projects/${project.projectId}/pull-requests/compare?base=main`
    );
    expect(onlyMain.status).toBe(200);
    expect(((await onlyMain.json()) as ApiResponse).data).toEqual({
      base_branches: ['main'],
      compare_branches: [],
    });

    await insertBranch(mockDB, {
      projectId: project.projectId,
      name: 'feature/workspace-pr',
      parentBranch: 'main',
    });
    const featureCandidate = structuredClone(t3xPrdP0Fixtures.validCandidateTree);
    featureCandidate.summary.outcome = 'Workspace commits remain comparable by pull requests.';
    await createWorkspaceCommit({
      projectId: project.projectId,
      branch: 'feature/workspace-pr',
      workspaceId: 'workspace-pr-feature',
      candidate: featureCandidate,
    });

    const withFeature = await app.request(
      `/v1/projects/${project.projectId}/pull-requests/compare?base=main`
    );
    expect(withFeature.status).toBe(200);
    const data = (await withFeature.json()) as ApiResponse;
    expect(data.data.base_branches).toEqual(['main', 'feature/workspace-pr']);
    expect(data.data.compare_branches).toEqual([
      expect.objectContaining({
        branch: 'feature/workspace-pr',
        base_branch: 'main',
        ahead_by: 1,
        behind_by: 0,
        status: 'ready',
      }),
    ]);
  });

  it('lists committed source branches when the selected base branch is empty', async () => {
    const project = await insertProject(
      mockDB,
      testData.project({ name: 'Empty main PR project' })
    );
    await insertBranch(mockDB, { projectId: project.projectId, name: 'main' });
    await insertBranch(mockDB, {
      projectId: project.projectId,
      name: 'feature/first-commit',
      parentBranch: 'main',
    });
    const source = await createRepositoryCommit({
      projectId: project.projectId,
      branch: 'feature/first-commit',
      content: {
        trees: [{ key: 'product', slots: { version: 1 }, children: [] }],
        relations: [],
      },
      message: 'first feature commit',
    });

    const response = await app.request(
      `/v1/projects/${project.projectId}/pull-requests/compare?base=main`
    );
    const data = (await response.json()) as ApiResponse;

    expect(response.status).toBe(200);
    expect(data.data.base_branches).toEqual(['main', 'feature/first-commit']);
    expect(data.data.compare_branches).toEqual([
      expect.objectContaining({
        branch: 'feature/first-commit',
        head_commit_id: source.hash,
        base_commit_id: null,
        status: 'base_empty',
        status_label: 'Base has no commit',
      }),
    ]);
  });

  it('creates and reloads a persistent pull request from branch heads', async () => {
    const fixture = await createBranchFixture();
    const { response, data } = await openPullRequest(fixture.projectId);
    expect(response.status).toBe(201);
    expect(data.data).toMatchObject({
      number: 1,
      source_commit_id: fixture.source.hash,
      target_base_commit_id: fixture.target.hash,
      status: 'ready',
    });
    expect(data.data.merge_draft_id).toMatch(/^mdraft_/);
    expect(data.data.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'source_commit', status: 'passed' }),
        expect.objectContaining({ kind: 'merge_simulation', status: 'passed' }),
      ])
    );

    const detail = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/${data.data.number}`
    );
    const detailData = (await detail.json()) as ApiResponse;
    expect(detail.status).toBe(200);
    expect(detailData.data.id).toBe(data.data.id);
    expect(detailData.data.activity).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'created' })])
    );

    const list = await app.request(`/v1/projects/${fixture.projectId}/pull-requests`);
    const listData = (await list.json()) as ApiResponse;
    expect(listData.data.counts).toEqual({ active: 1, merged: 0 });
    expect(listData.data.pull_requests[0].id).toBe(data.data.id);
    expect(listData.data.pull_requests[0]).not.toHaveProperty('check_states');

    const page = await app.request(`/v1/projects/${fixture.projectId}/pull-requests?limit=20`);
    const paged = (await page.json()) as ApiResponse;
    expect(page.status).toBe(200);
    expect(paged.data.pull_requests[0].check_states).toEqual(
      expect.arrayContaining([{ kind: 'merge_simulation', status: 'passed' }])
    );
    expect(paged.data.pull_requests[0].check_states).toHaveLength(data.data.checks.length);
    expect(paged.data.pull_requests[0]).not.toHaveProperty('checks');
  });

  it('rejects creation when a previewed branch head has moved', async () => {
    const fixture = await createBranchFixture();
    await createRepositoryCommit({
      projectId: fixture.projectId,
      branch: 'feature/pr-flow',
      content: {
        trees: [
          { key: 'product', slots: { version: 1 }, children: [] },
          { key: 'release', slots: { ready: true, amended: true }, children: [] },
        ],
        relations: [],
      },
      message: 'source moved after preview',
    });

    const opened = await openPullRequest(fixture.projectId, {
      source: fixture.source.hash,
      target: fixture.target.hash,
    });
    expect(opened.response.status).toBe(409);
    expect(opened.data.error.code).toBe('PULL_REQUEST_BRANCH_HEAD_CHANGED');
  });

  it('rejects duplicate active pull requests for the same branch pair', async () => {
    const fixture = await createBranchFixture();
    expect((await openPullRequest(fixture.projectId)).response.status).toBe(201);
    const duplicate = await openPullRequest(fixture.projectId);
    expect(duplicate.response.status).toBe(409);
    expect(duplicate.data.error.code).toBe('PULL_REQUEST_ALREADY_EXISTS');
  });

  it('persists deterministic readiness, merge draft, and close activity', async () => {
    const fixture = await createBranchFixture();
    const opened = await openPullRequest(fixture.projectId);
    const number = opened.data.data.number;

    const rerun = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/${number}/checks/rerun`,
      { method: 'POST' }
    );
    expect(rerun.status).toBe(200);
    const readiness = (await rerun.json()) as ApiResponse;
    expect(readiness.data.status).toBe('ready');
    expect(readiness.data.merge_draft_id).toMatch(/^mdraft_/);
    expect(readiness.data.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'merge_simulation', status: 'passed' }),
        expect.objectContaining({ kind: 'conflict_resolution', status: 'passed' }),
      ])
    );

    const closed = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/${number}/close`,
      { method: 'POST' }
    );
    expect(closed.status).toBe(200);
    expect(((await closed.json()) as ApiResponse).data.status).toBe('closed');

    const detail = await app.request(`/v1/projects/${fixture.projectId}/pull-requests/${number}`);
    const detailData = (await detail.json()) as ApiResponse;
    expect(detailData.data.activity).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'checks_reran' }),
        expect.objectContaining({ type: 'closed' }),
      ])
    );
  });

  it('serializes readiness and close so a closed PR cannot remain checking', async () => {
    const fixture = await createBranchFixture();
    const opened = await openPullRequest(fixture.projectId);
    const number = opened.data.data.number;

    const [rerun, close] = await Promise.all([
      app.request(`/v1/projects/${fixture.projectId}/pull-requests/${number}/checks/rerun`, {
        method: 'POST',
      }),
      app.request(`/v1/projects/${fixture.projectId}/pull-requests/${number}/close`, {
        method: 'POST',
      }),
    ]);

    expect(close.status).toBe(200);
    expect([200, 409]).toContain(rerun.status);
    const detail = await app.request(`/v1/projects/${fixture.projectId}/pull-requests/${number}`);
    expect(((await detail.json()) as ApiResponse).data.status).toBe('closed');
  });

  it('blocks readiness when deterministic preparation finds unresolved conflicts', async () => {
    const fixture = await createBranchFixture({ conflict: true });
    const opened = await openPullRequest(fixture.projectId);
    const rerun = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/${opened.data.data.number}/checks/rerun`,
      { method: 'POST' }
    );
    expect(rerun.status).toBe(200);
    const readiness = (await rerun.json()) as ApiResponse;
    expect(readiness.data.status).toBe('blocked');
    expect(readiness.data.merge_draft_id).toMatch(/^mdraft_/);
    expect(readiness.data.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'merge_simulation', status: 'passed' }),
        expect.objectContaining({ kind: 'conflict_resolution', status: 'blocked' }),
      ])
    );
  });

  it('keeps both heads and the saved choice when a confirmed review is superseded', async () => {
    const fixture = await createBranchFixture({ conflict: true });
    const opened = await openPullRequest(fixture.projectId);
    const url = `/v1/projects/${fixture.projectId}/pull-requests/${opened.data.data.number}`;
    const ready = (
      (await (await app.request(url + '/checks/rerun', { method: 'POST' })).json()) as ApiResponse
    ).data;
    const read = async () =>
      ((await (await app.request(url + '/merge-review')).json()) as ApiResponse).data;
    const reviewed = await read();
    const pinned = {
      draft_id: reviewed.draft_id,
      decision_revision: reviewed.decision_revision,
      check_ids: ready.checks.map((c: { id: string }) => c.id),
    };
    const headers = { 'Content-Type': 'application/json' };
    const choose = (side: 'source' | 'target') => ({
      conflictResolutions: { product: side },
      keepFromSource: ['release'],
      keepFromTarget: [],
      keepRelationsFromSource: true,
      keepRelationsFromTarget: true,
    });
    const merge = (expected_review: typeof pinned) =>
      app.request(url + '/merge', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          expected_source_commit_id: fixture.source.hash,
          expected_target_commit_id: fixture.target.hash,
          decisions: choose('source'),
          expected_review,
        }),
      });
    const stale = async (snapshot: typeof pinned) => {
      const response = await merge(snapshot);
      expect(response.status).toBe(409);
      expect(((await response.json()) as ApiResponse).error.code).toBe(
        'PULL_REQUEST_EXPECTATION_MISMATCH'
      );
      expect((await findBranchByName(mockDB, fixture.projectId, 'main'))?.headCommitHash).toBe(
        fixture.target.hash
      );
      expect(
        (await findBranchByName(mockDB, fixture.projectId, 'feature/pr-flow'))?.headCommitHash
      ).toBe(fixture.source.hash);
      const current = ((await (await app.request(url)).json()) as ApiResponse).data;
      expect(current.merge_commit_id).toBeNull();
      expect(current.status).toBe('blocked');
      expect(current.activity.some((item: { type: string }) => item.type === 'merged')).toBe(false);
    };
    await stale({ ...pinned, draft_id: 'earlier' });
    await stale({ ...pinned, check_ids: ['old', ...pinned.check_ids.slice(1)] });
    const saved = await app.request(url + '/merge-review', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        draft_id: pinned.draft_id,
        expected_decision_revision: pinned.decision_revision,
        decisions: choose('target'),
      }),
    });
    expect(saved.status).toBe(200);
    await stale(pinned);
    const peer = await read();
    expect(peer.decision_revision).toBe(pinned.decision_revision + 1);
    expect(peer.decisions.conflictResolutions).toEqual({ product: 'target' });
    const recheck = (
      (await (await app.request(url + '/checks/rerun', { method: 'POST' })).json()) as ApiResponse
    ).data;
    const after = await read();
    const outdated = await merge({ ...pinned, decision_revision: peer.decision_revision });
    expect(outdated.status).toBe(409);
    expect((await findBranchByName(mockDB, fixture.projectId, 'main'))?.headCommitHash).toBe(
      fixture.target.hash
    );
    const latest = {
      draft_id: after.draft_id,
      decision_revision: after.decision_revision,
      check_ids: recheck.checks.map((c: { id: string }) => c.id),
    };
    const merged = await merge(latest);
    expect(merged.status).toBe(200);
    expect(((await merged.json()) as ApiResponse).data.status).toBe('merged');
  });

  it('lists the commits that it adds, oldest first, also after the merge', async () => {
    const fixture = await createBranchFixture({ conflict: false });
    const opened = await openPullRequest(fixture.projectId);
    const url = `/v1/projects/${fixture.projectId}/pull-requests/${opened.data.data.number}`;
    const read = async () =>
      ((await (await app.request(url + '/commits')).json()) as ApiResponse).data as {
        total: number;
        commits: Array<{ id: string }>;
      };
    expect((await read()).commits.map(({ id }) => id)).toEqual([fixture.source.hash]);

    const second = await createRepositoryCommit({
      projectId: fixture.projectId,
      branch: opened.data.data.source_branch,
      content: {
        ...fixture.source.content,
        trees: [
          ...fixture.source.content.trees,
          { key: 'later', slots: { added: 'yes' }, children: [] },
        ],
      },
      message: 'A later commit',
    });
    const grown = await read();
    expect(grown.total).toBe(2);
    expect(grown.commits.map(({ id }) => id)).toEqual([fixture.source.hash, second.hash]);

    const checked = (
      (await (await app.request(url + '/checks/rerun', { method: 'POST' })).json()) as ApiResponse
    ).data;
    await app.request(url + '/checks/rerun', { method: 'POST' });
    const runs = await listPullRequestCheckRuns(mockDB, checked.id);
    expect(runs.map(({ number }) => number)).toEqual([3, 2, 1]);
    // Opening the pull request ran them first, before the later commit.
    expect(runs.map(({ sourceCommitHash }) => sourceCommitHash)).toEqual([
      second.hash,
      second.hash,
      fixture.source.hash,
    ]);
    await updatePullRequest(mockDB, checked.id, { status: 'closed', closedAt: new Date() });
    expect((await read()).commits).toHaveLength(2);
    expect((await app.request(url.replace(/\d+$/, '999') + '/commits')).status).toBe(404);
  });

  it('merges a blocked pull request after every structural conflict is resolved', async () => {
    const fixture = await createBranchFixture({ conflict: true });
    const opened = await openPullRequest(fixture.projectId);
    const number = opened.data.data.number;
    const rerun = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/${number}/checks/rerun`,
      { method: 'POST' }
    );
    const readiness = (await rerun.json()) as ApiResponse;
    expect(rerun.status).toBe(200);
    expect(readiness.data.status).toBe('blocked');

    const response = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/${number}/merge`,
      {
        body: JSON.stringify({
          expected_source_commit_id: fixture.source.hash,
          expected_target_commit_id: fixture.target.hash,
          strategy: 'deterministic_merge',
          decisions: {
            conflictResolutions: { product: 'source' },
            keepFromSource: ['release'],
            keepFromTarget: [],
            keepRelationsFromSource: true,
            keepRelationsFromTarget: true,
          },
        }),
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
      }
    );

    expect(response.status).toBe(200);
    const merged = (await response.json()) as ApiResponse;
    expect(merged.data.status).toBe('merged');
    expect(merged.data.merge_commit_id).toMatch(/^sha256:/);
    expect(
      (await app.request(`/v1/projects/${fixture.projectId}/pull-requests/${number}/merge-review`))
        .status
    ).toBe(200);
    const mergeCommit = await getRepositorySemanticCommit(
      mockDB,
      merged.data.merge_commit_id,
      fixture.projectId
    );
    expect(mergeCommit?.parents).toEqual([fixture.target.hash, fixture.source.hash]);
    expect(mergeCommit?.semanticContent.trees).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'product', slots: { version: 2 } }),
        expect.objectContaining({ key: 'release', slots: { ready: true } }),
      ])
    );
  });

  it('does not adopt an unrelated draft with the same branches and heads', async () => {
    const fixture = await createBranchFixture({ conflict: true });
    const previous = await createMergeDraft(mockDB, {
      projectId: fixture.projectId,
      sourceBranch: 'feature/pr-flow',
      targetBranch: 'main',
      sourceHash: fixture.source.hash,
      targetHash: fixture.target.hash,
      prepared: {},
      decision: {
        conflictResolutions: { product: 'source' },
        keepFromSource: [],
        keepFromTarget: [],
        keepRelationsFromSource: true,
        keepRelationsFromTarget: true,
      },
    });
    const opened = await openPullRequest(fixture.projectId);
    expect(opened.response.status).toBe(201);
    const request = opened.data.data;
    expect(request.merge_draft_id).toBeTruthy();
    expect(request.merge_draft_id).not.toBe(previous.draftId);
    const review = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/${request.number}/merge-review`
    );
    expect((await review.json()).data.decisions).toBeNull();
    expect((await getMergeDraft(mockDB, previous.draftId))?.status).toBe('pending');
  });

  it('detects conflicts when the pull request opens and explains them per slot', async () => {
    const fixture = await createBranchFixture({ conflict: true });
    const opened = await openPullRequest(fixture.projectId);
    expect(opened.response.status).toBe(201);
    expect(opened.data.data.status).toBe('blocked');
    expect(opened.data.data.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'conflict_resolution', status: 'blocked' }),
      ])
    );

    const review = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/${opened.data.data.number}/merge-review`
    );
    expect(review.status).toBe(200);
    const reviewData = (await review.json()) as ApiResponse;
    expect(reviewData.data.draft_id).toBe(opened.data.data.merge_draft_id);
    expect(reviewData.data.merge_base_commit_id).toMatch(/^sha256:/);
    expect(reviewData.data.nodes).toEqual([
      {
        path: 'product',
        status: 'conflict',
        presence: { base: true, source: true, target: true },
        slots: [{ key: 'version', base: 1, source: 2, target: 3, conflict: true }],
      },
      {
        path: 'release',
        status: 'source_only',
        presence: { base: false, source: true, target: false },
        slots: [{ key: 'ready', source: true, merged: true, conflict: false }],
      },
    ]);
  });

  it.each([
    'duplicate',
    'missing parent',
    'dangling relation',
  ])('rejects a %s on review save and direct merge without changing the draft or branch', async (scenario) => {
    const duplicate = scenario === 'duplicate';
    const dangling = scenario === 'dangling relation';
    const { projectId, source, target } = await createBranchFixture({ conflict: duplicate });
    const head = duplicate
      ? source
      : await createRepositoryCommit({
          projectId,
          branch: 'feature/pr-flow',
          content: {
            trees: [
              { key: 'product', slots: { version: 1 }, children: [] },
              {
                key: 'release',
                slots: { ready: true },
                children: [{ key: 'notes', slots: {}, children: [] }],
              },
            ],
            relations: dangling ? [{ from: 'product', to: 'release/notes', type: 'depends' }] : [],
          },
          message: 'add nested notes',
        });
    const { data: opened } = await openPullRequest(projectId);
    const { number, merge_draft_id: draftId } = opened.data;
    const draft = await getMergeDraft(mockDB, draftId);
    expect(draft).toBeTruthy();
    const decisions = {
      conflictResolutions: duplicate ? { product: 'both' } : {},
      keepFromSource: [duplicate || dangling ? 'release' : 'release/notes'],
      keepFromTarget: [],
      keepRelationsFromSource: true,
      keepRelationsFromTarget: true,
    };
    const path = `/v1/projects/${projectId}/pull-requests/${number}`;
    for (const save of [true, false]) {
      const response = await app.request(path + (save ? '/merge-review' : '/merge'), {
        method: save ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decisions,
          ...(save
            ? { draft_id: draftId, expected_decision_revision: draft?.decisionRevision }
            : { expected_source_commit_id: head.hash, expected_target_commit_id: target.hash }),
        }),
      });
      expect(response.status).toBe(409);
      expect(((await response.json()) as ApiResponse).error).toMatchObject({
        // Without its parent or its relation, a section is left out, which no answer can do.
        code: duplicate ? 'INVALID_MERGE_PATH' : 'INVALID_MERGE_CHOICE',
        message: expect.stringContaining(duplicate ? 'product' : 'release'),
      });
      expect(await getMergeDraft(mockDB, draftId)).toEqual(draft);
      expect((await findBranchByName(mockDB, projectId, 'main'))?.headCommitHash).toBe(target.hash);
    }
  });

  it('refuses to merge while a conflict has no decision and accepts a custom value', async () => {
    const fixture = await createBranchFixture({ conflict: true });
    const opened = await openPullRequest(fixture.projectId);
    const number = opened.data.data.number;
    const merge = (conflictResolutions: Record<string, unknown>) =>
      app.request(`/v1/projects/${fixture.projectId}/pull-requests/${number}/merge`, {
        body: JSON.stringify({
          expected_source_commit_id: fixture.source.hash,
          expected_target_commit_id: fixture.target.hash,
          strategy: 'deterministic_merge',
          decisions: {
            conflictResolutions,
            keepFromSource: ['release'],
            keepFromTarget: [],
            keepRelationsFromSource: true,
            keepRelationsFromTarget: true,
          },
        }),
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
      });

    const unresolved = await merge({});
    expect(unresolved.status).toBe(409);
    expect(((await unresolved.json()) as ApiResponse).error.code).toBe('UNRESOLVED_CONFLICTS');

    const custom = await merge({
      product: { edit: { key: 'product', slots: { version: 7 }, children: [] } },
    });
    expect(custom.status).toBe(200);
    const merged = (await custom.json()) as ApiResponse;
    const mergeCommit = await getRepositorySemanticCommit(
      mockDB,
      merged.data.merge_commit_id,
      fixture.projectId
    );
    expect(mergeCommit?.semanticContent.trees).toEqual(
      expect.arrayContaining([expect.objectContaining({ key: 'product', slots: { version: 7 } })])
    );
  });

  it('denies an unscoped machine merge without mutating the reviewed PR or draft', async () => {
    const fixture = await createBranchFixture();
    const opened = await openPullRequest(fixture.projectId);
    const number = opened.data.data.number;
    const readinessResponse = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/${number}/checks/rerun`,
      { method: 'POST' }
    );
    const readiness = (await readinessResponse.json()) as ApiResponse;
    expect(readinessResponse.status).toBe(200);
    expect(readiness.data.status).toBe('ready');
    requestApiKey = machineKey(fixture.projectId);

    const response = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/${number}/merge`,
      {
        body: JSON.stringify({
          expected_source_commit_id: fixture.source.hash,
          expected_target_commit_id: fixture.target.hash,
          strategy: 'deterministic_merge',
        }),
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
      }
    );

    expect(response.status).toBe(403);
    expect((await response.json()) as ApiResponse).toMatchObject({
      success: false,
      error: { code: 'TRANSITION_SCOPE_DENIED' },
    });
    expect((await findBranchByName(mockDB, fixture.projectId, 'main'))?.headCommitHash).toBe(
      fixture.target.hash
    );
    expect((await getMergeDraft(mockDB, readiness.data.merge_draft_id))?.status).toBe('pending');
    requestApiKey = undefined;
    const detail = await app.request(`/v1/projects/${fixture.projectId}/pull-requests/${number}`);
    expect(((await detail.json()) as ApiResponse).data).toMatchObject({
      status: 'ready',
      merge_commit_id: null,
    });
  });

  it('authorizes machine PR creation and readiness with separate proposal and verification scopes', async () => {
    const fixture = await createBranchFixture();
    requestApiKey = machineKey(fixture.projectId);
    const deniedCreate = await openPullRequest(fixture.projectId);
    expect(deniedCreate.response.status).toBe(403);
    expect(deniedCreate.data.error.code).toBe('TRANSITION_SCOPE_DENIED');

    requestApiKey = machineKey(fixture.projectId, ['transition:propose']);
    const opened = await openPullRequest(fixture.projectId);
    expect(opened.response.status).toBe(201);
    expect(opened.data.data).toMatchObject({
      author_kind: 'agent',
      status: 'open',
    });

    const rerun = () =>
      app.request(
        `/v1/projects/${fixture.projectId}/pull-requests/${opened.data.data.number}/checks/rerun`,
        { method: 'POST' }
      );
    const deniedReadiness = await rerun();
    expect(deniedReadiness.status).toBe(403);
    expect(((await deniedReadiness.json()) as ApiResponse).error.code).toBe(
      'TRANSITION_SCOPE_DENIED'
    );

    requestApiKey = machineKey(fixture.projectId, ['transition:verify']);
    const verified = await rerun();
    expect(verified.status).toBe(200);
    expect(((await verified.json()) as ApiResponse).data).toMatchObject({ status: 'ready' });
  });

  it('rejects unresolved conflicts without changing the target branch or merge draft', async () => {
    const fixture = await createBranchFixture({ conflict: true });
    const opened = await openPullRequest(fixture.projectId);
    const number = opened.data.data.number;
    const rerun = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/${number}/checks/rerun`,
      { method: 'POST' }
    );
    const readiness = (await rerun.json()) as ApiResponse;
    const draftId = readiness.data.merge_draft_id;

    const response = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/${number}/merge`,
      {
        body: JSON.stringify({
          expected_source_commit_id: fixture.source.hash,
          expected_target_commit_id: fixture.target.hash,
          strategy: 'deterministic_merge',
        }),
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
      }
    );

    expect(response.status).toBe(409);
    expect(((await response.json()) as ApiResponse).error.code).toBe('PULL_REQUEST_NOT_READY');
    expect((await findBranchByName(mockDB, fixture.projectId, 'main'))?.headCommitHash).toBe(
      fixture.target.hash
    );
    expect((await getMergeDraft(mockDB, draftId))?.status).toBe('pending');
    expect(await listCommitHistory(mockDB, fixture.projectId)).toHaveLength(3);
  });

  it('records persisted-decision failures as blocked instead of leaving a PR checking', async () => {
    const fixture = await createBranchFixture();
    const opened = await openPullRequest(fixture.projectId);
    const number = opened.data.data.number;
    const firstRerun = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/${number}/checks/rerun`,
      { method: 'POST' }
    );
    const prepared = (await firstRerun.json()) as ApiResponse;
    await mockSql.unsafe('UPDATE merge_drafts SET decision_json = $1 WHERE draft_id = $2', [
      '{invalid-json',
      prepared.data.merge_draft_id,
    ]);

    const failedRerun = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/${number}/checks/rerun`,
      { method: 'POST' }
    );
    const failed = (await failedRerun.json()) as ApiResponse;

    expect(failedRerun.status).toBe(200);
    expect(failed.data).toMatchObject({ status: 'blocked', merge_draft_id: null });
    expect(failed.data.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'merge_simulation', status: 'failed' }),
      ])
    );
  });

  it('refreshes the reviewed snapshots when a branch moved after PR creation', async () => {
    const fixture = await createBranchFixture();
    const opened = await openPullRequest(fixture.projectId);
    const movedTarget = await createRepositoryCommit({
      projectId: fixture.projectId,
      branch: 'main',
      content: {
        trees: [{ key: 'product', slots: { version: 1, patch: true }, children: [] }],
        relations: [],
      },
      message: 'target moved',
    });

    const rerun = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/${opened.data.data.number}/checks/rerun`,
      { method: 'POST' }
    );
    expect(rerun.status).toBe(200);
    const readiness = (await rerun.json()) as ApiResponse;
    expect(readiness.data).toMatchObject({
      status: 'ready',
      source_commit_id: fixture.source.hash,
      target_base_commit_id: movedTarget.hash,
    });
    expect(readiness.data.merge_draft_id).toBeTruthy();
    expect(readiness.data.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'base_freshness', status: 'passed' }),
      ])
    );
    expect(readiness.data.activity).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'base_updated' })])
    );
  });

  it('atomically creates a double-parent commit and completes a ready pull request', async () => {
    const fixture = await createBranchFixture();
    const opened = await openPullRequest(fixture.projectId);
    const number = opened.data.data.number;
    const readiness = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/${number}/checks/rerun`,
      { method: 'POST' }
    );
    expect(readiness.status).toBe(200);
    expect(((await readiness.json()) as ApiResponse).data.status).toBe('ready');

    const response = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/${number}/merge`,
      {
        body: JSON.stringify({
          expected_source_commit_id: fixture.source.hash,
          expected_target_commit_id: fixture.target.hash,
          strategy: 'deterministic_merge',
        }),
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
      }
    );
    expect(response.status).toBe(200);
    const merged = (await response.json()) as ApiResponse;
    expect(merged.data.status).toBe('merged');
    expect(merged.data.merge_commit_id).toMatch(/^sha256:/);
    expect(merged.data.activity).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'merged' })])
    );

    const mergeCommit = await getRepositorySemanticCommit(
      mockDB,
      merged.data.merge_commit_id,
      fixture.projectId
    );
    expect(mergeCommit?.parents).toEqual([fixture.target.hash, fixture.source.hash]);
    expect((await findBranchByName(mockDB, fixture.projectId, 'main'))?.headCommitHash).toBe(
      mergeCommit?.digest
    );
    expect(
      (await findBranchByName(mockDB, fixture.projectId, 'feature/pr-flow'))?.headCommitHash
    ).toBe(fixture.source.hash);
  });

  it('merges multiple source commits into a protected ref only after test-b reviews test-a, with structured audit', async () => {
    const fixture = await createBranchFixture();
    const secondSource = await createRepositoryCommit({
      projectId: fixture.projectId,
      branch: 'feature/pr-flow',
      content: {
        trees: [
          { key: 'product', slots: { version: 1 }, children: [] },
          { key: 'release', slots: { ready: true, audited: true }, children: [] },
          { key: 'operations', slots: { owner: 'test-a' }, children: [] },
        ],
        relations: [],
      },
      message: 'second feature commit',
    });
    await bindTransitionPolicy(mockDB, {
      projectId: fixture.projectId,
      refName: 'main',
      uri: INDEPENDENT_REVIEW_REF_POLICY.resource.uri,
      policy: INDEPENDENT_REVIEW_REF_POLICY.policy,
      actor: { kind: 'human', id: 'human:admin' },
    });

    requestApiKey = humanKey(fixture.projectId, 'test-a');
    const opened = await openPullRequest(fixture.projectId);
    expect(opened.response.status).toBe(201);
    expect(opened.data.data).toMatchObject({
      author_id: 'user:test-a',
      author_kind: 'human',
      source_commit_id: secondSource.hash,
      status: 'ready',
      needs_another_reviewer: true,
    });

    const merge = () =>
      app.request(
        `/v1/projects/${fixture.projectId}/pull-requests/${opened.data.data.number}/merge`,
        {
          body: JSON.stringify({
            expected_source_commit_id: secondSource.hash,
            expected_target_commit_id: fixture.target.hash,
            strategy: 'deterministic_merge',
          }),
          headers: { 'Content-Type': 'application/json' },
          method: 'POST',
        }
      );

    const selfApproval = await merge();
    expect(selfApproval.status).toBe(409);
    expect(((await selfApproval.json()) as ApiResponse).error.code).toBe('DECISION_NOT_PERMITTED');
    expect((await findBranchByName(mockDB, fixture.projectId, 'main'))?.headCommitHash).toBe(
      fixture.target.hash
    );

    requestApiKey = humanKey(fixture.projectId, 'test-b');
    const read = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/${opened.data.data.number}`
    );
    expect(((await read.json()) as ApiResponse).data.needs_another_reviewer).toBe(false);
    const approved = await merge();
    const merged = (await approved.json()) as ApiResponse;
    expect(approved.status).toBe(200);
    expect(merged.data.status).toBe('merged');
    expect(merged.data.activity).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          actor_id: 'user:test-a',
          type: 'created',
          details: expect.objectContaining({
            source_commit_id: secondSource.hash,
            target_commit_id: fixture.target.hash,
          }),
        }),
        expect.objectContaining({
          actor_id: 'user:test-b',
          type: 'merged',
          details: expect.objectContaining({
            proposal_actor: { kind: 'human', id: 'user:test-a' },
            source_commit_id: secondSource.hash,
            target_commit_id: fixture.target.hash,
            merge_commit_id: merged.data.merge_commit_id,
            outcome: 'merged',
          }),
        }),
      ])
    );
    const mergeCommit = await getRepositorySemanticCommit(
      mockDB,
      merged.data.merge_commit_id,
      fixture.projectId
    );
    expect(mergeCommit?.parents).toEqual([fixture.target.hash, secondSource.hash]);
    expect(await listCommitHistory(mockDB, fixture.projectId)).toHaveLength(4);
  });

  it('takes changes to a shared main only through a pull request, which its author may merge', async () => {
    const fixture = await createBranchFixture();
    await bindTransitionPolicy(mockDB, {
      projectId: fixture.projectId,
      refName: 'main',
      uri: PULL_REQUEST_REF_POLICY.resource.uri,
      policy: PULL_REQUEST_REF_POLICY.policy,
      actor: { kind: 'human', id: 'human:admin' },
    });
    const refused = { failures: [expect.objectContaining({ code: 'PULL_REQUEST_REQUIRED' })] };
    await expect(
      createRepositoryCommit({
        projectId: fixture.projectId,
        branch: 'main',
        content: { trees: [], relations: [] },
        message: 'Straight to main',
      })
    ).rejects.toMatchObject(refused);
    // A merge without a pull request is no way around it.
    await expect(
      mergeRepositoryBranches({
        projectId: fixture.projectId,
        sourceHash: fixture.source.hash,
        targetHash: fixture.target.hash,
      })
    ).rejects.toMatchObject(refused);

    requestApiKey = humanKey(fixture.projectId, 'test-a');
    const opened = await openPullRequest(fixture.projectId);
    expect(opened.data.data.needs_another_reviewer).toBe(false);
    const merged = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/${opened.data.data.number}/merge`,
      {
        body: JSON.stringify({
          expected_source_commit_id: fixture.source.hash,
          expected_target_commit_id: fixture.target.hash,
          strategy: 'deterministic_merge',
        }),
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
      }
    );
    expect(merged.status, await merged.clone().text()).toBe(200);
  });

  it('does not take the person who connected an AI as another reviewer of its pull request', async () => {
    const fixture = await createBranchFixture();
    await bindTransitionPolicy(mockDB, {
      projectId: fixture.projectId,
      refName: 'main',
      uri: INDEPENDENT_REVIEW_REF_POLICY.resource.uri,
      policy: INDEPENDENT_REVIEW_REF_POLICY.policy,
      actor: { kind: 'human', id: 'human:admin' },
    });
    requestApiKey = {
      ...machineKey(fixture.projectId, ['transition:propose', 'transition:verify']),
      delegator_user_id: 'test-a',
    };
    const opened = await openPullRequest(fixture.projectId);
    expect(opened.data.data).toMatchObject({
      author_kind: 'agent',
      author_delegator_id: 'user:test-a',
    });
    const path = `/v1/projects/${fixture.projectId}/pull-requests/${opened.data.data.number}`;
    const waits = async () =>
      ((await (await app.request(path)).json()) as ApiResponse).data.needs_another_reviewer;
    const merge = () =>
      app.request(`${path}/merge`, {
        body: JSON.stringify({
          expected_source_commit_id: fixture.source.hash,
          expected_target_commit_id: fixture.target.hash,
          strategy: 'deterministic_merge',
        }),
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
      });
    // Alone, the person is the only one who can check their own AI.
    requestApiKey = humanKey(fixture.projectId, 'test-a');
    expect(await waits()).toBe(false);
    requestApiKey = humanKey(fixture.projectId, 'test-b');
    expect(await waits()).toBe(false);
    // Now there is somebody else.
    requestApiKey = humanKey(fixture.projectId, 'test-a');
    expect(await waits()).toBe(true);
    const own = await merge();
    expect(own.status).toBe(409);
    expect(((await own.json()) as ApiResponse).error.code).toBe('DECISION_NOT_PERMITTED');
    requestApiKey = humanKey(fixture.projectId, 'test-b');
    expect((await merge()).status).toBe(200);
  });

  describe('a pull request goes in as a whole', () => {
    /** Opened by test-a from their own branch. The feature brings two values. */
    async function openedPullRequest(conflict = false) {
      const fixture = await createBranchFixture({ conflict });
      const { projectId } = fixture;
      const source = await createRepositoryCommit({
        projectId,
        branch: 'feature/pr-flow',
        content: {
          trees: [
            { key: 'product', slots: { version: conflict ? 2 : 1 }, children: [] },
            { key: 'release', slots: { ready: true }, children: [] },
            { key: 'operations', slots: { owner: 'sam' }, children: [] },
          ],
          relations: [],
        },
        message: 'second feature commit',
        actor: { kind: 'human', id: 'user:test-a' },
      });
      // Both are members, so there is always somebody else.
      requestApiKey = humanKey(projectId, 'test-b');
      await app.request(`/v1/projects/${projectId}/pull-requests`);
      requestApiKey = humanKey(projectId, 'test-a');
      const opened = await openPullRequest(projectId);
      expect(opened.response.status).toBe(201);
      const path = `/v1/projects/${projectId}/pull-requests/${opened.data.data.number}`;
      const read = async () => ((await (await app.request(path)).json()) as ApiResponse).data;
      const as = (person: string) => {
        requestApiKey = humanKey(projectId, person);
      };
      const review = async (choices: Record<string, unknown>) => {
        const { data } = (await (await app.request(`${path}/merge-review`)).json()) as ApiResponse;
        const saved = await app.request(`${path}/merge-review`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            draft_id: data.draft_id,
            expected_decision_revision: data.decision_revision,
            decisions: {
              choices,
              keepRelationsFromSource: true,
              keepRelationsFromTarget: true,
            },
          }),
        });
        expect(saved.status).toBe(200);
      };
      const merge = async () => {
        const now = await read();
        const response = await app.request(`${path}/merge`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            expected_source_commit_id: now.source_commit_id,
            expected_target_commit_id: now.target_base_commit_id,
          }),
        });
        return { status: response.status, body: (await response.json()) as ApiResponse };
      };
      const check = () => app.request(`${path}/checks/rerun`, { method: 'POST' });
      const heads = async () => ({
        source: (await findBranchByName(mockDB, projectId, 'feature/pr-flow'))!.headCommitHash!,
        main: (await findBranchByName(mockDB, projectId, 'main'))!.headCommitHash!,
      });
      const content = async (hash: string) =>
        Object.fromEntries(
          (await getRepositorySemanticCommit(mockDB, hash, projectId))!.semanticContent.trees.map(
            ({ key, slots }) => [key, slots]
          )
        );
      return {
        projectId,
        source,
        target: fixture.target,
        read,
        as,
        review,
        check,
        merge,
        heads,
        content,
      };
    }
    const release = JSON.stringify(['release', '']);
    const version = JSON.stringify(['product', '/version']);

    it('makes no commit when somebody only looked at the changes', async () => {
      const pr = await openedPullRequest();
      pr.as('test-b');
      await pr.review({ [release]: 'source' });
      expect((await pr.merge()).status).toBe(200);
      expect((await pr.heads()).source).toBe(pr.source.hash);
    });

    it('keeps the answer to a conflict in the merge, and the branch as it is', async () => {
      const pr = await openedPullRequest(true);
      pr.as('test-b');
      await pr.review({ [version]: 'target', [release]: 'source' });
      await pr.check();
      expect((await pr.merge()).status).toBe(200);
      const heads = await pr.heads();
      expect(heads.source).toBe(pr.source.hash);
      expect(await pr.content(heads.main)).toEqual({
        product: { version: 3 },
        release: { ready: true },
        operations: { owner: 'sam' },
      });
    });

    it('never merges an older review that left something out', async () => {
      const pr = await openedPullRequest();
      const { merge_draft_id: draftId } = await pr.read();
      const decision = {
        choices: { [release]: 'target', [JSON.stringify(['operations', ''])]: 'source' },
        conflictResolutions: {},
        keepFromSource: ['operations'],
        keepFromTarget: [],
        keepRelationsFromSource: true,
        keepRelationsFromTarget: true,
      };
      await updateMergeDraft(mockDB, draftId, { decision });
      const refused = await pr.merge();
      expect([refused.status, refused.body.error.code]).toEqual([
        409,
        'PULL_REQUEST_MERGE_NOT_PREPARED',
      ]);
      expect((await pr.heads()).main).toBe(pr.target.hash);
      // The next check drops that answer and keeps what somebody looked at.
      await pr.check();
      expect((await pr.merge()).status).toBe(200);
      expect(await pr.content((await pr.heads()).main)).toEqual({
        product: { version: 1 },
        release: { ready: true },
        operations: { owner: 'sam' },
      });
    });
  });

  it('keeps comments on the whole or on one change, and gives the open ones to whoever works on the branch', async () => {
    const fixture = await createBranchFixture();
    const { projectId } = fixture;
    requestApiKey = humanKey(projectId, 'test-a');
    const opened = await openPullRequest(projectId);
    const path = `/v1/projects/${projectId}/pull-requests/${opened.data.data.number}`;
    const post = async (at: string, body: unknown) => {
      const response = await app.request(path + at, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return { status: response.status, body: (await response.json()) as ApiResponse };
    };
    const open = async (branch: string) => {
      const response = await app.request(
        `/v1/projects/${projectId}/pull-request-comments?branch=${encodeURIComponent(branch)}`
      );
      return ((await response.json()) as ApiResponse).data.comments;
    };
    const { changes } = ((await (await app.request(`${path}/merge-review`)).json()) as ApiResponse)
      .data;
    requestApiKey = humanKey(projectId, 'test-b');
    expect((await post('/comments', { body: '  ' })).status).toBe(400);
    expect((await post('/comments', { body: 'Where?', change_id: 'nowhere' })).status).toBe(404);
    expect((await post('/comments', { body: 'Why now?' })).status).toBe(201);
    const second = await post('/comments', { body: ' Too early ', change_id: changes[0].id });
    expect(second.body.data).toMatchObject({
      // Comments never stop a merge.
      status: opened.data.data.status,
      comments: [
        { body: 'Why now?', about: null, author_id: 'user:test-b', resolved: null },
        {
          body: 'Too early',
          about: { change_id: changes[0].id, node: changes[0].node, path: changes[0].path },
        },
      ],
    });
    expect(await open('feature/pr-flow')).toHaveLength(2);
    expect(await open('main')).toEqual([]);

    const [first] = second.body.data.comments;
    const resolve = (resolved: boolean, id = first.id) =>
      post(`/comments/${id}/resolution`, { resolved });
    expect((await resolve(true, 'unknown')).status).toBe(404);
    await resolve(true);
    const again = await resolve(true);
    expect(again.body.data.comments[0].resolved.by).toBe('user:test-b');
    expect(
      again.body.data.activity.filter(({ type }: { type: string }) => type === 'comment_resolved')
    ).toHaveLength(1);
    expect(await open('feature/pr-flow')).toMatchObject([{ body: 'Too early' }]);
    await resolve(false);
    expect(await open('feature/pr-flow')).toHaveLength(2);

    // An app reads comments, and never writes one.
    requestApiKey = machineKey(projectId);
    expect((await post('/comments', { body: 'From an app' })).status).toBe(403);
    expect((await resolve(true)).status).toBe(403);
    requestApiKey = humanKey(projectId, 'test-a');
    await post('/close', {});
    expect(await open('feature/pr-flow')).toEqual([]);
    expect((await post('/comments', { body: 'Too bad' })).status).toBe(201);
  });

  it('changes the words of a pull request, also after it is finished, and records who did it', async () => {
    const fixture = await createBranchFixture();
    requestApiKey = humanKey(fixture.projectId, 'test-a');
    const opened = await openPullRequest(fixture.projectId);
    const { number, title, description } = opened.data.data;
    const path = `/v1/projects/${fixture.projectId}/pull-requests/${number}`;
    const edit = async (body: unknown) => {
      const response = await app.request(path, {
        body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json' },
        method: 'PATCH',
      });
      return { status: response.status, data: ((await response.json()) as ApiResponse).data };
    };
    for (const wrong of [{}, { title: '  ' }, { status: 'merged' }])
      expect((await edit(wrong)).status).toBe(400);
    const before = opened.data.data.activity.length;
    const same = await edit({ title, description });
    expect(same.data.activity).toHaveLength(before);
    requestApiKey = humanKey(fixture.projectId, 'test-b');
    const edited = await edit({ title: ' Better words ' });
    expect(edited.data).toMatchObject({
      title: 'Better words',
      description,
      author_id: 'user:test-a',
    });
    expect(edited.data.checks).toEqual(same.data.checks);
    expect(edited.data.activity.at(-1)).toMatchObject({
      type: 'title_updated',
      actor_id: 'user:test-b',
      details: { previous_title: title, title: 'Better words' },
    });
    expect((await app.request(`${path}/close`, { method: 'POST' })).status).toBe(200);
    const described = await edit({ description: 'Why this changed.' });
    expect(described.data).toMatchObject({ status: 'closed', description: 'Why this changed.' });
    requestApiKey = machineKey(fixture.projectId);
    expect((await edit({ title: 'From an app' })).status).toBe(403);
  });

  it('reopens a closed pull request with new checks, and never a merged one', async () => {
    const fixture = await createBranchFixture();
    requestApiKey = humanKey(fixture.projectId, 'test-a');
    const opened = await openPullRequest(fixture.projectId);
    const path = `/v1/projects/${fixture.projectId}/pull-requests/${opened.data.data.number}`;
    const post = async (action: string, body?: unknown, at = path) => {
      const response = await app.request(`${at}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: response.status, body: (await response.json()) as ApiResponse };
    };
    const early = await post('reopen');
    expect([early.status, early.body.error.code]).toEqual([409, 'PULL_REQUEST_NOT_CLOSED']);
    await post('close');

    // A second one for the same branches keeps the first one closed.
    const second = await openPullRequest(fixture.projectId);
    expect(second.response.status).toBe(201);
    const taken = await post('reopen');
    expect([taken.status, taken.body.error.code]).toEqual([409, 'PULL_REQUEST_ALREADY_EXISTS']);
    await post(
      'close',
      undefined,
      `/v1/projects/${fixture.projectId}/pull-requests/${second.data.data.number}`
    );

    const reopened = await post('reopen');
    expect(reopened.status).toBe(200);
    expect(reopened.body.data).toMatchObject({
      number: opened.data.data.number,
      status: 'ready',
      closed_at: null,
    });
    expect(reopened.body.data.activity.map((event: { type: string }) => event.type)).toContain(
      'reopened'
    );
    const merged = await post('merge', {
      expected_source_commit_id: fixture.source.hash,
      expected_target_commit_id: fixture.target.hash,
      strategy: 'deterministic_merge',
    });
    expect(merged.status).toBe(200);
    const after = await post('reopen');
    expect([after.status, after.body.error.code]).toEqual([409, 'PULL_REQUEST_NOT_CLOSED']);
    expect((await post('reopen', undefined, `${path}999`)).status).toBe(404);
  });

  it('serializes concurrent merge requests so exactly one merge commit is created', async () => {
    const fixture = await createBranchFixture();
    const opened = await openPullRequest(fixture.projectId);
    const number = opened.data.data.number;
    await app.request(`/v1/projects/${fixture.projectId}/pull-requests/${number}/checks/rerun`, {
      method: 'POST',
    });
    const request = () =>
      app.request(`/v1/projects/${fixture.projectId}/pull-requests/${number}/merge`, {
        body: JSON.stringify({
          expected_source_commit_id: fixture.source.hash,
          expected_target_commit_id: fixture.target.hash,
          strategy: 'deterministic_merge',
        }),
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
      });

    const responses = await Promise.all([request(), request()]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(await listCommitHistory(mockDB, fixture.projectId)).toHaveLength(3);

    const detail = await app.request(`/v1/projects/${fixture.projectId}/pull-requests/${number}`);
    const data = (await detail.json()) as ApiResponse;
    expect(data.data.status).toBe('merged');
    expect(data.data.activity.filter((item: ApiResponse) => item.type === 'merged')).toHaveLength(
      1
    );
  });

  it('tries the other open pull requests after a merge, and updates a branch only when asked', async () => {
    const { projectId, source, target } = await createBranchFixture();
    const product = { key: 'product', slots: { version: 1 }, children: [] };
    const call = async (path: string, body?: unknown, method = 'POST') => {
      const response = await app.request(`/v1/projects/${projectId}/pull-requests${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
      return { status: response.status, ...((await response.json()) as ApiResponse) };
    };
    const open = async (branch: string, added: (typeof product)[], draft = false) => {
      await insertBranch(mockDB, {
        projectId,
        name: branch,
        parentBranch: 'main',
        headCommitHash: target.hash,
      });
      const { hash } = await createRepositoryCommit({
        projectId,
        branch,
        content: { trees: [product, ...added] as never, relations: [] },
        message: branch,
      });
      const { data } = await call('', {
        title: branch,
        description: '',
        source_branch: branch,
        target_branch: 'main',
        expected_source_commit_id: hash,
        expected_target_commit_id: target.hash,
        draft,
      });
      return { number: data.number as number, hash, branch };
    };
    const first = (await openPullRequest(projectId)).data.data;
    const fits = await open('fits', [{ key: 'notes', slots: { version: 1 }, children: [] }]);
    const clashes = await open('clashes', [
      { key: 'release', slots: { ready: false } as never, children: [] },
    ]);
    const unfinished = await open(
      'unfinished',
      [{ key: 'later', slots: { version: 1 }, children: [] }],
      true
    );
    const read = async (number: number) => (await call(`/${number}`, undefined, 'GET')).data;
    expect(await read(fits.number)).toMatchObject({ status: 'ready', can_update_branch: false });

    const merged = await call(`/${first.number}/merge`, {
      expected_source_commit_id: source.hash,
      expected_target_commit_id: target.hash,
      strategy: 'deterministic_merge',
    });
    expect(merged.status).toBe(200);
    const main = merged.data.merge_commit_id;
    const tried = { target_base_commit_id: main, readiness_current: true, can_update_branch: true };
    await vi.waitFor(
      async () => {
        expect(await read(fits.number)).toMatchObject({ ...tried, status: 'ready' });
        expect(await read(clashes.number)).toMatchObject({ ...tried, status: 'blocked' });
      },
      { timeout: 10_000 }
    );
    // A draft waits until its author asks, and no branch has a new commit.
    expect(await read(unfinished.number)).toMatchObject({ status: 'draft' });
    for (const { branch, hash } of [fits, clashes])
      expect((await findBranchByName(mockDB, projectId, branch))?.headCommitHash).toBe(hash);

    expect(await call(`/${clashes.number}/update-branch`)).toMatchObject({
      status: 409,
      error: { code: 'UNRESOLVED_CONFLICTS' },
    });
    const updated = await call(`/${fits.number}/update-branch`);
    expect(updated).toMatchObject({
      status: 200,
      data: { status: 'ready', can_update_branch: false, target_base_commit_id: main },
    });
    const head = (await findBranchByName(mockDB, projectId, 'fits'))?.headCommitHash;
    expect(updated.data.source_commit_id).toBe(head);
    const commit = await getRepositorySemanticCommit(mockDB, head!, projectId);
    expect(commit?.semanticContent.trees.map(({ key }) => key).sort()).toEqual([
      'notes',
      'product',
      'release',
    ]);
    expect((await findBranchByName(mockDB, projectId, 'main'))?.headCommitHash).toBe(main);
    expect((await findBranchByName(mockDB, projectId, 'clashes'))?.headCommitHash).toBe(
      clashes.hash
    );
    // Nothing is missing now, so there is nothing to update.
    expect((await call(`/${fits.number}/update-branch`)).status).toBe(409);
  });

  it('merges edits of different paragraphs of one text without a question', async () => {
    const { projectId } = await insertProject(mockDB, testData.project());
    await insertBranch(mockDB, { projectId, name: 'main' });
    const commit = (branch: string, ...paragraphs: string[]) =>
      createRepositoryCommit({
        projectId,
        branch,
        content: {
          trees: [{ key: 'page', slots: { body: paragraphs.join('\n\n') }, children: [] }],
          relations: [],
        },
        message: branch,
      });
    const { hash } = await commit('main', 'One.', 'Two.', 'Three.');
    await insertBranch(mockDB, {
      projectId,
      name: 'feature/pr-flow',
      parentBranch: 'main',
      headCommitHash: hash,
    });
    await commit('feature/pr-flow', 'One.', 'Two.', 'THREE.');
    await commit('main', 'ONE.', 'Two.', 'Three.');
    const { data } = (await openPullRequest(projectId)).data;
    expect(data.status).toBe('ready');
    const response = await app.request(
      `/v1/projects/${projectId}/pull-requests/${data.number}/merge`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expected_source_commit_id: data.source_commit_id,
          expected_target_commit_id: data.target_base_commit_id,
          strategy: 'deterministic_merge',
        }),
      }
    );
    expect(response.status).toBe(200);
    const merged = ((await response.json()) as ApiResponse).data;
    const result = await getRepositorySemanticCommit(mockDB, merged.merge_commit_id, projectId);
    expect(result?.semanticContent.trees[0].slots.body).toBe('ONE.\n\nTwo.\n\nTHREE.');
  });

  it('closes the issue that a merged pull request fixes, and leaves the others open', async () => {
    const fixture = await createBranchFixture();
    const { projectId } = fixture;
    const raise = (title: string) =>
      createProjectIssue(mockDB, { projectId, title, body: '', about: null, authorId: 'user:a' });
    const [fixed, mentioned] = [await raise('Wrong date'), await raise('Another thing')];
    const opened = await openPullRequest(projectId, undefined, `Fixes #${fixed.number}. See #2.`);
    const { number } = opened.data.data;
    expect(number).toBe(3);
    expect((await findProjectIssue(mockDB, projectId, 1))?.status).toBe('open');
    const merged = await app.request(`/v1/projects/${projectId}/pull-requests/${number}/merge`, {
      body: JSON.stringify({
        expected_source_commit_id: fixture.source.hash,
        expected_target_commit_id: fixture.target.hash,
      }),
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
    });
    expect(merged.status).toBe(200);
    expect((await findProjectIssue(mockDB, projectId, 1))?.status).toBe('closed');
    expect(await listProjectIssueEvents(mockDB, projectId, 1)).toMatchObject([
      { kind: 'closed', pullRequestNumber: 3 },
    ]);
    expect((await findProjectIssue(mockDB, projectId, mentioned.number))?.status).toBe('open');
  });

  it('blocks merge when the source branch moved after readiness', async () => {
    const fixture = await createBranchFixture();
    const opened = await openPullRequest(fixture.projectId);
    const number = opened.data.data.number;
    await app.request(`/v1/projects/${fixture.projectId}/pull-requests/${number}/checks/rerun`, {
      method: 'POST',
    });
    const movedSource = await createRepositoryCommit({
      projectId: fixture.projectId,
      branch: 'feature/pr-flow',
      content: {
        trees: [
          { key: 'product', slots: { version: 1 }, children: [] },
          { key: 'release', slots: { ready: true, amended: true }, children: [] },
        ],
        relations: [],
      },
      message: 'source moved',
    });

    const response = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/${number}/merge`,
      {
        body: JSON.stringify({
          expected_source_commit_id: fixture.source.hash,
          expected_target_commit_id: fixture.target.hash,
          strategy: 'deterministic_merge',
        }),
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
      }
    );
    expect(response.status).toBe(409);
    expect(((await response.json()) as ApiResponse).error.code).toBe('PULL_REQUEST_HEAD_CHANGED');
    expect((await findBranchByName(mockDB, fixture.projectId, 'main'))?.headCommitHash).toBe(
      fixture.target.hash
    );

    const detail = await app.request(`/v1/projects/${fixture.projectId}/pull-requests/${number}`);
    expect(((await detail.json()) as ApiResponse).data).toMatchObject({
      status: 'blocked',
      // Kept, so the next check can carry the saved answers over.
      merge_draft_id: expect.any(String),
      merge_commit_id: null,
    });

    const refreshed = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/${number}/checks/rerun`,
      { method: 'POST' }
    );
    expect(refreshed.status).toBe(200);
    expect(((await refreshed.json()) as ApiResponse).data).toMatchObject({
      status: 'ready',
      source_commit_id: movedSource.hash,
      target_base_commit_id: fixture.target.hash,
    });
  });

  it('rejects stale expected heads without creating a merge commit', async () => {
    const fixture = await createBranchFixture();
    const opened = await openPullRequest(fixture.projectId);
    const number = opened.data.data.number;
    await app.request(`/v1/projects/${fixture.projectId}/pull-requests/${number}/checks/rerun`, {
      method: 'POST',
    });

    const response = await app.request(
      `/v1/projects/${fixture.projectId}/pull-requests/${number}/merge`,
      {
        body: JSON.stringify({
          expected_source_commit_id: 'sha256:stale',
          expected_target_commit_id: fixture.target.hash,
          strategy: 'deterministic_merge',
        }),
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
      }
    );
    expect(response.status).toBe(409);
    expect(((await response.json()) as ApiResponse).error.code).toBe(
      'PULL_REQUEST_EXPECTATION_MISMATCH'
    );
    expect((await findBranchByName(mockDB, fixture.projectId, 'main'))?.headCommitHash).toBe(
      fixture.target.hash
    );

    const detail = await app.request(`/v1/projects/${fixture.projectId}/pull-requests/${number}`);
    expect(((await detail.json()) as ApiResponse).data).toMatchObject({
      status: 'ready',
      merge_commit_id: null,
    });
  });

  it('blocks a historical ready PR with missing Schema contract evidence', async () => {
    const project = await insertProject(
      mockDB,
      testData.project({ name: 'Historical PR Schema demo' })
    );
    await insertBranch(mockDB, { projectId: project.projectId, name: 'main' });
    await createWorkspaceCommit({
      projectId: project.projectId,
      branch: 'main',
      workspaceId: 'historical-pr-base',
      candidate: t3xPrdP0Fixtures.validCandidateTree,
    });
    await insertBranch(mockDB, {
      projectId: project.projectId,
      name: 'dev',
      parentBranch: 'main',
    });
    const devCandidate = structuredClone(t3xPrdP0Fixtures.validCandidateTree);
    devCandidate.summary.outcome = 'Old dev change';
    const baseContent = {
      trees: yvalueToTrees({ prd: t3xPrdP0Fixtures.validCandidateTree }),
      relations: [],
    };
    const devContent = { trees: yvalueToTrees({ prd: devCandidate }), relations: [] };
    const source = await createRepositoryCommit({
      projectId: project.projectId,
      branch: 'dev',
      content: devContent,
      message: 'Legacy dev commit without Schema contract',
    });
    const oldMain = (await findBranchByName(mockDB, project.projectId, 'main'))!.headCommitHash!;
    const draft = await createMergeDraft(mockDB, {
      projectId: project.projectId,
      sourceHash: source.hash,
      targetHash: oldMain,
      sourceBranch: 'dev',
      targetBranch: 'main',
      prepared: prepareMerge(baseContent, devContent, baseContent),
    });
    const pr = await createPullRequest(mockDB, {
      projectId: project.projectId,
      title: 'Merge dev',
      sourceBranch: 'dev',
      targetBranch: 'main',
      sourceCommitHash: source.hash,
      targetBaseCommitHash: oldMain,
      status: 'ready',
      authorId: 'human:test',
    });
    await updatePullRequest(mockDB, pr.pullRequestId, { mergeDraftId: draft.draftId });
    await replacePullRequestChecks(
      mockDB,
      pr.pullRequestId,
      Array.from({ length: 6 }, (_, index) => ({
        kind: 'review_requirement' as const,
        status: 'passed' as const,
        title: `Historical check ${index + 1}`,
      }))
    );
    const nextMainCandidate = structuredClone(t3xPrdP0Fixtures.validCandidateTree);
    nextMainCandidate.summary.audience = 'Main advanced';
    await createWorkspaceCommit({
      projectId: project.projectId,
      branch: 'main',
      workspaceId: 'historical-pr-next-main',
      candidate: nextMainCandidate,
    });
    const newMain = (await findBranchByName(mockDB, project.projectId, 'main'))!.headCommitHash!;

    const path = `/v1/projects/${project.projectId}/pull-requests/${pr.number}`;
    const detail = (await (await app.request(path)).json()) as ApiResponse;
    expect(detail.data).toMatchObject({
      status: 'ready',
      source_commit_id: source.hash,
      target_base_commit_id: oldMain,
      current_heads: { source_commit_id: source.hash, target_commit_id: newMain },
      readiness_current: false,
    });
    expect(detail.data.checks).toHaveLength(6);
    const comparison = await app.request(`${path}/merge-review`);
    expect(comparison.status).toBe(409);
    expect(((await comparison.json()) as ApiResponse).error.code).toBe('PULL_REQUEST_HEAD_CHANGED');

    const merge = await app.request(`${path}/merge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expected_source_commit_id: source.hash,
        expected_target_commit_id: oldMain,
        strategy: 'deterministic_merge',
      }),
    });
    expect(merge.status).toBe(409);
    expect(((await merge.json()) as ApiResponse).error.code).toBe('PULL_REQUEST_HEAD_CHANGED');

    const currentDraft = await createMergeDraft(mockDB, {
      projectId: project.projectId,
      sourceHash: source.hash,
      targetHash: newMain,
      sourceBranch: 'dev',
      targetBranch: 'main',
      prepared: prepareMerge(baseContent, devContent, {
        trees: yvalueToTrees({ prd: nextMainCandidate }),
        relations: [],
      }),
    });
    await updatePullRequest(mockDB, pr.pullRequestId, {
      targetBaseCommitHash: newMain,
      mergeDraftId: currentDraft.draftId,
      status: 'ready',
    });
    const migrationReview = await app.request(`${path}/merge-review`);
    expect(migrationReview.status).toBe(409);
    expect(((await migrationReview.json()) as ApiResponse).error).toMatchObject({
      code: 'SCHEMA_MIGRATION_REQUIRED',
      details: { branch: 'dev' },
    });
    const migrationMerge = await app.request(`${path}/merge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expected_source_commit_id: source.hash,
        expected_target_commit_id: newMain,
        strategy: 'deterministic_merge',
      }),
    });
    expect(migrationMerge.status).toBe(409);
    expect(((await migrationMerge.json()) as ApiResponse).error.code).toBe(
      'SCHEMA_MIGRATION_REQUIRED'
    );

    const rerun = await app.request(`${path}/checks/rerun`, { method: 'POST' });
    expect(rerun.status).toBe(200);
    const rerunBody = (await rerun.json()) as ApiResponse;
    expect(rerunBody.data).toMatchObject({
      status: 'blocked',
      merge_draft_id: null,
      merge_commit_id: null,
      readiness_current: true,
      required_action: { kind: 'schema_migration', branch: 'dev' },
    });
    expect(rerunBody.data.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'schema_compatibility',
          status: 'blocked',
          message: expect.stringMatching(/explicit migration/i),
        }),
      ])
    );
    expect(newMain).not.toBe(oldMain);
    expect((await findBranchByName(mockDB, project.projectId, 'main'))?.headCommitHash).toBe(
      newMain
    );

    await createWorkspaceCommit({
      projectId: project.projectId,
      branch: 'dev',
      workspaceId: 'historical-pr-migrated-dev',
      candidate: devCandidate,
    });
    const afterCommit = (await (await app.request(path)).json()) as ApiResponse;
    expect(afterCommit.data).toMatchObject({
      status: 'blocked',
      readiness_current: false,
      required_action: null,
    });
    const migrated = await app.request(`${path}/checks/rerun`, { method: 'POST' });
    expect(migrated.status).toBe(200);
    const migratedBody = (await migrated.json()) as ApiResponse;
    expect(migratedBody.data.required_action).toBeNull();
    expect(migratedBody.data.source_commit_id).not.toBe(source.hash);
    expect(migratedBody.data.checks).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'schema_compatibility',
          status: 'blocked',
          message: expect.stringMatching(/explicit migration/i),
        }),
      ])
    );
  });
});
