import { T3xApiError } from '@t3x-dev/api-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { api } = vi.hoisted(() => ({
  api: {
    resolveRepository: vi.fn(),
    getCredentialContext: vi.fn(),
    decideTransition: vi.fn(),
    commitTransition: vi.fn(),
    listPullRequests: vi.fn(),
    listBranches: vi.fn(),
    createBranch: vi.fn(),
    getLatestReviewSnapshot: vi.fn(),
    getReviewSnapshot: vi.fn(),
    open: vi.fn(),
    read: vi.fn(),
    publish: vi.fn(),
    reconcile: vi.fn(),
    prepareReview: vi.fn(),
  },
}));

vi.mock('../backend.js', () => ({
  getApiClient: () => ({
    resolveRepository: api.resolveRepository,
    getCredentialContext: api.getCredentialContext,
    decideTransition: api.decideTransition,
    commitTransition: api.commitTransition,
    listPullRequests: api.listPullRequests,
    createBranch: api.createBranch,
    workspaces: {
      open: api.open,
      getLatestReviewSnapshot: api.getLatestReviewSnapshot,
      getReviewSnapshot: api.getReviewSnapshot,
      authoring: {
        read: api.read,
        publish: api.publish,
        reconcile: api.reconcile,
        prepareReview: api.prepareReview,
      },
    },
  }),
}));
vi.mock('../tools/repository-location.js', async (original) => ({
  ...(await original<typeof import('../tools/repository-location.js')>()),
  findApiBranch: api.listBranches,
  repositoryBranch: vi.fn(),
}));

import { changeLine } from '../tools/change-line.js';
import { proposeChangeHandler } from '../tools/propose-change.js';

const head = `sha256:${'a'.repeat(64)}`;
const operations = [{ set: { path: 'trip/budget', value: 3900 } }];
const input = {
  repository: 'dana/japan',
  request_id: 'budget-1',
  operations,
  quote: "Let's go with 3,900.",
};
const card = { nodeId: 'n', path: 'trip/budget', before: 3200, after: 3900 };
const clean = {
  workspaceRevision: 4,
  compositionRevision: 1,
  basis: { refHead: head },
  synchronization: { required: false, currentRefHead: head },
  hasChanges: false,
  actions: [] as unknown[],
  nextBeforeSequence: null as number | null,
  netDiff: [] as unknown[],
};
const own = { actionId: 'propose:budget-1', channel: 'mcp', operations };
const edited = {
  ...clean,
  workspaceRevision: 5,
  compositionRevision: 2,
  hasChanges: true,
  actions: [own],
  netDiff: [card],
};
const manual = { actionId: 'typed', channel: 'manual', operations: [] };
const review = {
  snapshot_id: 'rvs_1',
  snapshot_digest: 'snapshot',
  transition_id: 't-1',
  review_digest: 'review',
  review_path: '/dana/japan/reviews/3',
  review_url: 'https://t3x.example.test/dana/japan/reviews/3',
};

async function run(args: Record<string, unknown> = {}) {
  const result = await proposeChangeHandler({ ...input, ...args });
  return { isError: result.isError, ...JSON.parse(result.content[0]!.text) };
}

beforeEach(() => {
  vi.resetAllMocks();
  api.resolveRepository.mockResolvedValue({ project_id: 'p-1' });
  api.getCredentialContext.mockResolvedValue({});
  api.listBranches.mockResolvedValue({ name: 'main', head_commit_hash: head });
  api.open.mockResolvedValue({ workspace_id: 'w-1' });
  api.read.mockResolvedValueOnce(clean).mockResolvedValue(edited);
  api.publish.mockResolvedValue({ kind: 'published' });
  api.prepareReview.mockResolvedValue({
    view: {
      transition_id: 't-1',
      precondition: { policy_digest: 'policy', review_digest: 'review', ref_name: 'main' },
      transition: { checks: { validation: { runs: [] } } },
    },
  });
  api.getLatestReviewSnapshot.mockResolvedValue(review);
  api.getReviewSnapshot.mockResolvedValue(review);
});

describe('t3x_propose_change', () => {
  it('commits to its own branch by itself, and never to main', async () => {
    api.getCredentialContext.mockResolvedValue({ commits_on_branches: true });
    await expect(run()).resolves.toMatchObject({ error: { code: 'NEW_BRANCH_REQUIRED' } });
    expect(api.publish).not.toHaveBeenCalled();

    api.listBranches.mockResolvedValue({ name: 'hotels', head_commit_hash: head });
    api.decideTransition.mockResolvedValue({ decision_digest: 'decision' });
    api.commitTransition.mockResolvedValue({ commit_digest: 'commit' });
    api.listPullRequests.mockResolvedValue({ pull_requests: [] });
    const result = await run({ ref: 'hotels' });
    expect(result).toMatchObject({ status: 'committed', branch: 'hotels', commit: 'commit' });
    expect(result.next_step).toContain('Can I open a pull request?');
  });

  it('hands the change to a person when it may not commit', async () => {
    api.getCredentialContext.mockResolvedValue({ commits_on_branches: true });
    api.listBranches.mockResolvedValue({ name: 'hotels', head_commit_hash: head });
    api.decideTransition.mockRejectedValue(new T3xApiError('FORBIDDEN', 'Not yours.', 403));
    await expect(run({ ref: 'hotels' })).resolves.toMatchObject({
      status: 'needs_decision',
      not_committed_because: 'Not yours.',
    });
  });

  it('names a failed check and lets the app correct it', async () => {
    api.getCredentialContext.mockResolvedValue({ commits_on_branches: true });
    api.listBranches.mockResolvedValue({ name: 'hotels', head_commit_hash: head });
    api.decideTransition.mockRejectedValue(new T3xApiError('CONFLICT', 'Not permitted.', 409));
    const problem = { path: 'trip/rail_pass', message: 'Expected true or false' };
    api.prepareReview.mockResolvedValue({
      view: {
        transition_id: 't-1',
        precondition: { policy_digest: 'policy', review_digest: 'review', ref_name: 'hotels' },
        transition: {
          checks: {
            validation: {
              runs: [{ predicate: { outcome: 'failed', errors: [problem], gaps: [] } }],
            },
          },
        },
      },
    });
    const result = await run({ ref: 'hotels' });
    expect(result).toMatchObject({
      status: 'check_failed',
      failed_checks: [{ check: 'Schema', ...problem }],
    });
    expect(result.next_step).toContain('ref hotels, a new request_id');
    expect(result).not.toHaveProperty('commit');
  });

  it('tells about rules that only warn, and commits', async () => {
    api.getCredentialContext.mockResolvedValue({ commits_on_branches: true });
    api.listBranches.mockResolvedValue({ name: 'hotels', head_commit_hash: head });
    api.decideTransition.mockResolvedValue({ decision_digest: 'decision' });
    api.commitTransition.mockResolvedValue({ commit_digest: 'commit' });
    api.listPullRequests.mockResolvedValue({ pull_requests: [] });
    const warning = { path: 'trip/goal', message: 'goal must have at most 4 words.' };
    const extra = { code: 'UNDECLARED_FIELD', path: 'trip/note', message: 'note is not named.' };
    const predicate = {
      outcome: 'passed',
      errors: [],
      gaps: [],
      warnings: [{ code: 'INVALID_LENGTH', ...warning }, extra],
    };
    api.prepareReview.mockResolvedValue({
      view: {
        transition_id: 't-1',
        precondition: { policy_digest: 'policy', review_digest: 'review', ref_name: 'hotels' },
        transition: { checks: { validation: { runs: [{ predicate }] } } },
      },
    });
    await expect(run({ ref: 'hotels' })).resolves.toMatchObject({
      status: 'committed',
      warnings: [warning],
    });
  });

  it('names the comment that the change answers', async () => {
    const comment = { id: 'pract_1', pull_request_number: 3 };
    await run({ comment });
    expect(api.publish.mock.calls[0]?.[2].source).toEqual({ quote: input.quote, comment });
  });

  it('names the file or web page that the value comes from, and only one of them', async () => {
    const file = { material_id: 'mat_1', page: 2 };
    await run({ file });
    expect(api.publish.mock.calls[0]?.[2].source).toEqual({ quote: input.quote, file });
    const url = 'https://example.com/prices';
    api.read.mockResolvedValueOnce(clean);
    await run({ url });
    expect(api.publish.mock.calls[1]?.[2].source).toEqual({ quote: input.quote, url });
    expect((await run({ file, url })).error.message).toContain('only one of');
    expect(api.publish).toHaveBeenCalledTimes(2);
  });

  it('saves one change with the exact revisions and returns lines and the Review link', async () => {
    const result = await run({ why: 'Hotels cost more' });
    expect(api.publish).toHaveBeenCalledWith('p-1', 'w-1', {
      request_id: 'propose:budget-1',
      expected_workspace_revision: 4,
      expected_revision: 1,
      expected_ref_head: head,
      operations,
      source: { quote: input.quote },
      reason: 'Hotels cost more',
    });
    expect(api.prepareReview).toHaveBeenCalledWith('p-1', 'w-1', {
      request_id: expect.stringMatching(/^propose:budget-1:review:[0-9a-f]{32}$/),
      expected_workspace_revision: 5,
      expected_revision: 2,
      expected_ref_head: head,
      reason: 'Hotels cost more',
    });
    expect(result).toMatchObject({
      status: 'needs_decision',
      review_page: review.review_url,
      changes: ['~ trip/budget: 3200 → 3900'],
      checks: { validation: { runs: [] } },
    });
    expect(result.includes_earlier_changes).toBeUndefined();
  });

  it('always names the branch, and starts one from main when asked', async () => {
    expect(await run()).toMatchObject({
      branch: 'main',
      next_step: expect.stringContaining('on the branch main'),
    });
    api.createBranch.mockImplementation(async ({ name, description }) => ({
      name,
      description,
      head_commit_hash: head,
    }));
    api.read.mockReset().mockResolvedValueOnce(clean).mockResolvedValue(edited);
    const result = await run({ new_branch: 'spring-trip' });
    expect(api.createBranch).toHaveBeenCalledExactlyOnceWith({
      project_id: 'p-1',
      name: 'spring-trip',
      parent_branch: 'main',
      description: expect.stringContaining('request'),
    });
    expect(api.open).toHaveBeenLastCalledWith(
      'p-1',
      expect.objectContaining({ ref: 'spring-trip', expected_head: head })
    );
    expect(result).toMatchObject({ branch: 'spring-trip', started_from: 'main' });
  });

  it("never goes on with somebody else's branch of the same name", async () => {
    for (const answer of [
      () => Promise.resolve({ name: 'trip', description: null, head_commit_hash: head }),
      () => Promise.reject(new T3xApiError('CONFLICT', 'another parent', 409)),
    ]) {
      api.createBranch.mockImplementation(answer);
      const { error } = await run({ new_branch: 'trip' });
      expect(error.code).toBe('BRANCH_EXISTS');
      expect(error.message).toContain('send ref trip');
    }
    expect(api.open).not.toHaveBeenCalled();
    expect(api.publish).not.toHaveBeenCalled();
  });

  it('starts no branch from a repository without commits', async () => {
    api.listBranches.mockResolvedValue({ name: 'main', head_commit_hash: null });
    const { error } = await run({ new_branch: 'trip' });
    expect(error.code).toBe('NO_COMMITS');
    expect(error.message).toContain('send ref main');
    expect(api.createBranch).not.toHaveBeenCalled();
  });

  it('does not need a reason', async () => {
    expect((await run()).status).toBe('needs_decision');
    expect(api.publish.mock.calls[0]![2]).not.toHaveProperty('reason');
  });

  it('continues to the Review when a retry finds its own saved change', async () => {
    const operationsWithObject = [{ set: { path: 'trip/hotel', value: { name: 'A', nights: 2 } } }];
    const stored = [{ set: { value: { nights: 2, name: 'A' }, path: 'trip/hotel' } }];
    api.read.mockReset().mockResolvedValue({
      ...edited,
      actions: [{ ...own, operations: stored }],
    });
    expect((await run({ operations: operationsWithObject })).status).toBe('needs_decision');
    expect(api.publish).not.toHaveBeenCalled();
  });

  it('keeps the Review id for a retry, and never shares it with another branch', async () => {
    const reviewId = async (workspace_id: string) => {
      api.open.mockResolvedValue({ workspace_id });
      api.read.mockReset().mockResolvedValue(edited);
      await run();
      return api.prepareReview.mock.lastCall?.[2].request_id;
    };
    const first = await reviewId('w-1');
    expect(await reviewId('w-1')).toBe(first);
    expect(await reviewId('w-2')).not.toBe(first);
  });

  it('refuses a request_id that already saved something else', async () => {
    api.read.mockReset().mockResolvedValue(edited);
    const result = await run({ operations: [{ unset: { path: 'trip/budget' } }] });
    expect(result.error.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(api.publish).not.toHaveBeenCalled();
  });

  it('lets the server compare a retry with edits that it placed at other paths', async () => {
    const placed = [{ set: { path: 'content/trees/[key=trip]/slots/budget', value: 3900 } }];
    const saved = {
      ...own,
      operations: placed,
      beforeRevision: 1,
      precondition: { workspaceRevision: 4, refHead: head },
    };
    const writtenChanges = [{ path: 'trip/budget', before: 3200, after: 3900 }];
    api.read.mockReset().mockResolvedValue({ ...edited, actions: [saved], writtenChanges });
    api.publish.mockResolvedValue({ kind: 'reused' });
    const result = await run();
    expect(result).toMatchObject({
      status: 'needs_decision',
      changes: ['~ trip/budget: 3200 → 3900'],
    });
    expect(api.publish).toHaveBeenCalledExactlyOnceWith('p-1', 'w-1', {
      request_id: 'propose:budget-1',
      expected_workspace_revision: 4,
      expected_revision: 1,
      expected_ref_head: head,
      operations,
      source: { quote: input.quote },
    });

    api.publish.mockRejectedValue(new T3xApiError('DRAFT_CONFLICT', 'different', 409));
    expect((await run()).error.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it("asks before it puts a person's own edits in the Review, on any page of activity", async () => {
    const firstPage = { ...edited, actions: [], nextBeforeSequence: 7 };
    api.read
      .mockReset()
      .mockImplementation(async (_project, _workspace, query) =>
        query?.before_sequence === 7 ? { ...edited, actions: [manual] } : firstPage
      );
    const refused = await run();
    expect(refused.error.code).toBe('DRAFT_HAS_OTHER_EDITS');
    expect(api.publish).not.toHaveBeenCalled();

    const agreed = await run({ include_existing_edits: true });
    expect(agreed).toMatchObject({ status: 'needs_decision', includes_earlier_changes: true });
  });

  it('adds to earlier app proposals and says so', async () => {
    api.read.mockReset().mockResolvedValue({
      ...edited,
      actions: [{ ...own, actionId: 'propose:other' }],
    });
    expect(await run()).toMatchObject({ includes_earlier_changes: true });
  });

  it('moves an unchanged Draft to the new head, but never one that holds edits', async () => {
    const synchronization = { required: true, currentRefHead: head };
    api.read
      .mockReset()
      .mockResolvedValueOnce({ ...clean, synchronization })
      .mockResolvedValueOnce({ ...clean, workspaceRevision: 5 })
      .mockResolvedValue(edited);
    expect((await run()).status).toBe('needs_decision');
    expect(api.reconcile).toHaveBeenCalledWith('p-1', 'w-1', {
      request_id: 'propose:budget-1:sync:4',
      expected_workspace_revision: 4,
      expected_ref_head: head,
    });

    vi.clearAllMocks();
    api.read.mockReset().mockResolvedValue({ ...edited, actions: [], synchronization });
    expect((await run()).error.code).toBe('DRAFT_BEHIND_BRANCH');
    expect(api.reconcile).not.toHaveBeenCalled();
    expect(api.publish).not.toHaveBeenCalled();
  });

  it('works in a repository without a Schema', async () => {
    const unbound = { currentSchema: { status: 'unbound' } };
    api.read.mockReset();
    api.read
      .mockResolvedValueOnce({ ...clean, ...unbound })
      .mockResolvedValue({ ...edited, ...unbound });
    expect((await run()).status).toBe('needs_decision');
    expect(api.publish).toHaveBeenCalledOnce();
  });

  it('makes no Review when nothing changes', async () => {
    api.publish.mockResolvedValue({ kind: 'no_change' });
    expect((await run()).status).toBe('no_change');
    expect(api.prepareReview).not.toHaveBeenCalled();
  });

  it('says that the change is saved when only the Review fails', async () => {
    api.prepareReview.mockRejectedValue(
      new T3xApiError('INVALID_REQUEST', 'A schema is required.', 400)
    );
    const { error } = await run();
    expect(error.code).toBe('INVALID_REQUEST');
    expect(error.message).toContain('saved in the private Draft');
    expect(error.message).toContain('A schema is required.');
  });

  it.each([
    [{ repository: 'japan' }],
    [{ repository: 'dana/..' }],
    [{ request_id: 'x'.repeat(151) }],
    [{ operations: [] }],
    [{ quote: ' ' }],
    [{ why: '' }],
    [{ new_branch: ' ' }],
  ])('refuses %j before any request', async (args) => {
    expect((await run(args)).error.code).toBe('INVALID_ARGUMENT');
    expect(api.resolveRepository).not.toHaveBeenCalled();
  });
});

describe('changeLine', () => {
  it('uses the three signs of the web app', () => {
    const at = { nodeId: 'n', path: 'trip/rail' };
    expect(changeLine({ ...at, after: 'JR Pass' })).toBe('+ trip/rail: JR Pass');
    expect(changeLine({ ...at, before: 'JR Pass' })).toBe('- trip/rail: JR Pass');
    expect(changeLine({ ...at, before: null, after: false })).toBe('~ trip/rail: null → false');
    expect(changeLine({ ...at, after: 'a\n'.repeat(400) }).length).toBeLessThan(180);
  });
});
