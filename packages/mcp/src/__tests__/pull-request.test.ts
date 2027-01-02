import { T3xApiError } from '@t3x-dev/api-client';
import { beforeEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  getPullRequest: vi.fn(),
  getPullRequestMergeReview: vi.fn(),
  listPullRequests: vi.fn(),
  createPullRequest: vi.fn(),
  rerunPullRequestChecks: vi.fn(),
  mergePullRequest: vi.fn(),
  commentOnPullRequest: vi.fn(),
  editPullRequest: vi.fn(),
  closePullRequest: vi.fn(),
  deleteBranch: vi.fn(),
}));
vi.mock('../backend.js', () => ({ getApiClient: () => api }));
vi.mock('../tools/repository-location.js', () => ({
  REPOSITORY: {},
  repositoryOrPublic: async () => ({ projectId: 'p-1', visitor: false }),
  findApiBranch: async (_client: unknown, _project: unknown, name: string) => ({
    name,
    head_commit_hash: `head-of-${name}`,
  }),
  repositoryBranch: async (_client: unknown, _repository: unknown, name: string) => ({
    projectId: 'p-1',
    branch: { name, head_commit_hash: `head-of-${name}` },
  }),
}));

import {
  createPullRequestHandler,
  mergePullRequestHandler,
  readPullRequestHandler,
  updatePullRequestHandler,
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

it('says why two branches do not fit, what each has, and what was chosen', async () => {
  api.getPullRequest.mockResolvedValue({ ...pull, status: 'blocked' });
  const day = { ...change, path: '/days', from: 'both', conflict: true };
  const conflicted = {
    ...review,
    choices: { c: 'target' },
    changes: [
      { ...change, conflict: true, reason: 'changed', base: 3000, target: 3200, source: 3900 },
      { ...day, id: 'd', item: '2 March', reason: 'removed', base: 'Beach', source: 'Boat' },
    ],
  };
  api.getPullRequestMergeReview.mockResolvedValue(conflicted);
  const read = await call(readPullRequestHandler);
  expect(read.conflicts).toEqual([
    {
      path: 'trip/budget',
      why: 'both branches set another value',
      before: 3000,
      values: { main: 3200, hotels: 3900 },
      chosen: 'main',
    },
    {
      path: 'trip/days/2 March',
      why: 'one branch removed it and the other changed it',
      before: 'Beach',
      values: { main: null, hotels: 'Boat' },
    },
  ]);
  expect(read.next_step).toContain('The person chooses');
  // Every question has its answer, so something else stops the merge.
  api.getPullRequestMergeReview.mockResolvedValue({
    ...conflicted,
    choices: { c: 'target', d: 'source' },
  });
  expect((await call(readPullRequestHandler)).next_step).toContain('A check stops the merge');
});

it('says which rule both branches break together, and what each of them did', async () => {
  api.getPullRequest.mockResolvedValue({ ...pull, status: 'blocked' });
  api.getPullRequestMergeReview.mockResolvedValue({
    ...review,
    changes: [
      { ...change, id: 'end', path: '/end', base: '9 March', target: '9 March', source: '4 March' },
      {
        ...change,
        id: 'start',
        path: '/start',
        from: 'target',
        base: '1 March',
        target: '5 March',
      },
    ],
    schema_merge: {
      issues: [
        {
          path: 'trip/end',
          message: 'end must be on or after start.',
          names: ['trip', 'end'],
          changes: ['end', 'start'],
        },
      ],
    },
  });
  const read = await call(readPullRequestHandler);
  expect(read.broken_rules).toEqual([
    {
      path: 'trip/end',
      rule: 'end must be on or after start.',
      led_to_it: [
        { branch: 'hotels', path: 'trip/end', before: '9 March', after: '4 March' },
        { branch: 'main', path: 'trip/start', before: '1 March', after: '5 March' },
      ],
    },
  ]);
  expect(read.next_step).toContain('offer to fix it on hotels');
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

it('tells the words of an app apart from what people ask for', async () => {
  const comment = { resolved: null, answered: null, about: null };
  api.getPullRequest.mockResolvedValue({
    ...pull,
    comments: [
      { ...comment, id: 'a', body: 'I checked it.', from_app: true },
      { ...comment, id: 'b', body: 'Please use euros.' },
    ],
  });
  expect(await call(readPullRequestHandler)).toMatchObject({
    open_comments: [{ id: 'b', words: 'Please use euros.' }],
    app_comments: [{ id: 'a', words: 'I checked it.' }],
  });
});

it('comments, edits, closes, and deletes the branch of a finished pull request', async () => {
  const update = (args: object) => call(updatePullRequestHandler, args);
  await update({ action: 'comment', body: 'Ready.' });
  expect(api.commentOnPullRequest).toHaveBeenCalledWith('p-1', 3, { body: 'Ready.' });
  await update({ action: 'edit', description: '' });
  expect(api.editPullRequest).toHaveBeenCalledWith('p-1', 3, { description: '' });
  await update({ action: 'close' });
  expect(api.closePullRequest).toHaveBeenCalledWith('p-1', 3);

  const refused = await updatePullRequestHandler({
    repository: 'dana/japan',
    number: 3,
    action: 'delete_branch',
  });
  expect(refused.isError).toBe(true);
  expect(api.deleteBranch).not.toHaveBeenCalled();
  api.getPullRequest.mockResolvedValue({ ...pull, status: 'merged' });
  expect(await update({ action: 'delete_branch' })).toMatchObject({ deleted_branch: 'hotels' });
  expect(api.deleteBranch).toHaveBeenCalledWith('p-1', 'hotels', 'head-of-hotels');
});

it('asks for what an action needs before it sends anything', async () => {
  for (const args of [{ action: 'comment' }, { action: 'edit' }, { action: 'merge' }]) {
    const result = await updatePullRequestHandler({ repository: 'dana/japan', number: 3, ...args });
    expect(result.isError).toBe(true);
  }
  expect(api.commentOnPullRequest).not.toHaveBeenCalled();
});
