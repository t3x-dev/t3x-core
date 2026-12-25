// @vitest-environment jsdom

import type {
  WorkspaceFullSchemaReview,
  WorkspaceTransitionReviewSnapshotEnvelope,
} from '@t3x-dev/api-client';
import { waitFor } from '@testing-library/react';
import { act, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CheckRecord } from '@/domain/project/checks';
import { useWorkspaceReviewSnapshot } from '@/hooks/workspaces/useWorkspaceReviewSnapshot';
import { ApiError } from '@/infrastructure/core';
import { invalidateSessionReads, setSessionUser } from '@/infrastructure/session';
import { fetchProjectCheck } from '@/queries/checks';
import {
  decideWorkspaceTransition,
  fetchLatestWorkspaceTransitionReviewSnapshot,
  fetchWorkspaceTransitionReviewSnapshot,
} from '@/queries/workspaces';
import { deferred } from '../deferred';
import { cleanupRoots, renderHook } from '../renderHook';

const session = vi.hoisted(() => vi.fn());
vi.mock('@/infrastructure/auth', () => ({ getExploreSession: session }));
vi.mock('@/queries/checks', () => ({ fetchProjectCheck: vi.fn() }));
vi.mock('@/queries/workspaces', () => ({
  decideWorkspaceTransition: vi.fn(),
  fetchLatestWorkspaceTransitionReviewSnapshot: vi.fn(),
  fetchWorkspaceTransitionReviewSnapshot: vi.fn(),
}));

beforeEach(() => {
  vi.resetAllMocks();
  session.mockResolvedValue({ viewer: 'member', scope: 'local' });
  window.sessionStorage.clear();
  vi.mocked(fetchLatestWorkspaceTransitionReviewSnapshot).mockImplementation(
    async () => await vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mock.results.at(-1)?.value
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanupRoots();
});

describe('useWorkspaceReviewSnapshot', () => {
  it('blocks accepting and overriding an empty snapshot but keeps rejection auditable', async () => {
    const loaded = snapshotEnvelope('reviewing');
    const schema = { status: 'unbound' as const, schemaHash: null, definition: null, bindings: [] };
    vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockResolvedValue({
      ...loaded,
      schema_review: {
        schema: 't3x.application/workspace-schema-review/v1',
        base: schema,
        draft: schema,
        baseContent: {},
        draftContent: {},
        actionCount: 2,
        changes: [],
      },
    });
    vi.mocked(decideWorkspaceTransition).mockClear();
    vi.mocked(decideWorkspaceTransition).mockRejectedValue(new Error('rejection reached server'));
    const { result } = renderHook(() =>
      useWorkspaceReviewSnapshot('proj_1', 'workspace_prd_handoff', loaded.snapshot_id)
    );
    await waitFor(() => expect(result.current.state.loading).toBe(false));
    await act(async () => {
      await result.current.decide('accepted');
    });
    await act(async () => {
      await result.current.decide('overridden', 'still empty');
    });
    expect(result.current.state.error).toContain('No changes to commit');
    expect(decideWorkspaceTransition).not.toHaveBeenCalled();
    await act(async () => {
      await result.current.decide('rejected');
    });
    expect(decideWorkspaceTransition).toHaveBeenCalledWith(
      'proj_1',
      'workspace_prd_handoff',
      expect.objectContaining({ outcome: 'rejected' })
    );
  });
  it('loads one immutable Workspace ReviewSnapshot with abortable transport', async () => {
    vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockResolvedValue(
      snapshotEnvelope('reviewing')
    );

    const { result } = renderHook(() =>
      useWorkspaceReviewSnapshot(
        'proj_1',
        'workspace_prd_handoff',
        'rvs_88888888888888888888888888888888'
      )
    );

    await waitFor(() => expect(result.current.state.loading).toBe(false));

    expect(fetchWorkspaceTransitionReviewSnapshot).toHaveBeenCalledWith(
      'proj_1',
      'workspace_prd_handoff',
      'rvs_88888888888888888888888888888888',
      expect.any(AbortSignal)
    );
    expect(result.current.state.data?.change_projection.title).toBe('Reduce device log volume');
    expect(result.current.state.loading).toBe(false);
  });

  it('decides from the immutable snapshot without replaying Workspace content in Web', async () => {
    const loaded: WorkspaceTransitionReviewSnapshotEnvelope = snapshotEnvelope('reviewing');
    const schemaReview: WorkspaceFullSchemaReview = {
      schema: 't3x.application/workspace-schema-review/v1',
      base: { status: 'unbound', schemaHash: null, definition: null, bindings: [] },
      draft: {
        status: 'bound',
        schemaHash: `sha256:${'a'.repeat(64)}`,
        definition: { nodes: {} },
        bindings: [],
      },
      changes: [],
      actionCount: 2,
      baseContent: {},
      draftContent: { title: 'Frozen Draft' },
    };
    vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockResolvedValue({
      ...loaded,
      schema_review: schemaReview,
    });
    vi.mocked(decideWorkspaceTransition).mockResolvedValue({
      ...decisionEnvelope('committed'),
      workspace: {
        id: loaded.workspace_id,
        projectId: loaded.project_id,
        targetBranch: loaded.snapshot.review.precondition.refName,
      },
    } as never);
    const commitCreated = vi.fn();
    window.addEventListener('t3x:commit-created', commitCreated);
    const { result } = renderHook(() =>
      useWorkspaceReviewSnapshot(
        'proj_1',
        'workspace_prd_handoff',
        'rvs_88888888888888888888888888888888'
      )
    );

    await waitFor(() => expect(result.current.state.loading).toBe(false));
    await act(async () => {
      await result.current.decide('accepted');
    });

    expect(decideWorkspaceTransition).toHaveBeenCalledWith('proj_1', 'workspace_prd_handoff', {
      transitionId: `trn_${'1'.repeat(32)}`,
      outcome: 'accepted',
      precondition: {
        workspace_revision: 7,
        ref_head: null,
        effect_digest: `sha256:${'a'.repeat(64)}`,
        proposal_digest: `sha256:${'b'.repeat(64)}`,
        statement_digests: [`sha256:${'c'.repeat(64)}`],
        policy_digest: `sha256:${'d'.repeat(64)}`,
      },
    });
    expect(result.current.state.data?.change_projection.status).toBe('reviewing');
    expect(result.current.state.laterResult?.change_projection.status).toBe('committed');
    expect(result.current.state.data?.schema_review).toEqual(schemaReview);
    expect(commitCreated).toHaveBeenCalledOnce();
    window.removeEventListener('t3x:commit-created', commitCreated);
  });

  it.each([
    'accepted',
    'rejected',
    'overridden',
  ] as const)('preserves fixed facts and blocks a second Decision after a recorded %s', async (outcome) => {
    const fixed = snapshotEnvelope('reviewing');
    const recorded = { outcome, decision_digest: `sha256:${'1'.repeat(64)}` };
    vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockResolvedValue(fixed);
    vi.mocked(fetchLatestWorkspaceTransitionReviewSnapshot).mockResolvedValue({
      ...fixed,
      recorded_outcome: recorded,
    });
    const { result } = renderHook(() =>
      useWorkspaceReviewSnapshot(fixed.project_id, fixed.workspace_id, fixed.snapshot_id)
    );
    await waitFor(() => expect(result.current.state.loading).toBe(false));
    expect(result.current.state.data?.recorded_outcome).toEqual(recorded);
    expect(result.current.state.data?.snapshot).toEqual(fixed.snapshot);
    await act(() => result.current.decide('accepted'));
    expect(decideWorkspaceTransition).not.toHaveBeenCalled();
  });
  it.each([
    'offline',
    'different subject',
  ])('retains a newly confirmed pinned commit when the latest read is %s', async (failure) => {
    const pinned = snapshotEnvelope('reviewing');
    const later = snapshotEnvelope('reviewing');
    later.snapshot = { ...later.snapshot, snapshotId: 'rvs_' + 'a'.repeat(32) };
    later.snapshot_id = later.snapshot.snapshotId;
    vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockResolvedValue(pinned);
    vi.mocked(fetchLatestWorkspaceTransitionReviewSnapshot).mockResolvedValue(later);
    const { result } = renderHook(() =>
      useWorkspaceReviewSnapshot(pinned.project_id, pinned.workspace_id, pinned.snapshot_id)
    );
    await waitFor(() =>
      expect(result.current.state.laterResult?.snapshot_id).toBe(later.snapshot_id)
    );

    const recorded = {
      outcome: 'accepted' as const,
      decision_digest: 'sha256:' + 'f'.repeat(64),
      commit_digest: 'sha256:' + 'c'.repeat(64),
    };
    vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockResolvedValue({
      ...pinned,
      recorded_outcome: recorded,
      can_request_override: false,
    });
    if (failure === 'offline')
      vi.mocked(fetchLatestWorkspaceTransitionReviewSnapshot).mockRejectedValue(
        new Error('Offline')
      );
    else
      vi.mocked(fetchLatestWorkspaceTransitionReviewSnapshot).mockResolvedValue({
        ...later,
        snapshot: {
          ...later.snapshot,
          review: { ...later.snapshot.review, digest: 'sha256:' + '0'.repeat(64) },
        },
      });
    await act(async () => result.current.load());
    expect(result.current.state).toMatchObject({
      latestUnavailable: true,
      loading: false,
      data: { recorded_outcome: recorded, can_request_override: false, snapshot: pinned.snapshot },
    });
    expect(result.current.state.laterResult).toBeUndefined();
    await act(async () => result.current.decide('rejected'));
    expect(decideWorkspaceTransition).not.toHaveBeenCalled();
  });
  it('blocks accept for an unavailable Base contract but leaves rejection available for audit', async () => {
    vi.mocked(decideWorkspaceTransition).mockClear();
    const loaded: WorkspaceTransitionReviewSnapshotEnvelope = snapshotEnvelope('reviewing');
    const unknown: WorkspaceFullSchemaReview = {
      schema: 't3x.application/workspace-schema-review/v1',
      base: { status: 'unknown', schemaHash: null, definition: null, bindings: [] },
      draft: {
        status: 'bound',
        schemaHash: `sha256:${'a'.repeat(64)}`,
        definition: { nodes: {} },
        bindings: [],
      },
      changes: [],
      actionCount: 1,
      baseContent: {},
      draftContent: {},
    };
    vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockResolvedValue({
      ...loaded,
      schema_review: unknown,
    });
    const { result } = renderHook(() =>
      useWorkspaceReviewSnapshot('proj_1', 'workspace_prd_handoff', loaded.snapshot_id)
    );
    await waitFor(() => expect(result.current.state.loading).toBe(false));
    await act(async () => {
      await result.current.decide('accepted');
    });
    expect(decideWorkspaceTransition).not.toHaveBeenCalled();
    expect(result.current.state.error).toContain('Base Schema');
    vi.mocked(decideWorkspaceTransition).mockRejectedValueOnce(
      new Error('Audit transport unavailable')
    );
    await act(async () => {
      await result.current.decide('rejected');
    });
    expect(decideWorkspaceTransition).toHaveBeenCalledWith(
      'proj_1',
      'workspace_prd_handoff',
      expect.objectContaining({ outcome: 'rejected' })
    );
  });
  it('blocks accepting or overriding an old ready snapshot with no validation for its bound Schema', async () => {
    vi.mocked(decideWorkspaceTransition).mockClear();
    const loaded = snapshotEnvelope('reviewing') as WorkspaceTransitionReviewSnapshotEnvelope;
    const data = {
      ...loaded,
      schema_review: {
        schema: 't3x.application/workspace-schema-review/v1',
        base: { status: 'unbound', schemaHash: null, definition: null, bindings: [] },
        draft: {
          status: 'bound',
          schemaHash: `sha256:${'b'.repeat(64)}`,
          definition: { nodes: {} },
          bindings: [],
        },
        changes: [],
        actionCount: 0,
        baseContent: {},
        draftContent: {},
      },
    } as WorkspaceTransitionReviewSnapshotEnvelope & { schema_review: WorkspaceFullSchemaReview };
    vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockResolvedValue(data);
    const { result } = renderHook(() =>
      useWorkspaceReviewSnapshot('proj_1', 'workspace_prd_handoff', loaded.snapshot_id)
    );
    await waitFor(() => expect(result.current.state.loading).toBe(false));
    for (const outcome of ['accepted', 'overridden'] as const) {
      await act(async () => {
        await result.current.decide(outcome, 'Must not bypass missing validation');
      });
      expect(result.current.state.error).toContain('no conclusive validation result');
    }
    expect(decideWorkspaceTransition).not.toHaveBeenCalled();
  });
});

it.each([
  'accepted',
  'rejected',
  'overridden',
] as const)('requires both session and stored authority for %s', async (outcome) => {
  const fixed = snapshotEnvelope('reviewing');
  const permission =
    outcome === 'accepted'
      ? 'can_request_accept'
      : outcome === 'overridden'
        ? 'can_request_override'
        : 'can_request_reject';
  const decision =
    outcome === 'accepted' ? 'accept' : outcome === 'overridden' ? 'override' : 'reject';
  const get = vi.mocked(fetchWorkspaceTransitionReviewSnapshot);
  get.mockResolvedValue({ ...fixed, [permission]: false });
  const { result } = renderHook(() =>
    useWorkspaceReviewSnapshot(fixed.project_id, fixed.workspace_id, fixed.snapshot_id)
  );
  await waitFor(() => expect(result.current.state.loading).toBe(false));
  await act(() => result.current.decide(outcome, 'Explicit reason'));
  expect(decideWorkspaceTransition).not.toHaveBeenCalled();
  expect(result.current.state.error).toMatch(/authorize/);
  fixed.snapshot.transition.capabilities[decision] = { disposition: 'denied', reasons: [] };
  get.mockResolvedValue(fixed);
  await act(() => result.current.load());
  await act(() => result.current.decide(outcome, 'Explicit reason'));
  expect(decideWorkspaceTransition).not.toHaveBeenCalled();
  expect(window.sessionStorage.length).toBe(0);
});
it.each([
  'changed session',
  'changed precondition',
  'revoked permission',
  'already accepted',
  'latest offline',
  'missing session',
] as const)('rechecks the original result and authority before retrying after %s', async (scenario) => {
  setSessionUser({ id: 'account', name: null, username: null });
  session.mockResolvedValue({ viewer: 'member', scope: 'verified-session' });
  const fixed = snapshotEnvelope('reviewing');
  const get = vi.mocked(fetchWorkspaceTransitionReviewSnapshot);
  get.mockResolvedValue(fixed);
  vi.mocked(decideWorkspaceTransition).mockRejectedValueOnce(new TypeError('Response lost'));
  const { result } = renderHook(() =>
    useWorkspaceReviewSnapshot(fixed.project_id, fixed.workspace_id, fixed.snapshot_id)
  );
  await waitFor(() => expect(result.current.state.loading).toBe(false));
  await act(() => result.current.decide('accepted'));
  expect(result.current.state.recovery).toBeDefined();
  expect(result.current.retryDecision).toBeDefined();
  if (scenario === 'changed session')
    session.mockResolvedValue({ viewer: 'member', scope: 'different-session' });
  if (scenario === 'changed precondition') {
    const other = structuredClone(fixed);
    other.snapshot.review.precondition.policyDigest = 'sha256:another-policy';
    get.mockResolvedValue(other);
  }
  if (scenario === 'revoked permission')
    get.mockResolvedValue({ ...fixed, can_request_accept: false });
  if (scenario === 'already accepted')
    vi.mocked(fetchLatestWorkspaceTransitionReviewSnapshot).mockResolvedValue({
      ...fixed,
      recorded_outcome: { outcome: 'accepted', decision_digest: 'sha256:record' },
    });
  if (scenario === 'latest offline')
    vi.mocked(fetchLatestWorkspaceTransitionReviewSnapshot).mockRejectedValueOnce(
      new Error('Offline')
    );
  if (scenario === 'missing session') session.mockResolvedValue({ viewer: 'guest' });
  await act(() => result.current.retryDecision!());
  expect(decideWorkspaceTransition).toHaveBeenCalledOnce();
  expect(result.current.retryDecision).toBeUndefined();
  if (scenario === 'already accepted') {
    expect(result.current.state.data?.recorded_outcome?.outcome).toBe('accepted');
    expect(result.current.state.recovery).toBeUndefined();
    expect(window.sessionStorage.length).toBe(0);
  }
  if (scenario === 'changed session') expect(window.sessionStorage.length).toBe(0);
  window.localStorage.removeItem('t3x-user');
});
it('retains the original snapshot and preconditions when a concurrent edit prevents approval', async () => {
  const loaded = snapshotEnvelope('reviewing') as WorkspaceTransitionReviewSnapshotEnvelope;
  vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockResolvedValue(loaded);
  vi.mocked(decideWorkspaceTransition).mockRejectedValueOnce(
    new Error('Workspace revision changed. Prepare a new review.')
  );
  const { result } = renderHook(() =>
    useWorkspaceReviewSnapshot('proj_1', 'workspace_prd_handoff', loaded.snapshot_id)
  );
  await waitFor(() => expect(result.current.state.loading).toBe(false));
  await act(async () => {
    expect(await result.current.decide('accepted')).toBeNull();
  });
  expect(result.current.state.data?.snapshot.snapshotId).toBe(loaded.snapshot_id);
  expect(result.current.state.error).toContain('Workspace revision changed');
  expect(result.current.state.deciding).toBe(false);
});
it('serializes rapid decisions and keeps refresh from replacing an in-flight decision', async () => {
  vi.mocked(decideWorkspaceTransition).mockClear();
  const loaded = snapshotEnvelope('reviewing') as WorkspaceTransitionReviewSnapshotEnvelope;
  vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockResolvedValue(loaded);
  let finish!: (value: never) => void;
  vi.mocked(decideWorkspaceTransition).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const { result } = renderHook(() =>
    useWorkspaceReviewSnapshot('proj_1', 'workspace_prd_handoff', loaded.snapshot_id)
  );
  await waitFor(() => expect(result.current.state.loading).toBe(false));
  const reads = vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mock.calls.length;
  await act(async () => {
    const first = result.current.decide('accepted');
    expect(await result.current.decide('rejected')).toBeNull();
    await result.current.load();
    expect(fetchWorkspaceTransitionReviewSnapshot).toHaveBeenCalledTimes(reads);
    finish({
      ...decisionEnvelope('committed'),
      workspace: {
        id: loaded.workspace_id,
        projectId: loaded.project_id,
        targetBranch: loaded.snapshot.review.precondition.refName,
      },
    } as never);
    await first;
  });
  expect(decideWorkspaceTransition).toHaveBeenCalledTimes(1);
  expect(result.current.state.data?.snapshot.snapshotId).toBe(loaded.snapshot_id);
  expect(result.current.state.laterResult?.snapshot.snapshotId).toBe(
    'rvs_99999999999999999999999999999999'
  );
});
it('requires an override reason and preserves the recorded rejection without a commit event', async () => {
  vi.mocked(decideWorkspaceTransition).mockClear();
  const loaded = snapshotEnvelope('reviewing') as WorkspaceTransitionReviewSnapshotEnvelope;
  vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockResolvedValue(loaded);
  const { result } = renderHook(() =>
    useWorkspaceReviewSnapshot('proj_1', 'workspace_prd_handoff', loaded.snapshot_id)
  );
  await waitFor(() => expect(result.current.state.loading).toBe(false));
  await act(async () => {
    await result.current.decide('overridden', '  ');
  });
  expect(decideWorkspaceTransition).not.toHaveBeenCalled();
  const response = decisionEnvelope('committed');
  Object.assign(response.review_snapshot, {
    snapshotId: 'rvs_rejected',
    objects: loaded.snapshot.objects,
  });
  Object.assign(response.transition, {
    decision: { observation: 'supplied', outcome: 'rejected' },
    history: { observation: 'not_committed' },
  });
  vi.mocked(decideWorkspaceTransition).mockResolvedValueOnce(response as never);
  const commitCreated = vi.fn();
  window.addEventListener('t3x:commit-created', commitCreated);
  try {
    await act(async () => {
      expect(await result.current.decide('rejected')).toBeNull();
    });
    expect(result.current.state.data?.snapshot.snapshotId).toBe(loaded.snapshot_id);
    expect(result.current.state.laterResult?.snapshot.snapshotId).toBe('rvs_rejected');
    expect(result.current.state.data?.snapshot.objects.commit).toBeUndefined();
    expect(commitCreated).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener('t3x:commit-created', commitCreated);
  }
});

it('shows frozen content while the decision loads and retains the confirmed result on refresh failure', async () => {
  const fixed = snapshotEnvelope('reviewing');
  const schema = {
    schema: 't3x.application/workspace-schema-review/v1',
    draftContent: { title: 'Frozen content' },
  } as WorkspaceFullSchemaReview;
  vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockResolvedValue({
    ...fixed,
    schema_review: schema,
  });
  let resolveLatest!: (value: WorkspaceTransitionReviewSnapshotEnvelope) => void;
  vi.mocked(fetchLatestWorkspaceTransitionReviewSnapshot).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveLatest = resolve;
      })
  );
  const { result } = renderHook(() =>
    useWorkspaceReviewSnapshot('proj_1', 'workspace_prd_handoff', fixed.snapshot_id)
  );
  await waitFor(() => expect(result.current.state.data?.schema_review).toEqual(schema));
  expect(result.current.state.loading).toBe(true);
  expect(result.current.state.data?.snapshot_id).toBe(fixed.snapshot_id);
  expect(fetchLatestWorkspaceTransitionReviewSnapshot).toHaveBeenCalledWith(
    'proj_1',
    'workspace_prd_handoff',
    fixed.transition_id
  );
  await act(async () => {
    await result.current.decide('rejected');
    resolveLatest(snapshotEnvelope('committed'));
  });
  expect(result.current.state.loading).toBe(false);
  expect(result.current.state.data?.change_projection.status).toBe('reviewing');
  expect(result.current.state.laterResult?.change_projection.status).toBe('committed');
  expect(result.current.state.data?.schema_review).toEqual(schema);
  await act(async () => {
    await result.current.decide('accepted');
  });
  expect(decideWorkspaceTransition).not.toHaveBeenCalled();
  vi.mocked(fetchLatestWorkspaceTransitionReviewSnapshot).mockRejectedValueOnce(
    new Error('Offline')
  );
  await act(async () => {
    await result.current.load();
  });
  expect(result.current.state.latestUnavailable).toBe(true);
  expect(result.current.state.data?.change_projection.status).toBe('reviewing');
  expect(result.current.state.laterResult?.change_projection.status).toBe('committed');
  expect(result.current.state.data?.schema_review).toEqual(schema);
});

it.each([
  'transition',
  'subject',
  'branch',
])('keeps the fixed Review when latest changes its %s', async (difference) => {
  const fixed = snapshotEnvelope('reviewing');
  const other = snapshotEnvelope('committed');
  if (difference === 'transition') {
    other.transition_id = 'trn_other';
    other.snapshot.transitionId = 'trn_other';
  } else if (difference === 'branch') {
    other.snapshot.review.precondition.refName = 'other';
  } else {
    other.snapshot.objects.result.digest = `sha256:${'f'.repeat(64)}`;
  }
  vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockResolvedValue(fixed);
  vi.mocked(fetchLatestWorkspaceTransitionReviewSnapshot).mockResolvedValue(other);
  const { result } = renderHook(() =>
    useWorkspaceReviewSnapshot('proj_1', 'workspace_prd_handoff', fixed.snapshot_id)
  );
  await waitFor(() => expect(result.current.state.loading).toBe(false));
  expect(result.current.state.data?.snapshot_id).toBe(fixed.snapshot_id);
  expect(result.current.state.latestUnavailable).toBe(true);
  expect(result.current.state.error).toMatch(/different review/i);
  await act(async () => {
    await result.current.decide('rejected');
  });
  expect(decideWorkspaceTransition).not.toHaveBeenCalled();
});

it.each([
  'committed',
  'rejected',
] as const)('recovers a lost Decision response from the same Transition latest %s result', async (status) => {
  const fixed = snapshotEnvelope('reviewing');
  vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockResolvedValue(fixed);
  vi.mocked(fetchLatestWorkspaceTransitionReviewSnapshot)
    .mockResolvedValueOnce(fixed)
    .mockResolvedValueOnce(finalEnvelope(status));
  vi.mocked(decideWorkspaceTransition).mockRejectedValueOnce(new TypeError('Network disconnected'));
  const commitCreated = vi.fn();
  window.addEventListener('t3x:commit-created', commitCreated);
  try {
    const { result } = renderHook(() =>
      useWorkspaceReviewSnapshot('proj_1', 'workspace_prd_handoff', fixed.snapshot_id)
    );
    await waitFor(() => expect(result.current.state.loading).toBe(false));
    await act(async () => {
      await result.current.decide(status === 'committed' ? 'accepted' : 'rejected');
    });
    expect(result.current.state.data?.snapshot_id).toBe(fixed.snapshot_id);
    expect(result.current.state.laterResult?.change_projection.status).toBe(status);
    expect(result.current.state.error).toBeNull();
    expect(result.current.state.recovery).toBeUndefined();
    expect(window.sessionStorage.length).toBe(0);
    expect(decideWorkspaceTransition).toHaveBeenCalledTimes(1);
    expect(commitCreated).toHaveBeenCalledTimes(status === 'committed' ? 1 : 0);
  } finally {
    window.removeEventListener('t3x:commit-created', commitCreated);
  }
});

it('locks an uncertain Decision to its original outcome, reason and precondition across refresh', async () => {
  const fixed = snapshotEnvelope('reviewing');
  vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockResolvedValue(fixed);
  vi.mocked(decideWorkspaceTransition).mockRejectedValueOnce(new TypeError('Response lost'));
  const { result } = renderHook(() =>
    useWorkspaceReviewSnapshot('proj_1', 'workspace_prd_handoff', fixed.snapshot_id)
  );
  await waitFor(() => expect(result.current.state.loading).toBe(false));
  await act(async () => {
    await result.current.decide('overridden', '  Reviewed exception  ');
  });
  const original = structuredClone(vi.mocked(decideWorkspaceTransition).mock.calls[0]?.[2]);
  expect(result.current.state.recovery).toEqual({
    outcome: 'overridden',
    decisionReason: 'Reviewed exception',
  });
  await act(async () => {
    await result.current.decide('rejected');
    await result.current.decide('overridden', 'Different exception');
  });
  expect(decideWorkspaceTransition).toHaveBeenCalledTimes(1);
  const refreshed = structuredClone(fixed);
  refreshed.snapshot.review.precondition.statementDigests = ['sha256:new-evidence'];
  vi.mocked(fetchLatestWorkspaceTransitionReviewSnapshot).mockResolvedValueOnce(refreshed);
  await act(async () => {
    await result.current.load();
  });
  expect(result.current.state.recovery).toBeDefined();
  expect(result.current.retryDecision).toBeUndefined();
  expect(decideWorkspaceTransition).toHaveBeenCalledOnce();
  await act(async () => {
    await result.current.load();
  });
  const overridden = decisionEnvelope('committed');
  overridden.transition.decision.outcome = 'overridden';
  vi.mocked(decideWorkspaceTransition).mockResolvedValueOnce(overridden as never);
  await act(async () => {
    await result.current.retryDecision?.();
  });
  expect(vi.mocked(decideWorkspaceTransition).mock.calls[1]?.[2]).toEqual(original);
  expect(result.current.state.data?.change_projection.status).toBe('reviewing');
  expect(result.current.state.laterResult?.change_projection.status).toBe('committed');
  expect(result.current.state.recovery).toBeUndefined();
  expect(window.sessionStorage.length).toBe(0);
});

it('forgets a prior session on remount even when the principal is unchanged', async () => {
  const fixed = snapshotEnvelope('reviewing');
  vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockResolvedValue(fixed);
  vi.mocked(decideWorkspaceTransition).mockRejectedValueOnce(new TypeError('Response lost'));
  setSessionUser({ id: 'same', name: null, username: null });
  const open = () =>
    renderHook(() =>
      useWorkspaceReviewSnapshot(fixed.project_id, fixed.workspace_id, fixed.snapshot_id)
    );
  session.mockResolvedValue({ viewer: 'member', scope: 'original' });
  const first = open();
  await waitFor(() => expect(first.result.current.state.loading).toBe(false));
  await act(() => first.result.current.decide('accepted'));
  first.unmount();
  expect(window.sessionStorage.length).toBe(1);
  session.mockResolvedValue({ viewer: 'member', scope: 'replacement' });
  const second = open();
  await waitFor(() => expect(second.result.current.state.loading).toBe(false));
  expect(second.result.current.state.recovery).toBeUndefined();
  expect(window.sessionStorage.length).toBe(0);
  second.unmount();
  window.localStorage.removeItem('t3x-user');
});

it.each([
  false,
  true,
])('checks the commit receipt after STALE_REVIEW with a recorded acceptance (committed %s)', async (committed) => {
  const fixed = snapshotEnvelope('reviewing');
  vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockResolvedValue(fixed);
  const { result } = renderHook(() =>
    useWorkspaceReviewSnapshot(fixed.project_id, fixed.workspace_id, fixed.snapshot_id)
  );
  await waitFor(() => expect(result.current.state.loading).toBe(false));
  vi.mocked(decideWorkspaceTransition).mockRejectedValueOnce(
    new ApiError('STALE_REVIEW', 'Review expired')
  );
  const recorded = {
    outcome: 'accepted' as const,
    decision_digest: 'sha256:' + 'a'.repeat(64),
    ...(committed ? { commit_digest: 'sha256:' + 'b'.repeat(64) } : {}),
  };
  vi.mocked(fetchLatestWorkspaceTransitionReviewSnapshot).mockResolvedValue({
    ...fixed,
    recorded_outcome: recorded,
  });
  await act(() => result.current.decide('accepted'));
  expect(result.current.state.data?.recorded_outcome).toEqual(recorded);
  expect(result.current.state.staleReview).toBe(!committed);
  expect(result.current.retryDecision).toBeUndefined();
  expect(window.sessionStorage.length).toBe(0);
});

it('distinguishes a refused write from a lost receipt and clears the fixed view if read access is revoked', async () => {
  const fixed = snapshotEnvelope('reviewing');
  const read = vi.mocked(fetchWorkspaceTransitionReviewSnapshot);
  read.mockResolvedValue(fixed);
  vi.mocked(decideWorkspaceTransition).mockRejectedValueOnce(
    new ApiError('STALE_REVIEW', 'Draft updated')
  );
  const { result } = renderHook(() =>
    useWorkspaceReviewSnapshot(fixed.project_id, fixed.workspace_id, fixed.snapshot_id)
  );
  await waitFor(() => expect(result.current.state.loading).toBe(false));
  await act(() => result.current.decide('accepted'));
  expect(result.current.state).toMatchObject({
    refused: true,
    error: 'Draft updated',
    data: fixed,
  });
  expect(result.current.retryDecision).toBeUndefined();
  expect(window.sessionStorage.length).toBe(0);
  read.mockRejectedValueOnce(new ApiError('WORKSPACE_NOT_FOUND', 'Access unavailable'));
  await act(() => result.current.load());
  expect(result.current.state.data).toBeNull();
  expect(result.current.state.error).toBe('Access unavailable');
  await act(() => result.current.decide('accepted'));
  expect(decideWorkspaceTransition).toHaveBeenCalledOnce();
});

function archivedReview() {
  const row = snapshotEnvelope('reviewing');
  const transition = row.snapshot.transition;
  Object.assign(transition, {
    change: { operations: [] },
    claims: { intent: { mode: 'unspecified' }, rationale: { mode: 'unspecified' } },
  });
  Object.assign(transition.checks, {
    replay: { observation: 'observed', outcomes: ['verified'], runs: [] },
    runner: { observation: 'not_observed', outcomes: [], runs: [] },
  });
  const record: CheckRecord = {
    kind: 'review',
    id: 'review:' + row.snapshot_id,
    address: 'review-9',
    created_at: row.created_at,
    payload: {
      ...row,
      content_validation: 'not_applicable',
      schema_review: { draftContent: { private: true } },
    },
  };
  return { row, record };
}

it('limits a shared link to independently authorized, immutable Run evidence and drops it on revoked access', async () => {
  const { row, record } = archivedReview();
  vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockRejectedValue(
    new ApiError('NOT_FOUND', 'Workspace not found')
  );
  vi.mocked(fetchProjectCheck)
    .mockResolvedValueOnce(record)
    .mockRejectedValueOnce(new ApiError('FORBIDDEN', 'Access denied'));
  const { result } = renderHook(() =>
    useWorkspaceReviewSnapshot(row.project_id, row.workspace_id, row.snapshot_id, 'link')
  );
  await waitFor(() => expect(result.current.state.loading).toBe(false));
  expect(fetchProjectCheck).toHaveBeenCalledWith(
    row.project_id,
    record.id,
    expect.any(AbortSignal)
  );
  expect(result.current.state).toMatchObject({
    projectEvidenceOnly: true,
    recordedValidation: 'not_applicable',
    data: { snapshot_id: row.snapshot_id, address_number: '9', snapshot: row.snapshot },
  });
  for (const key of [
    'schema_review',
    'can_request_accept',
    'can_request_override',
    'can_request_reject',
  ])
    expect(result.current.state.data).not.toHaveProperty(key);
  expect(fetchLatestWorkspaceTransitionReviewSnapshot).not.toHaveBeenCalled();
  await act(() => result.current.decide('accepted'));
  await act(() => result.current.decide('rejected'));
  expect(decideWorkspaceTransition).not.toHaveBeenCalled();
  expect(result.current.retryDecision).toBeUndefined();
  await act(() => result.current.load());
  expect(result.current.state.data).toBeNull();
  expect(result.current.state.error).toBe('Access denied');
});

it.each([
  ['link', 'FORBIDDEN'],
  ['link', 'UNAUTHORIZED'],
  ['workspace', 'NOT_FOUND'],
] as const)('does not try a project record from %s after %s', async (source, code) => {
  const { row } = archivedReview();
  vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockRejectedValue(
    new ApiError(code, 'Unavailable')
  );
  const { result } = renderHook(() =>
    useWorkspaceReviewSnapshot(row.project_id, row.workspace_id, row.snapshot_id, source)
  );
  await waitFor(() => expect(result.current.state.loading).toBe(false));
  expect(fetchProjectCheck).not.toHaveBeenCalled();
  expect(result.current.state.data).toBeNull();
});

it.each([
  'project_id',
  'workspace_id',
  'snapshot_id',
  'snapshot_digest',
  'review_digest',
  'transition_id',
  'change_projection',
  'snapshot',
])('rejects mismatched or incomplete shared evidence for %s', async (key) => {
  const { row, record } = archivedReview();
  record.payload[key] = 'different';
  vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockRejectedValue(
    new ApiError('NOT_FOUND', 'Workspace not found')
  );
  vi.mocked(fetchProjectCheck).mockResolvedValue(record);
  const { result } = renderHook(() =>
    useWorkspaceReviewSnapshot(row.project_id, row.workspace_id, row.snapshot_id, 'link')
  );
  await waitFor(() => expect(result.current.state.loading).toBe(false));
  expect(result.current.state.error).toMatch(/unavailable/);
  expect(result.current.state.data).toBeNull();
  expect(fetchLatestWorkspaceTransitionReviewSnapshot).not.toHaveBeenCalled();
});

it('does not retain another session’s late project evidence', async () => {
  const { row, record } = archivedReview();
  const pending = deferred<CheckRecord>();
  vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockRejectedValue(
    new ApiError('NOT_FOUND', 'Unavailable')
  );
  vi.mocked(fetchProjectCheck).mockReturnValue(pending.promise);
  const { result } = renderHook(() =>
    useWorkspaceReviewSnapshot(row.project_id, row.workspace_id, row.snapshot_id, 'link')
  );
  await waitFor(() => expect(fetchProjectCheck).toHaveBeenCalledOnce());
  act(() => invalidateSessionReads());
  await act(async () => pending.resolve(record));
  expect(result.current.state.data).toBeNull();
  expect(result.current.state.error).toMatch(/Session access changed/);
});

it('clears pending commands on cross-tab account changes but retains them on profile edits', async () => {
  const fixed = snapshotEnvelope('reviewing');
  vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockResolvedValue(fixed);
  vi.mocked(decideWorkspaceTransition).mockRejectedValueOnce(new TypeError('Response lost'));
  const { result } = renderHook(() =>
    useWorkspaceReviewSnapshot(fixed.project_id, fixed.workspace_id, fixed.snapshot_id)
  );
  await waitFor(() => expect(result.current.state.loading).toBe(false));
  await act(() => result.current.decide('accepted'));
  const notify = (id: string) =>
    act(() => {
      window.dispatchEvent(
        Object.assign(new Event('storage'), {
          storageArea: window.localStorage,
          key: 't3x-user',
          oldValue: JSON.stringify({ id: 'first', name: 'Previous' }),
          newValue: JSON.stringify({ id, name: 'New name' }),
        })
      );
    });
  expect(window.sessionStorage.length).toBe(1);
  notify('first');
  expect(window.sessionStorage.length).toBe(1);
  notify('second');
  expect(window.sessionStorage.length).toBe(0);
  expect(result.current.state.data).toBeNull();
  expect(result.current.retryDecision).toBeUndefined();
});

it('retains an uncertain original Decision after remount and does not switch its meaning', async () => {
  const fixed = snapshotEnvelope('reviewing');
  vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockResolvedValue(fixed);
  vi.mocked(decideWorkspaceTransition).mockRejectedValueOnce(new TypeError('Response lost'));
  const first = renderHook(() =>
    useWorkspaceReviewSnapshot('proj_1', 'workspace_prd_handoff', fixed.snapshot_id)
  );
  await waitFor(() => expect(first.result.current.state.loading).toBe(false));
  await act(async () => {
    await first.result.current.decide('rejected', 'Keep this draft');
  });
  const original = structuredClone(vi.mocked(decideWorkspaceTransition).mock.calls[0]?.[2]);
  first.unmount();
  const second = renderHook(() =>
    useWorkspaceReviewSnapshot('proj_1', 'workspace_prd_handoff', fixed.snapshot_id)
  );
  await waitFor(() => expect(second.result.current.state.loading).toBe(false));
  expect(second.result.current.state.recovery).toEqual({
    outcome: 'rejected',
    decisionReason: 'Keep this draft',
  });
  await act(async () => {
    await second.result.current.decide('accepted');
  });
  expect(decideWorkspaceTransition).toHaveBeenCalledTimes(1);
  const rejected = finalEnvelope('rejected');
  vi.mocked(fetchLatestWorkspaceTransitionReviewSnapshot).mockResolvedValueOnce(rejected);
  await act(async () => {
    await second.result.current.load();
  });
  expect(second.result.current.state.data?.snapshot_id).toBe(fixed.snapshot_id);
  expect(second.result.current.state.laterResult?.change_projection.status).toBe('rejected');
  expect(second.result.current.state.recovery).toBeUndefined();
  expect(original?.outcome).toBe('rejected');
  expect(window.sessionStorage.length).toBe(0);
});

it.each([
  'same mounted Review',
  'new account',
  'invalidated session',
] as const)('announces an uncertain Decision confirmed by a later read only in its issuing session: %s', async (session) => {
  const fixed = snapshotEnvelope('reviewing');
  vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockResolvedValue(fixed);
  vi.mocked(decideWorkspaceTransition).mockRejectedValueOnce(new TypeError('Response lost'));
  const openReview = () =>
    renderHook(() =>
      useWorkspaceReviewSnapshot(fixed.project_id, fixed.workspace_id, fixed.snapshot_id)
    );
  const commitCreated = vi.fn();
  window.addEventListener('t3x:commit-created', commitCreated);
  try {
    let hook = openReview();
    await waitFor(() => expect(hook.result.current.state.loading).toBe(false));
    await act(() => hook.result.current.decide('accepted'));
    expect(hook.result.current.state.recovery).toBeDefined();
    vi.mocked(fetchLatestWorkspaceTransitionReviewSnapshot).mockResolvedValueOnce(
      finalEnvelope('committed')
    );
    if (session === 'same mounted Review') {
      await act(() => hook.result.current.load());
    } else {
      hook.unmount();
      if (session === 'new account')
        setSessionUser({ id: 'next-account', name: null, username: null });
      else invalidateSessionReads();
      hook = openReview();
    }
    await waitFor(() =>
      expect(hook.result.current.state.laterResult?.change_projection.status).toBe('committed')
    );
    expect(hook.result.current.state.data?.snapshot_id).toBe(fixed.snapshot_id);
    expect(hook.result.current.state.recovery).toBeUndefined();
    expect(commitCreated).toHaveBeenCalledTimes(session === 'same mounted Review' ? 1 : 0);
    expect(decideWorkspaceTransition).toHaveBeenCalledTimes(1);
  } finally {
    window.removeEventListener('t3x:commit-created', commitCreated);
    window.localStorage.removeItem('t3x-user');
  }
});

it('ignores an old latest result when the active Workspace changes', async () => {
  const fixed = snapshotEnvelope('reviewing');
  const next = snapshotEnvelope('reviewing');
  next.workspace_id = 'workspace_next';
  next.snapshot.workspaceId = 'workspace_next';
  next.transition_id = 'trn_next';
  next.snapshot.transitionId = 'trn_next';
  let finishOld!: (value: WorkspaceTransitionReviewSnapshotEnvelope) => void;
  vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockImplementation(
    async (_project, workspace) => (workspace === 'workspace_next' ? next : fixed)
  );
  vi.mocked(fetchLatestWorkspaceTransitionReviewSnapshot)
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishOld = resolve;
        })
    )
    .mockResolvedValueOnce(next);
  const { result } = renderHook(() => {
    const [workspace, setWorkspace] = useState('workspace_prd_handoff');
    return {
      review: useWorkspaceReviewSnapshot('proj_1', workspace, fixed.snapshot_id),
      setWorkspace,
    };
  });
  await waitFor(() =>
    expect(fetchLatestWorkspaceTransitionReviewSnapshot).toHaveBeenCalledTimes(1)
  );
  await act(async () => {
    result.current.setWorkspace('workspace_next');
  });
  await waitFor(() => expect(result.current.review.state.loading).toBe(false));
  await act(async () => {
    finishOld(snapshotEnvelope('committed'));
  });
  expect(result.current.review.state.data?.workspace_id).toBe('workspace_next');
  expect(result.current.review.state.data?.change_projection.status).toBe('reviewing');
});

it.each([
  'same session',
  'account changed',
  'session invalidated',
  'different branch',
  'different result',
  'different project',
  'different workspace',
  'unrelated workspace projection',
  'different transition',
  'no commit',
  'lost response',
  'recorded commit only',
  'inconsistent recorded commit',
] as const)('handles a Decision that finishes after leaving the fixed Review: %s', async (scenario) => {
  const fixed = snapshotEnvelope('reviewing');
  vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockResolvedValue(fixed);
  const pending = deferred<Awaited<ReturnType<typeof decideWorkspaceTransition>>>();
  vi.mocked(decideWorkspaceTransition).mockReturnValueOnce(pending.promise);
  const commitCreated = vi.fn();
  window.addEventListener('t3x:commit-created', commitCreated);
  try {
    const hook = renderHook(() =>
      useWorkspaceReviewSnapshot(fixed.project_id, fixed.workspace_id, fixed.snapshot_id)
    );
    await waitFor(() => expect(hook.result.current.state.loading).toBe(false));
    let decision!: Promise<unknown>;
    act(() => {
      decision = hook.result.current.decide('accepted');
    });
    hook.unmount();
    // The new page owns its UI and may hold a newer recovery record.
    const key = window.sessionStorage.key(0)!;
    const receipt = {
      ...decisionEnvelope('committed'),
      workspace: {
        id: fixed.workspace_id,
        projectId: fixed.project_id,
        targetBranch: fixed.snapshot.review.precondition.refName,
      },
    };
    if (scenario === 'account changed') {
      setSessionUser({ id: 'another-user', name: null, username: null });
    }
    if (scenario === 'session invalidated') invalidateSessionReads();
    if (scenario === 'session invalidated' || scenario === 'account changed')
      expect(window.sessionStorage.getItem(key)).toBeNull();
    window.sessionStorage.setItem(key, 'newer request');
    if (scenario === 'different branch')
      receipt.review_snapshot.review.precondition.refName = 'other';
    if (scenario === 'different result') receipt.review_snapshot.objects.result.digest = 'other';
    if (scenario === 'different project') receipt.review_snapshot.projectId = 'other';
    if (scenario === 'different workspace') receipt.review_snapshot.workspaceId = 'other';
    if (scenario === 'unrelated workspace projection') receipt.workspace.id = 'other';
    if (scenario === 'different transition') receipt.transition_id = 'other';
    if (scenario === 'no commit') receipt.transition.history = { observation: 'not_committed' };

    if (
      scenario === 'lost response' ||
      scenario === 'recorded commit only' ||
      scenario === 'inconsistent recorded commit'
    ) {
      const latest =
        scenario === 'recorded commit only' ? structuredClone(fixed) : finalEnvelope('committed');
      if (scenario !== 'lost response')
        latest.recorded_outcome = {
          outcome: 'accepted',
          decision_digest: receipt.decision_digest,
          commit_digest:
            scenario === 'recorded commit only'
              ? receipt.review_snapshot.objects.commit!.digest
              : 'other',
        };
      vi.mocked(fetchLatestWorkspaceTransitionReviewSnapshot).mockResolvedValueOnce(latest);
      pending.reject(new TypeError('Response lost'));
    } else {
      pending.resolve(receipt as never);
    }
    expect(await decision).toBeNull();
    if (
      scenario === 'same session' ||
      scenario === 'lost response' ||
      scenario === 'recorded commit only'
    ) {
      expect(commitCreated).toHaveBeenCalledOnce();
      expect(commitCreated.mock.calls[0]?.[0].detail).toMatchObject({
        projectId: fixed.project_id,
        branch: fixed.snapshot.review.precondition.refName,
        payload: { hash: receipt.review_snapshot.objects.commit?.digest },
      });
    } else {
      expect(commitCreated).not.toHaveBeenCalled();
    }
    expect(window.sessionStorage.getItem(key)).toBe('newer request');
    expect(decideWorkspaceTransition).toHaveBeenCalledTimes(1);
  } finally {
    window.removeEventListener('t3x:commit-created', commitCreated);
    window.localStorage.removeItem('t3x-user');
  }
});

it('keeps the next project Review intact when the previous project commits', async () => {
  const fixed = snapshotEnvelope('reviewing');
  const next = structuredClone(fixed);
  next.project_id = next.snapshot.projectId = 'new-project';
  vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockImplementation(async (projectId) =>
    projectId === fixed.project_id ? fixed : next
  );
  const pending = deferred<Awaited<ReturnType<typeof decideWorkspaceTransition>>>();
  vi.mocked(decideWorkspaceTransition).mockReturnValueOnce(pending.promise);
  const { result } = renderHook(() => {
    const [project, setProject] = useState(fixed.project_id);
    return {
      review: useWorkspaceReviewSnapshot(project, fixed.workspace_id, fixed.snapshot_id),
      setProject,
    };
  });
  await waitFor(() => expect(result.current.review.state.loading).toBe(false));
  let decision!: Promise<unknown>;
  act(() => {
    decision = result.current.review.decide('accepted');
    result.current.setProject(next.project_id);
  });
  await waitFor(() => expect(result.current.review.state.data?.project_id).toBe(next.project_id));
  const commitCreated = vi.fn();
  window.addEventListener('t3x:commit-created', commitCreated);
  try {
    pending.resolve(decisionEnvelope('committed') as never);
    expect(await decision).toBeNull();
    expect(commitCreated.mock.calls.map(([event]) => event.detail.projectId)).toEqual([
      fixed.project_id,
    ]);
    expect(result.current.review.state.data).toEqual(next);
    expect(result.current.review.state.laterResult).toBeUndefined();
  } finally {
    window.removeEventListener('t3x:commit-created', commitCreated);
  }
});

it('clears the mounted Review on session invalidation and discards its subsequent Decision receipt', async () => {
  const fixed = snapshotEnvelope('reviewing');
  vi.mocked(fetchWorkspaceTransitionReviewSnapshot).mockResolvedValue(fixed);
  const pending = deferred<Awaited<ReturnType<typeof decideWorkspaceTransition>>>();
  vi.mocked(decideWorkspaceTransition).mockReturnValueOnce(pending.promise);
  const { result } = renderHook(() =>
    useWorkspaceReviewSnapshot(fixed.project_id, fixed.workspace_id, fixed.snapshot_id)
  );
  await waitFor(() => expect(result.current.state.loading).toBe(false));
  let decision!: Promise<unknown>;
  act(() => {
    decision = result.current.decide('accepted');
  });
  act(() => invalidateSessionReads());
  expect(result.current.state).toMatchObject({
    data: null,
    deciding: false,
    latestUnavailable: true,
  });
  pending.resolve(decisionEnvelope('committed') as never);
  expect(await decision).toBeNull();
  expect(result.current.state.laterResult).toBeUndefined();
  expect(result.current.retryDecision).toBeUndefined();
  await act(async () => {
    expect(await result.current.decide('accepted')).toBeNull();
  });
  expect(window.sessionStorage.length).toBe(0);
  expect(decideWorkspaceTransition).toHaveBeenCalledTimes(1);
  expect(fetchLatestWorkspaceTransitionReviewSnapshot).toHaveBeenCalledTimes(1);
});

function finalEnvelope(
  status: 'committed' | 'rejected'
): WorkspaceTransitionReviewSnapshotEnvelope {
  const data = snapshotEnvelope('committed');
  if (status === 'rejected') {
    const pending = snapshotEnvelope('reviewing');
    data.snapshot.objects = pending.snapshot.objects;
    Object.assign(data.snapshot.transition, {
      decision: { observation: 'supplied', outcome: 'rejected' },
      history: { observation: 'not_committed' },
    });
    data.change_projection.status = 'rejected';
  }
  return data;
}

function snapshotEnvelope(
  status: 'reviewing' | 'committed'
): WorkspaceTransitionReviewSnapshotEnvelope {
  const snapshot = reviewSnapshot(status);
  const changeProjection = changeProjectionFor(status, snapshot);
  return {
    can_request_accept: true,
    can_request_reject: true,
    can_request_override: true,
    snapshot_id: snapshot.snapshotId,
    snapshot_digest: snapshot.snapshotDigest,
    project_id: snapshot.projectId,
    workspace_id: snapshot.workspaceId,
    transition_id: snapshot.transitionId,
    review_digest: snapshot.review.digest,
    supersedes_snapshot_id: null,
    supersedes_snapshot_digest: null,
    snapshot,
    change_projection: changeProjection,
    created_at: snapshot.createdAt,
  } as unknown as WorkspaceTransitionReviewSnapshotEnvelope;
}

function decisionEnvelope(status: 'committed') {
  const snapshot = reviewSnapshot(status);
  return {
    transition_id: snapshot.transitionId,
    transition: snapshot.transition,
    precondition: {
      workspace_revision: 7,
      ref_head: null,
      effect_digest: `sha256:${'a'.repeat(64)}`,
      proposal_digest: `sha256:${'b'.repeat(64)}`,
      statement_digests: [`sha256:${'c'.repeat(64)}`],
      policy_digest: `sha256:${'d'.repeat(64)}`,
    },
    decision_digest: `sha256:${'f'.repeat(64)}`,
    review_snapshot: snapshot,
    change_projection: changeProjectionFor(status, snapshot),
  };
}

function changeProjectionFor(
  status: 'reviewing' | 'committed',
  snapshot: ReturnType<typeof reviewSnapshot>
) {
  return {
    schema: 't3x.application/change-projection/v1',
    version: 1,
    authoritative: false,
    source: {
      kind: 'review_snapshot',
      snapshotId: snapshot.snapshotId,
      snapshotDigest: snapshot.snapshotDigest,
      snapshotCreatedAt: snapshot.createdAt,
    },
    projectId: snapshot.projectId,
    workspaceId: snapshot.workspaceId,
    transitionId: snapshot.transitionId,
    title: 'Reduce device log volume',
    status,
    review: {
      digest: snapshot.review.digest,
      refName: 'feature/prd-audience',
      refHead: null,
      workspaceRevision: 7,
      policyDigest: `sha256:${'d'.repeat(64)}`,
    },
    objects: snapshot.objects,
    checks: {},
    actions: {},
  };
}

function reviewSnapshot(status: 'reviewing' | 'committed') {
  return {
    schema: 't3x.application/review-snapshot/v1',
    version: 1,
    snapshotId:
      status === 'reviewing'
        ? 'rvs_88888888888888888888888888888888'
        : 'rvs_99999999999999999999999999999999',
    snapshotDigest:
      status === 'reviewing' ? `sha256:${'8'.repeat(64)}` : `sha256:${'9'.repeat(64)}`,
    createdAt: '2026-08-17T00:00:00.000Z',
    projectId: 'proj_1',
    workspaceId: 'workspace_prd_handoff',
    transitionId: `trn_${'1'.repeat(32)}`,
    request: {
      kind: 'structured_yops',
      id: 'request:workspace_prd_handoff',
      createdAt: '2026-08-17T00:00:00.000Z',
    },
    review: {
      digest: `sha256:${'r'.repeat(64)}`,
      precondition: {
        workspaceRevision: 7,
        refName: 'feature/prd-audience',
        refHead: null,
        effectDigest: `sha256:${'a'.repeat(64)}`,
        proposalDigest: `sha256:${'b'.repeat(64)}`,
        statementDigests: [`sha256:${'c'.repeat(64)}`],
        policyDigest: `sha256:${'d'.repeat(64)}`,
      },
    },
    objects: {
      base: { kind: 'state', schema: 't3x/state/v1', digest: `sha256:${'1'.repeat(64)}` },
      result: { kind: 'state', schema: 't3x/state/v1', digest: `sha256:${'2'.repeat(64)}` },
      effect: { kind: 'effect', schema: 't3x/effect/v1', digest: `sha256:${'a'.repeat(64)}` },
      proposal: {
        kind: 'statement',
        schema: 't3x/statement/v1',
        digest: `sha256:${'b'.repeat(64)}`,
      },
      statements: [
        {
          kind: 'statement',
          schema: 't3x/statement/v1',
          digest: `sha256:${'c'.repeat(64)}`,
        },
      ],
      ...(status === 'committed'
        ? {
            commit: {
              kind: 'commit',
              schema: 't3x/commit/v2',
              digest: `sha256:${'e'.repeat(64)}`,
            },
            decision: {
              kind: 'statement',
              schema: 't3x/statement/v1',
              digest: `sha256:${'f'.repeat(64)}`,
            },
          }
        : {}),
    },
    transition: {
      mode: 'transition',
      capabilities: {
        accept: { disposition: 'allowed', reasons: [] },
        override: { disposition: 'allowed', reasons: [] },
        reject: { disposition: 'allowed', reasons: [] },
      },
      checks: {
        objectIntegrity: 'verified',
        replay: { observation: 'observed', outcomes: ['verified'] },
        validation: {
          observation: 'observed',
          outcomes: ['passed'],
          runs: [
            {
              predicate: {
                outcome: 'passed',
                schemaResource: { digest: `sha256:${'a'.repeat(64)}` },
              },
            },
          ],
        },
      },
      decision:
        status === 'reviewing'
          ? { observation: 'not_supplied' }
          : { observation: 'supplied', outcome: 'accepted' },
      history:
        status === 'committed'
          ? { observation: 'committed', commit: { id: `sha256:${'e'.repeat(64)}` } }
          : { observation: 'not_committed' },
    },
  };
}
