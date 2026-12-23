import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AnyDB } from '../adapters';
import { insertProject } from '../queries/projects';
import {
  addPullRequestActivity,
  createPullRequest,
  findActivePullRequestByBranches,
  findPullRequestByNumber,
  listPullRequestActivity,
  listPullRequestChecks,
  listPullRequestPage,
  listPullRequestsByProject,
  replacePullRequestChecks,
  updatePullRequest,
} from '../queries/pull-requests';
import { createTestDB, testData } from './setup';

describe('Pull Requests Storage', () => {
  let db: AnyDB;
  let cleanup: () => Promise<void>;
  let projectId: string;

  beforeAll(async () => {
    const setup = await createTestDB();
    db = setup.db;
    cleanup = setup.cleanup;
    projectId = (await insertProject(db, testData.project({ name: 'Pull Requests Test' })))
      .projectId;
  });

  afterAll(async () => {
    await cleanup();
  });

  it('persists numbered pull requests and prevents duplicate active branch pairs', async () => {
    const first = await createPullRequest(db, {
      projectId,
      title: 'Feature merge',
      sourceBranch: 'feature',
      targetBranch: 'main',
      sourceCommitHash: 'sha256:source',
      targetBaseCommitHash: 'sha256:target',
      authorId: 'user_1',
    });
    const second = await createPullRequest(db, {
      projectId,
      title: 'Second feature merge',
      sourceBranch: 'feature-2',
      targetBranch: 'main',
      sourceCommitHash: 'sha256:source-2',
      targetBaseCommitHash: 'sha256:target',
      authorId: 'user_1',
    });

    expect(first.number).toBe(1);
    expect(second.number).toBe(2);
    expect(await findPullRequestByNumber(db, projectId, 1)).toMatchObject({
      pullRequestId: first.pullRequestId,
      status: 'open',
    });
    expect(await listPullRequestsByProject(db, projectId)).toHaveLength(2);
    expect(await findActivePullRequestByBranches(db, projectId, 'feature', 'main')).toMatchObject({
      pullRequestId: first.pullRequestId,
    });

    await expect(
      createPullRequest(db, {
        projectId,
        title: 'Duplicate active PR',
        sourceBranch: 'feature',
        targetBranch: 'main',
        sourceCommitHash: 'sha256:new-source',
        targetBaseCommitHash: 'sha256:target',
        authorId: 'user_2',
      })
    ).rejects.toThrow();
  });

  it('filters before paging and returns exact counts for a large project', async () => {
    const repo = await insertProject(db, testData.project({ name: 'Large PR project' }));
    for (let index = 1; index <= 47; index++) {
      await createPullRequest(db, {
        projectId: repo.projectId,
        title: `Change ${index}`,
        sourceBranch: `feature-${index}`,
        targetBranch: 'main',
        sourceCommitHash: 'sha256:source',
        targetBaseCommitHash: 'sha256:target',
        authorId: 'user_1',
        status: index === 1 ? 'closed' : 'open',
      });
    }
    const first = await listPullRequestPage(db, repo.projectId, { statuses: ['open'], limit: 20 });
    expect(first.items.every((item) => item.checkStates.length === 0)).toBe(true);
    expect(first.items.map((item) => item.number)).toEqual(
      Array.from({ length: 20 }, (_, index) => 47 - index)
    );
    expect(first).toMatchObject({
      nextBefore: 28,
      total: 46,
      stateCounts: { open: 46, merged: 0, closed: 1 },
    });
    const second = await listPullRequestPage(db, repo.projectId, {
      statuses: ['open'],
      before: first.nextBefore!,
      limit: 20,
    });
    expect(second.items.at(0)?.number).toBe(27);
    const exact = await listPullRequestPage(db, repo.projectId, { query: '#1', limit: 20 });
    expect(exact.items.map((item) => item.number)).toEqual([1]);
    const empty = await listPullRequestPage(db, repo.projectId, {
      query: '#1',
      statuses: ['open'],
      limit: 20,
    });
    expect(empty).toMatchObject({ items: [], total: 0, nextBefore: null });
  });

  it('persists readiness checks, activity, and terminal merge metadata', async () => {
    const pullRequest = await createPullRequest(db, {
      projectId,
      title: 'Ready feature',
      sourceBranch: 'ready-feature',
      targetBranch: 'main',
      sourceCommitHash: 'sha256:ready-source',
      targetBaseCommitHash: 'sha256:target',
      authorId: 'user_1',
      authorKind: 'agent',
      authorDelegatorId: 'user_admin',
      status: 'ready',
    });

    await replacePullRequestChecks(db, pullRequest.pullRequestId, [
      {
        kind: 'source_commit',
        status: 'passed',
        title: 'Source commit',
        message: 'Source exists.',
        completedAt: new Date(),
      },
      {
        kind: 'merge_simulation',
        status: 'passed',
        title: 'Merge simulation',
        completedAt: new Date(),
      },
    ]);
    const page = await listPullRequestPage(db, projectId, {
      query: `#${pullRequest.number}`,
      limit: 1,
    });
    expect(page.total).toBe(1);
    expect(page.items[0]?.checkStates).toEqual([
      { kind: 'merge_simulation', status: 'passed' },
      { kind: 'source_commit', status: 'passed' },
    ]);
    await addPullRequestActivity(db, pullRequest.pullRequestId, {
      actorId: 'user_1',
      type: 'created',
      message: 'Pull request created.',
      details: {
        actor: {
          kind: 'agent',
          id: 'agent:api-key:test',
          delegator: { kind: 'human', id: 'user_admin' },
        },
        source_commit_id: 'sha256:ready-source',
        target_commit_id: 'sha256:target',
      },
    });

    expect(await listPullRequestChecks(db, pullRequest.pullRequestId)).toHaveLength(2);
    expect(await listPullRequestActivity(db, pullRequest.pullRequestId)).toMatchObject([
      {
        type: 'created',
        message: 'Pull request created.',
        details: {
          actor: {
            kind: 'agent',
            id: 'agent:api-key:test',
            delegator: { kind: 'human', id: 'user_admin' },
          },
          source_commit_id: 'sha256:ready-source',
          target_commit_id: 'sha256:target',
        },
      },
    ]);
    expect(pullRequest).toMatchObject({
      authorKind: 'agent',
      authorDelegatorId: 'user_admin',
    });

    const mergedAt = new Date();
    const merged = await updatePullRequest(db, pullRequest.pullRequestId, {
      status: 'merged',
      mergeCommitHash: 'sha256:merge',
      mergedAt,
    });
    expect(merged).toMatchObject({
      status: 'merged',
      mergeCommitHash: 'sha256:merge',
      mergedAt,
    });
    expect(
      await findActivePullRequestByBranches(db, projectId, 'ready-feature', 'main')
    ).toBeNull();
  });
});
