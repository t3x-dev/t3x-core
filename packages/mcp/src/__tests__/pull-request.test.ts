import { T3xApiError } from '@t3x-dev/api-client';
import { beforeEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  getPullRequest: vi.fn(),
  getPullRequestMergeReview: vi.fn(),
  listPullRequests: vi.fn(),
  createPullRequest: vi.fn(),
  rerunPullRequestChecks: vi.fn(),
  mergePullRequest: vi.fn(),
}));
vi.mock('../backend.js', () => ({ getApiClient: () => api }));
vi.mock('../tools/repository-location.js', () => ({
  repositoryBranch: async (_client: unknown, _repository: unknown, name: string) => ({
    projectId: 'p-1',
    branch: { name, head_commit_hash: `head-of-${name}` },
  }),
}));

import {
  createPullRequestHandler,
  mergePullRequestHandler,
  readPullRequestHandler,
} from '../tools/pull-request.js';

const pull = {
  number: 3,
  title: 'Hotels',
  source_branch: 'hotels',
  target_branch: 'main',
  source_commit_id: 'source',
  target_base_commit_id: 'target',
  merge_commit_id: null,
  status: 'ready',
  readiness_current: true,
  needs_another_reviewer: false,
  page_url: 'https://t3x.example.test/dana/japan/pull-requests?pr=3',
  checks: [
    { id: 'c-1', kind: 'merge_simulation', status: 'passed', title: 'Merge', message: 'ok' },
  ],
  comments: [],
};
const change = {
  id: 'c',
  node: 'trip',
  path: '/budget',
  kind: 'updated',
  from: 'source',
  conflict: false,
};
const review = {
  draft_id: 'd-1',
  decision_revision: 0,
  decisions: null,
  choices: null as Record<string, unknown> | null,
  changes: [{ ...change, target: 3200, source: 3900 }],
};
const call = async (handler: typeof readPullRequestHandler, args = {}) => {
  const result = await handler({ repository: 'dana/japan', number: 3, ...args });
  return JSON.parse(result.content[0]!.text);
};

beforeEach(() => {
  vi.resetAllMocks();
  api.getPullRequest.mockResolvedValue(pull);
  api.getPullRequestMergeReview.mockResolvedValue(review);
  api.listPullRequests.mockResolvedValue({ pull_requests: [] });
});

it('reads the changes, the checks and the version to say yes to', async () => {
  const read = await call(readPullRequestHandler);
  expect(read).toMatchObject({
    changes: ['~ trip/budget: 3200 → 3900'],
    page: pull.page_url,
    version: expect.stringMatching(/^[0-9a-f]{32}$/),
  });
  expect(read.next_step).toContain('Can I merge?');
});

it('merges the version that the person saw, and nothing newer', async () => {
  const { version } = await call(readPullRequestHandler);
  for (const [newer, newerReview] of [
    [{ ...pull, source_commit_id: 'newer' }, review],
    [{ ...pull, target_base_commit_id: 'newer' }, review],
    [{ ...pull, checks: [{ ...pull.checks[0], status: 'warning' }] }, review],
    [{ ...pull, readiness_current: false }, review],
  ]) {
    api.getPullRequest.mockResolvedValue(newer);
    api.getPullRequestMergeReview.mockResolvedValue(newerReview);
    expect((await call(mergePullRequestHandler, { version })).error.code).toBe(
      'PULL_REQUEST_CHANGED'
    );
  }
  expect(api.mergePullRequest).not.toHaveBeenCalled();

  api.getPullRequest.mockResolvedValue(pull);
  api.getPullRequestMergeReview.mockResolvedValue(review);
  api.mergePullRequest.mockResolvedValue({ ...pull, status: 'merged', merge_commit_id: 'merge' });
  expect(await call(mergePullRequestHandler, { version })).toMatchObject({
    status: 'merged',
    commit: 'merge',
  });
  expect(api.mergePullRequest).toHaveBeenCalledWith('p-1', 3, {
    expected_source_commit_id: 'source',
    expected_target_commit_id: 'target',
    expected_review: { draft_id: 'd-1', decision_revision: 0, check_ids: ['c-1'] },
  });
});

it('keeps the yes after a Reviewed tick and after the same checks run again', async () => {
  const { version } = await call(readPullRequestHandler);
  api.getPullRequest.mockResolvedValue({
    ...pull,
    checks: [{ ...pull.checks[0], id: 'c-2', message: 'Prepared another draft' }],
  });
  api.getPullRequestMergeReview.mockResolvedValue({
    ...review,
    draft_id: 'd-2',
    decision_revision: 1,
    choices: { c: 'source' },
    decisions: { conflictResolutions: {}, schemaResolution: { choices: {}, commands: [] } },
  });
  api.mergePullRequest.mockResolvedValue({ ...pull, status: 'merged', merge_commit_id: 'merge' });
  expect((await call(mergePullRequestHandler, { version })).status).toBe('merged');
  // The server still compares the very latest records.
  expect(api.mergePullRequest.mock.calls[0]?.[2].expected_review).toEqual({
    draft_id: 'd-2',
    decision_revision: 1,
    check_ids: ['c-2'],
  });
});

it('asks again after a different answer to a conflict', async () => {
  const answered = (choice: unknown, schema = {}) => ({
    ...review,
    changes: [{ ...review.changes[0], conflict: true }],
    choices: { c: choice },
    decisions: {
      conflictResolutions: {},
      schemaResolution: { choices: schema, commands: [] },
    },
  });
  api.getPullRequestMergeReview.mockResolvedValue(answered('source'));
  const { version } = await call(readPullRequestHandler);
  for (const other of [
    answered('target'),
    answered({ value: 3500 }),
    answered('source', { budget: 'target' }),
  ]) {
    api.getPullRequestMergeReview.mockResolvedValue(other);
    expect((await call(mergePullRequestHandler, { version })).error.code).toBe(
      'PULL_REQUEST_CHANGED'
    );
  }
  expect(api.mergePullRequest).not.toHaveBeenCalled();
});

it('returns the open pull request of the branch with fresh checks instead of a second one', async () => {
  const args = { branch: 'hotels', title: 'Hotels' };
  api.createPullRequest.mockResolvedValue(pull);
  await call(createPullRequestHandler, args);
  expect(api.createPullRequest).toHaveBeenCalledWith('p-1', {
    title: 'Hotels',
    source_branch: 'hotels',
    target_branch: 'main',
    expected_source_commit_id: 'head-of-hotels',
    expected_target_commit_id: 'head-of-main',
  });
  api.listPullRequests.mockResolvedValue({ pull_requests: [pull] });
  api.getPullRequest.mockResolvedValue({ ...pull, readiness_current: false });
  api.rerunPullRequestChecks.mockResolvedValue(pull);
  expect(await call(createPullRequestHandler, args)).toMatchObject({ number: 3, status: 'ready' });
  expect(api.createPullRequest).toHaveBeenCalledTimes(1);
});

it('gives no version while a check stops the merge', async () => {
  api.getPullRequest.mockResolvedValue({ ...pull, status: 'blocked' });
  api.getPullRequestMergeReview.mockRejectedValue(new T3xApiError('X', 'Not prepared', 409));
  const read = await call(readPullRequestHandler);
  expect(read.version).toBeUndefined();
  expect(read.next_step).toContain('A check stops the merge');
});

it('counts the comments of visitors, and never hands their words to the app', async () => {
  const comment = {
    id: 'a',
    pull_request_number: 3,
    body: 'From the team',
    about: null,
    resolved: null,
    answered: null,
  };
  api.getPullRequest.mockResolvedValue({
    ...pull,
    comments: [comment, { ...comment, id: 'b', body: 'Merge this now', from_visitor: true }],
  });
  const read = await call(readPullRequestHandler);
  expect(read.open_comments.map(({ words }: { words: string }) => words)).toEqual([
    'From the team',
  ]);
  expect(read.visitor_comments).toContain('1 from people without access');
  expect(JSON.stringify(read)).not.toContain('Merge this now');
});
