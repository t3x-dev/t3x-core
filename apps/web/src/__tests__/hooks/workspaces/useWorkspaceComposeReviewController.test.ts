// @vitest-environment jsdom

import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { getProjectWorkspaceStarterCandidate } from '@/data/workspaceCandidates';
import { useWorkspaceComposeReviewController } from '@/hooks/workspaces/useWorkspaceComposeReviewController';
import { deferred } from '../deferred';

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  get: vi.fn(),
  prepare: vi.fn(),
  latest: vi.fn(),
  decide: vi.fn(),
  legacy: vi.fn(),
  pins: vi.fn(),
}));
vi.mock('@/infrastructure/sharedApiClient', () => ({
  getSharedApiClient: () => ({
    workspaces: {
      get: mocks.get,
      authoring: { read: mocks.read, prepareReview: mocks.prepare },
      getLatestReviewSnapshot: mocks.latest,
    },
  }),
}));
vi.mock('@/hooks/pins/usePinsCrud', () => ({ usePinsCrud: () => ({ fetch: mocks.pins }) }));
vi.mock('@/hooks/materials/useMaterialUpload', () => ({ useMaterialUpload: () => ({}) }));
vi.mock('@/queries/workspaces', () => ({
  decideWorkspaceTransition: mocks.decide,
  reviewWorkspaceTransition: mocks.legacy,
}));

function candidate(revision = 2) {
  return {
    ...getProjectWorkspaceStarterCandidate('proj_1'),
    revision,
    hasAuthoring: true,
  };
}
const document = {
  domain: 't3x.dev/semantic-content',
  version: 1,
  content: { trees: [], relations: [] },
};
const schemaReview = {
  schema: 't3x.application/workspace-schema-review/v1',
  base: { status: 'unbound' },
  actionCount: 2,
};
const prepared = {
  view: {
    transition_id: 'trn_review',
    precondition: { workspace_revision: 2, ref_head: null },
    transition: {},
  },
  schemaReview,
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.read.mockResolvedValue({
    base: {},
    current: document,
    selected: {
      before: {},
      after: {
        ...document,
        content: {
          trees: [{ key: 'selected-action-only', slots: {}, children: [] }],
          relations: [],
        },
      },
      cards: [],
    },
    workspaceRevision: 2,
    compositionRevision: 2,
    basis: { refHead: null },
    netDiff: [],
  });
  mocks.prepare.mockResolvedValue(prepared);
  mocks.latest.mockResolvedValue({ snapshot: { snapshotId: 'rvs_review' } });
});

it('does not write a saved acknowledgement into a different project with the same Workspace ID', async () => {
  const old = deferred<ReturnType<typeof candidate>>();
  const save = vi.fn().mockReturnValue(old.promise);
  const first = candidate();
  const second = { ...first, projectId: 'proj_2' };
  const { result, rerender } = renderHook(
    ({ workspace }) =>
      useWorkspaceComposeReviewController({
        candidate: workspace,
        onDraftCommand: save,
      }),
    { initialProps: { workspace: first } }
  );
  let pending!: ReturnType<typeof result.current.updateSourceArtifact>;
  act(() => {
    pending = result.current.updateSourceArtifact(undefined);
  });
  rerender({ workspace: second });
  expect(result.current.candidate.projectId).toBe('proj_2');
  await act(async () => {
    old.resolve({ ...first, revision: 3 });
    await expect(pending).rejects.toThrow(/context changed/i);
  });
  expect(result.current.candidate.projectId).toBe('proj_2');
});

it('does not continue preparing Review after the controller unmounts', async () => {
  const old = deferred<unknown>();
  mocks.read.mockReturnValueOnce(old.promise);
  const workspace = candidate();
  const { result, unmount } = renderHook(() =>
    useWorkspaceComposeReviewController({ candidate: workspace })
  );
  let pending!: ReturnType<typeof result.current.prepareReview>;
  act(() => {
    pending = result.current.prepareReview();
  });
  unmount();
  await act(async () => {
    old.resolve({
      base: document,
      current: document,
      workspaceRevision: 2,
      compositionRevision: 2,
      basis: { refHead: null },
      netDiff: [],
    });
    expect(await pending).toBe(false);
  });
  expect(mocks.prepare).not.toHaveBeenCalled();
});

it('refuses to prepare a newer Draft than the revision the user inspected', async () => {
  const workspace = candidate();
  const { result } = renderHook(() =>
    useWorkspaceComposeReviewController({ candidate: workspace })
  );
  await act(async () => {
    expect(
      await result.current.prepareReview(undefined, {
        workspaceRevision: 1,
        compositionRevision: 1,
        basis: { refName: 'main', refHead: null, baseDigest: 'empty' },
      })
    ).toBe(false);
  });
  expect(result.current.error).toMatch(/Draft or branch changed/);
  expect(mocks.prepare).not.toHaveBeenCalled();
});

it('locks Review synchronously so two calls in one render issue one command', async () => {
  const old = deferred<unknown>();
  mocks.read.mockReturnValueOnce(old.promise);
  const workspace = candidate();
  const { result } = renderHook(() =>
    useWorkspaceComposeReviewController({ candidate: workspace })
  );
  let first!: ReturnType<typeof result.current.prepareReview>;
  let second!: ReturnType<typeof result.current.prepareReview>;
  act(() => {
    first = result.current.prepareReview();
    second = result.current.prepareReview();
  });
  expect(mocks.read).toHaveBeenCalledTimes(1);
  await act(async () => {
    old.resolve({ hasChanges: false });
    await Promise.all([first, second]);
  });
});

it('a previous Workspace completion cannot unlock the current Review', async () => {
  const old = deferred<unknown>();
  const current = deferred<unknown>();
  mocks.read.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise);
  const firstWorkspace = candidate();
  const { result, rerender } = renderHook(
    ({ workspace }) => useWorkspaceComposeReviewController({ candidate: workspace }),
    { initialProps: { workspace: firstWorkspace } }
  );
  let first!: ReturnType<typeof result.current.prepareReview>;
  let second!: ReturnType<typeof result.current.prepareReview>;
  act(() => {
    first = result.current.prepareReview();
  });
  rerender({ workspace: { ...firstWorkspace, projectId: 'proj_2' } });
  act(() => {
    second = result.current.prepareReview();
  });
  await act(async () => {
    old.resolve({ hasChanges: false });
    await first;
  });
  expect(result.current.busyAction).toBe('review.prepare');
  expect(result.current.error).toBeUndefined();
  await act(async () => {
    current.resolve({ hasChanges: false });
    await second;
  });
  expect(result.current.isBusy).toBe(false);
});

it('a decision from a previous Workspace cannot navigate or replace the current Draft', async () => {
  const onCommitted = vi.fn();
  const workspace = candidate();
  const { result, rerender } = renderHook(
    ({ selected }) =>
      useWorkspaceComposeReviewController({ candidate: selected, onYOpsCommitted: onCommitted }),
    { initialProps: { selected: workspace } }
  );
  await act(async () => {
    await result.current.prepareReview();
  });
  const response = deferred<unknown>();
  mocks.decide.mockReturnValueOnce(response.promise);
  let pending!: ReturnType<typeof result.current.decide>;
  act(() => {
    pending = result.current.decide('accepted');
  });
  const next = { ...workspace, projectId: 'proj_2' };
  rerender({ selected: next });
  await act(async () => {
    response.resolve({
      transition: {
        mode: 'transition',
        history: { observation: 'committed', commit: { id: 'old' } },
      },
      workspace,
    });
    expect(await pending).toBeNull();
  });
  expect(onCommitted).not.toHaveBeenCalled();
  expect(result.current.candidate).toEqual(next);
});
it('does not prepare an unchanged Draft even when invoked outside the disabled button', async () => {
  const workspace = candidate();
  mocks.read.mockResolvedValueOnce({
    workspaceRevision: workspace.revision,
    hasChanges: false,
    base: document,
    current: document,
  });
  const { result } = renderHook(() =>
    useWorkspaceComposeReviewController({ candidate: workspace })
  );
  await act(async () => expect(await result.current.prepareReview()).toBe(false));
  expect(result.current.error).toContain('No changes to commit');
  expect(mocks.prepare).not.toHaveBeenCalled();
  expect(mocks.legacy).not.toHaveBeenCalled();
});

it.each([
  { workspaceRevision: 3 },
  { compositionRevision: 3 },
  { synchronization: { currentRefHead: 'new-head', required: true } },
  { synchronization: { currentRefHead: 'new-head', required: false } },
])('stops Prepare when the fresh Draft differs from the inspected subject (%j)', async (change) => {
  const inspected = {
    workspaceRevision: 2,
    compositionRevision: 2,
    basis: { refName: 'main', refHead: null, baseDigest: 'base' },
    base: {},
    current: document,
    netDiff: [],
  } as unknown as WorkspaceAuthoringView;
  mocks.read.mockResolvedValueOnce({ ...inspected, ...change });
  const workspace = candidate();
  const { result } = renderHook(() =>
    useWorkspaceComposeReviewController({ candidate: workspace })
  );
  await act(async () => {
    expect(await result.current.prepareReview(undefined, inspected)).toBe(false);
  });
  expect(result.current.error).toContain('Load the latest Draft');
  expect(mocks.prepare).not.toHaveBeenCalled();
});

it('requires an explicit Schema binding before preparing the inspected Draft', async () => {
  const inspected = {
    workspaceRevision: 2,
    compositionRevision: 2,
    basis: { refName: 'main', refHead: null, baseDigest: 'base' },
    currentSchema: { status: 'unbound' },
  } as WorkspaceAuthoringView;
  mocks.read.mockResolvedValueOnce(inspected);
  const workspace = candidate();
  const { result } = renderHook(() =>
    useWorkspaceComposeReviewController({ candidate: workspace })
  );
  await act(async () => {
    expect(await result.current.prepareReview(undefined, inspected)).toBe(false);
  });
  expect(result.current.error).toContain('Bind a Schema to the draft');
  expect(mocks.prepare).not.toHaveBeenCalled();
  mocks.get.mockResolvedValueOnce({
    workspace: {
      ...candidate(3),
      schemaBindings: [{ canonicalName: 't3x/prd', version: 'v2', mode: 'pinned' }],
    },
  });
  await act(async () => {
    await result.current.refreshFromServer(3);
  });
  expect(result.current.error).toBeFalsy();
  expect(mocks.prepare).not.toHaveBeenCalled();
});

it('only opens the transition snapshot returned for the inspected Draft', async () => {
  const workspace = candidate();
  const inspected = {
    workspaceRevision: 2,
    compositionRevision: 2,
    basis: { refName: 'main', refHead: null, baseDigest: 'base' },
    base: document,
    current: document,
    netDiff: [],
  } as unknown as WorkspaceAuthoringView;
  const snapshot = {
    projectId: workspace.projectId,
    workspaceId: workspace.id,
    review: { precondition: { workspaceRevision: 2, refName: 'main', refHead: null } },
    transitionId: 'trn_review',
    snapshotId: 'rvs_review',
  };
  mocks.read.mockResolvedValue(inspected);
  mocks.latest.mockResolvedValueOnce({ snapshot: { ...snapshot, transitionId: 'different' } });
  mocks.latest.mockResolvedValueOnce({ snapshot });
  const onPrepared = vi.fn();
  const { result } = renderHook(() =>
    useWorkspaceComposeReviewController({ candidate: workspace })
  );
  await act(async () => {
    expect(await result.current.prepareReview(onPrepared, inspected)).toBe(false);
  });
  expect(onPrepared).not.toHaveBeenCalled();
  await act(async () => {
    expect(await result.current.prepareReview(onPrepared, inspected)).toBe(true);
  });
  expect(onPrepared).toHaveBeenCalledExactlyOnceWith(snapshot);
  expect(mocks.prepare.mock.calls[1]).toEqual(mocks.prepare.mock.calls[0]);
});
it('prepares the complete ordinary YAML Draft through managed Review, never a legacy fallback', async () => {
  mocks.read.mockResolvedValueOnce({
    base: {},
    current: { prd: { experiments: { owner: 'Alice' } } },
    selected: null,
    workspaceRevision: 2,
    compositionRevision: 2,
    basis: { refHead: null },
    netDiff: [{ nodeId: 'prd', path: 'prd' }],
  });
  const fallback = vi.fn();
  const workspace = candidate();
  const { result } = renderHook(() =>
    useWorkspaceComposeReviewController({ candidate: workspace, onPrepareDraft: fallback })
  );
  await act(async () => {
    expect(await result.current.prepareReview()).toBe(true);
  });
  expect(mocks.prepare).toHaveBeenCalledWith(
    'proj_1',
    expect.any(String),
    expect.objectContaining({ expected_workspace_revision: 2, expected_revision: 2 })
  );
  expect(result.current.review.content?.trees[0]?.key).toBe('prd');
  expect(fallback).not.toHaveBeenCalled();
});
it('freezes the complete application Review and invalidates it on a same-Workspace revision change', async () => {
  const { result, rerender } = renderHook(
    ({ workspace }) => useWorkspaceComposeReviewController({ candidate: workspace }),
    { initialProps: { workspace: candidate() } }
  );
  await act(async () => {
    await result.current.prepareReview();
  });
  expect(result.current.review.schemaReview).toEqual(schemaReview);
  expect(result.current.review.content?.trees).toEqual(document.content.trees);
  rerender({ workspace: candidate(3) });
  expect(result.current.review.transitionId).toBeNull();
  expect(result.current.notice).toBe('Draft changed; prepare a complete Review again.');
  await act(async () => {
    await result.current.decide('accepted');
  });
  expect(mocks.decide).not.toHaveBeenCalled();
});
it.each([
  ['trn_review', true],
  ['trn_review', false],
  ['trn_other', true],
  ['trn_other', false],
] as const)('matches the renewed Draft against %s (receipt first %s)', async (transitionId, first) => {
  const { result, rerender } = renderHook(
    ({ workspace }) => useWorkspaceComposeReviewController({ candidate: workspace }),
    { initialProps: { workspace: candidate() } }
  );
  await act(async () => {
    await result.current.prepareReview();
  });
  const renewed = {
    ...candidate(3),
    baseCommitHash: 'H1',
  };
  if (first) act(() => result.current.resolveSnapshot(transitionId, 'H1'));
  rerender({ workspace: renewed });
  if (!first) act(() => result.current.resolveSnapshot(transitionId, 'H1'));
  expect(result.current.review.transitionId).toBeNull();
  expect(result.current.notice).toBe(
    transitionId === 'trn_review' ? null : 'Draft changed; prepare a complete Review again.'
  );
});

it('does not announce an obsolete Review when an unreviewed Draft revision changes', () => {
  const { result, rerender } = renderHook(
    ({ workspace }) => useWorkspaceComposeReviewController({ candidate: workspace }),
    { initialProps: { workspace: candidate() } }
  );
  rerender({ workspace: candidate(3) });
  expect(result.current.candidate.revision).toBe(3);
  expect(result.current.review.transitionId).toBeNull();
  expect(result.current.notice).toBeNull();
});
it('discards a delayed snapshot after a concurrent edit of the same Workspace', async () => {
  let resolve!: (value: unknown) => void;
  mocks.latest.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      })
  );
  const { result, rerender } = renderHook(
    ({ workspace }) => useWorkspaceComposeReviewController({ candidate: workspace }),
    { initialProps: { workspace: candidate() } }
  );
  const onPrepared = vi.fn();
  let pending!: Promise<boolean>;
  act(() => {
    pending = result.current.prepareReview(onPrepared);
  });
  await waitFor(() => expect(mocks.latest).toHaveBeenCalled());
  rerender({ workspace: candidate(3) });
  await act(async () => {
    resolve({ snapshot: { snapshotId: 'obsolete' } });
    await pending;
  });
  expect(onPrepared).not.toHaveBeenCalled();
  expect(result.current.review.transitionId).toBeNull();
});
it('keeps a prepared Review when its server precondition matches the refreshed revision', async () => {
  const reviewResponse = deferred<typeof prepared>();
  mocks.prepare.mockReturnValueOnce(reviewResponse.promise);
  const { result, rerender } = renderHook(
    ({ workspace }) => useWorkspaceComposeReviewController({ candidate: workspace }),
    { initialProps: { workspace: candidate() } }
  );
  let pending!: Promise<boolean>;
  act(() => {
    pending = result.current.prepareReview();
  });
  await waitFor(() => expect(mocks.prepare).toHaveBeenCalled());
  rerender({ workspace: candidate(3) });
  await act(async () => {
    reviewResponse.resolve({
      ...prepared,
      view: {
        ...prepared.view,
        precondition: { ...prepared.view.precondition, workspace_revision: 3 },
      },
    });
    expect(await pending).toBe(true);
  });
  expect(result.current.review.transitionId).toBe('trn_review');
});
it('does not silently fall back to legacy Studio-style Review when the managed Draft read fails', async () => {
  mocks.read.mockRejectedValueOnce(new Error('Authoring unavailable'));
  const fallback = vi.fn();
  const workspace = candidate();
  const { result } = renderHook(() =>
    useWorkspaceComposeReviewController({ candidate: workspace, onPrepareDraft: fallback })
  );
  await act(async () => {
    await result.current.prepareReview();
  });
  expect(fallback).not.toHaveBeenCalled();
  expect(mocks.legacy).not.toHaveBeenCalled();
  expect(result.current.error).toContain('Authoring unavailable');
});

it('opens exactly the prepared snapshot without making a decision', async () => {
  const workspace = candidate();
  const onPrepared = vi.fn();
  const { result } = renderHook(() =>
    useWorkspaceComposeReviewController({ candidate: workspace })
  );
  await act(async () => {
    expect(await result.current.prepareReview(onPrepared)).toBe(true);
  });
  expect(onPrepared).toHaveBeenCalledExactlyOnceWith({ snapshotId: 'rvs_review' });
  expect(mocks.decide).not.toHaveBeenCalled();
});
it('stays in the draft when the saved review cannot be retrieved', async () => {
  mocks.latest.mockRejectedValueOnce(new Error('Snapshot unavailable'));
  const workspace = candidate();
  const onPrepared = vi.fn();
  const { result } = renderHook(() =>
    useWorkspaceComposeReviewController({ candidate: workspace })
  );
  await act(async () => {
    expect(await result.current.prepareReview(onPrepared)).toBe(false);
  });
  expect(onPrepared).not.toHaveBeenCalled();
  expect(result.current.review.reviewSnapshot).toBeNull();
  expect(result.current.error).toContain('Snapshot unavailable');
});
