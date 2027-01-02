// @vitest-environment jsdom
import { T3xApiError } from '@t3x-dev/api-client';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { composeDraftChangeCards } from '@/domain/workspaces/composeDraftChanges';
import { useComposeActivity } from '@/hooks/workspaces/useComposeActivity';
import {
  WorkspaceActivityCacheContext,
  type WorkspaceActivitySnapshot,
} from '@/hooks/workspaces/workspaceActivityCache';
import { ApiError } from '@/infrastructure/core';
import { setSessionUser } from '@/infrastructure/session';
import type { WorkspaceCandidate } from '@/types/workspaces';
import { deferred } from './deferred';

const { read, publish, publishCandidate, reconcile, prepareReconciliation, decideReconciliation } =
  vi.hoisted(() => ({
    read: vi.fn(),
    publish: vi.fn(),
    publishCandidate: vi.fn(),
    reconcile: vi.fn(),
    prepareReconciliation: vi.fn(),
    decideReconciliation: vi.fn(),
  }));
vi.mock('@/infrastructure/sharedApiClient', () => ({
  getSharedApiClient: () => ({
    workspaces: {
      authoring: {
        read,
        publish,
        publishCandidate,
        reconcile,
        prepareReconciliation,
        decideReconciliation,
      },
    },
  }),
}));

it('projects the selected recorded append into field cards', async () => {
  read.mockReset();
  const before = { items: [] };
  const action = {
    actionId: 'a1',
    sequence: 1,
    channel: 'assistant',
    actor: { kind: 'service', id: 'generator' },
    publishedAt: '2026-11-12T01:00:00Z',
    beforeRevision: 0,
    afterRevision: 1,
    operations: [
      {
        append: {
          path: 'items',
          value: { key: 'reminder', slots: { title: '提醒', priority: 'should' }, children: [] },
        },
      },
    ],
  };
  read.mockResolvedValue({
    actions: [action],
    selected: {
      action,
      cards: [],
      before,
      after: {
        items: [{ key: 'reminder', slots: { title: '提醒', priority: 'should' }, children: [] }],
      },
    },
    netDiff: [],
    nextBeforeSequence: null,
    workspaceRevision: 1,
  });
  const { result, unmount } = renderHook(() =>
    useComposeActivity({ id: 'ws', projectId: 'p' } as WorkspaceCandidate, true)
  );
  await waitFor(() => expect(result.current.operationItems?.[0]?.fields).toHaveLength(2));
  expect(result.current.operationItems?.[0]?.name).toBe('append');
  unmount();
});

it('does not let an old Workspace activity load replace the selected Workspace', async () => {
  read.mockReset();
  const old = deferred<unknown>();
  const next = {
    actions: [],
    netDiff: [],
    selected: null,
    nextBeforeSequence: null,
    workspaceRevision: 9,
  };
  read.mockReturnValueOnce(old.promise).mockResolvedValueOnce(next);
  const candidate = { id: 'same-id', projectId: 'a', revision: 1 } as WorkspaceCandidate;
  const { result, rerender, unmount } = renderHook(
    ({ workspace }) => useComposeActivity(workspace, true),
    {
      initialProps: { workspace: candidate },
    }
  );
  rerender({ workspace: { ...candidate, projectId: 'b' } });
  await waitFor(() => expect(result.current.view).toEqual(next));
  await act(async () => old.resolve({ ...next, workspaceRevision: 1 }));
  expect(result.current.view).toEqual(next);
  unmount();
});

it('only the latest activity refresh can finish loading or update the projection', async () => {
  read.mockReset();
  const old = deferred<unknown>();
  const latest = deferred<unknown>();
  read.mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise);
  const candidate = { id: 'ws', projectId: 'p', revision: 1 } as WorkspaceCandidate;
  const { result, unmount } = renderHook(() => useComposeActivity(candidate, true));
  let pending!: ReturnType<typeof result.current.loadLatest>;
  act(() => {
    pending = result.current.loadLatest();
  });
  const view = {
    actions: [],
    netDiff: [],
    selected: null,
    nextBeforeSequence: null,
    workspaceRevision: 1,
  };
  await act(async () => old.resolve(view));
  expect(result.current.view).toBeNull();
  expect(result.current.loading).toBe(true);
  await act(async () => {
    latest.resolve({ ...view, workspaceRevision: 2 });
    await pending;
  });
  expect(result.current.view?.workspaceRevision).toBe(2);
  expect(result.current.loading).toBe(false);
  unmount();
});

it('still shows the latest Draft when a background read replaces the one that was asked for', async () => {
  read.mockReset();
  const initial = { actions: [], selected: null, nextBeforeSequence: null, workspaceRevision: 1 };
  read.mockResolvedValue(initial);
  const workspace = { id: 'ws', projectId: 'p', revision: 1 } as WorkspaceCandidate;
  const { result, rerender } = renderHook(({ candidate }) => useComposeActivity(candidate, true), {
    initialProps: { candidate: workspace },
  });
  await waitFor(() => expect(result.current.view).toEqual(initial));
  read.mockReturnValueOnce(deferred<unknown>().promise);
  act(() => void result.current.loadLatest());
  // The list of workspaces notices the new version first, and reads the Draft again.
  const latest = { ...initial, workspaceRevision: 2 };
  read.mockResolvedValue(latest);
  rerender({ candidate: { ...workspace, revision: 2 } });
  await waitFor(() => expect(result.current.view).toEqual(latest));
  expect(result.current.newActivity).toBeNull();
  // Later versions wait for the person again.
  read.mockResolvedValue({ ...initial, workspaceRevision: 3 });
  rerender({ candidate: { ...workspace, revision: 3 } });
  await waitFor(() => expect(result.current.newActivity?.workspaceRevision).toBe(3));
  expect(result.current.view).toEqual(latest);
});

it('waits for the answer to a commit when the new version is announced first', async () => {
  read.mockReset();
  const initial = { actions: [], selected: null, nextBeforeSequence: null, workspaceRevision: 1 };
  read.mockResolvedValue(initial);
  const workspace = { id: 'ws', projectId: 'p', revision: 1 } as WorkspaceCandidate;
  const { result, rerender } = renderHook(({ candidate }) => useComposeActivity(candidate, true), {
    initialProps: { candidate: workspace },
  });
  await waitFor(() => expect(result.current.view).toEqual(initial));
  act(() => result.current.hold(true));
  expect(result.current.held).toBe(true);
  const committed = { ...initial, workspaceRevision: 2 };
  read.mockClear();
  read.mockResolvedValue(committed);
  rerender({ candidate: { ...workspace, revision: 2 } });
  expect(read).not.toHaveBeenCalled();
  expect(result.current.newActivity).toBeNull();
  // The answer arrives. The page asks for its own new version, and only once.
  await act(async () => void (await result.current.loadLatest()));
  act(() => result.current.hold(false));
  expect(result.current.view).toEqual(committed);
  expect(result.current.newActivity).toBeNull();
  expect(result.current.held).toBe(false);
  expect(read).toHaveBeenCalledTimes(1);
});

it('announces the missed version when the commit did not go through', async () => {
  read.mockReset();
  const initial = { actions: [], selected: null, nextBeforeSequence: null, workspaceRevision: 1 };
  read.mockResolvedValue(initial);
  const workspace = { id: 'ws', projectId: 'p', revision: 1 } as WorkspaceCandidate;
  const { result, rerender } = renderHook(({ candidate }) => useComposeActivity(candidate, true), {
    initialProps: { candidate: workspace },
  });
  await waitFor(() => expect(result.current.view).toEqual(initial));
  act(() => result.current.hold(true));
  const other = { ...initial, workspaceRevision: 2 };
  read.mockResolvedValue(other);
  rerender({ candidate: { ...workspace, revision: 2 } });
  act(() => result.current.hold(false));
  await waitFor(() => expect(result.current.newActivity).toEqual(other));
  expect(result.current.view).toEqual(initial);
});

it('holds the inspected Review revision until the user loads the newer Draft', async () => {
  read.mockReset();
  const initial = {
    actions: [],
    selected: null,
    nextBeforeSequence: null,
    workspaceRevision: 1,
  };
  read.mockResolvedValue(initial);
  const workspace = { id: 'ws', projectId: 'p', revision: 1 } as WorkspaceCandidate;
  const { result, rerender } = renderHook(({ candidate }) => useComposeActivity(candidate, true), {
    initialProps: { candidate: workspace },
  });
  await waitFor(() => expect(result.current.view).toEqual(initial));
  const latest = { ...initial, workspaceRevision: 2 };
  read.mockResolvedValue(latest);
  rerender({ candidate: { ...workspace, revision: 2 } });
  await waitFor(() => expect(result.current.newActivity).toEqual(latest));
  expect(result.current.view).toEqual(initial);
  await act(async () => result.current.loadLatest());
  expect(result.current.view).toEqual(latest);
});

it('invalidates node pagination when a different node is selected', async () => {
  read.mockReset();
  const view = { actions: [], selected: null, nextBeforeSequence: null, workspaceRevision: 1 };
  read.mockResolvedValueOnce(view);
  const { result, unmount } = renderHook(() =>
    useComposeActivity({ id: 'ws', projectId: 'p' } as WorkspaceCandidate, true)
  );
  await waitFor(() => expect(result.current.loading).toBe(false));
  const entries = Array.from({ length: 20 }, (_, sequence) => ({ sequence }));
  read.mockResolvedValueOnce({ ...view, node: { id: 'a', entries } });
  await act(async () => result.current.inspectNode('a'));
  const older = deferred<unknown>();
  read
    .mockReturnValueOnce(older.promise)
    .mockResolvedValueOnce({ ...view, node: { id: 'b', entries: [{ sequence: 40 }] } });
  let pending!: ReturnType<typeof result.current.loadOlderNode>;
  act(() => {
    pending = result.current.loadOlderNode('a');
  });
  await act(async () => result.current.inspectNode('b'));
  await act(async () => {
    older.resolve({ ...view, node: { id: 'a', entries: [{ sequence: -1 }] } });
    await pending;
  });
  expect(result.current.node).toEqual({ id: 'b', entries: [{ sequence: 40 }] });
  unmount();
});

it('clears node selection and ignores its late response when switching Workspace', async () => {
  read.mockReset();
  const view = { actions: [], selected: null, nextBeforeSequence: null, workspaceRevision: 1 };
  read.mockResolvedValue(view);
  const candidate = { id: 'a', projectId: 'p' } as WorkspaceCandidate;
  const { result, rerender, unmount } = renderHook(
    ({ workspace }) => useComposeActivity(workspace, true),
    {
      initialProps: { workspace: candidate },
    }
  );
  await waitFor(() => expect(result.current.loading).toBe(false));
  const node = deferred<unknown>();
  read.mockReturnValueOnce(node.promise);
  let pending!: ReturnType<typeof result.current.inspectNode>;
  act(() => {
    pending = result.current.inspectNode('node-a');
  });
  rerender({ workspace: { ...candidate, id: 'b' } });
  expect(result.current.nodeLoading).toBe(false);
  await act(async () => {
    node.resolve({ ...view, node: { entries: [] } });
    expect(await pending).toBeNull();
  });
  expect(result.current.node).toBeNull();
  unmount();
});

it('syncs using fresh preconditions and preserves the visible Draft if reconciliation conflicts', async () => {
  read.mockReset();
  reconcile.mockReset();
  const old = {
    actions: [],
    netDiff: [],
    selected: null,
    nextBeforeSequence: null,
    workspaceRevision: 2,
    compositionRevision: 0,
    synchronization: { required: true, currentRefHead: 'head-b' },
  };
  read.mockResolvedValue(old);
  const candidate = { id: 'ws', projectId: 'p', revision: 1 } as WorkspaceCandidate;
  const { result, unmount } = renderHook(() => useComposeActivity(candidate, true));
  await waitFor(() => expect(result.current.view).toEqual(old));
  reconcile.mockRejectedValueOnce(new Error('Overlapping changes'));
  await act(async () => {
    expect(await result.current.reconcile()).toBe(false);
  });
  expect(result.current.view).toEqual(old);
  expect(result.current.reconciliationError).toBe('Overlapping changes');
  const next = {
    ...old,
    workspaceRevision: 3,
    synchronization: { required: false, currentRefHead: 'head-b' },
  };
  reconcile.mockImplementationOnce(async () => {
    read.mockResolvedValue(next);
  });
  await act(async () => {
    expect(await result.current.reconcile()).toBe(true);
  });
  expect(reconcile).toHaveBeenLastCalledWith(
    'p',
    'ws',
    expect.objectContaining({ expected_workspace_revision: 2, expected_ref_head: 'head-b' })
  );
  expect(result.current.view).toEqual(next);
  unmount();
});

it('previews branch advancement before an explicit adopt decision', async () => {
  read.mockReset();
  prepareReconciliation.mockReset();
  decideReconciliation.mockReset();
  const stale = {
    actions: [],
    netDiff: [],
    selected: null,
    nextBeforeSequence: null,
    workspaceRevision: 4,
    compositionRevision: 1,
    basis: { refName: 'main', refHead: 'head-a', baseDigest: 'base-a' },
    synchronization: { required: true, currentRefHead: 'head-b' },
  };
  const current = {
    ...stale,
    workspaceRevision: 5,
    basis: { ...stale.basis, refHead: 'head-b' },
    synchronization: { required: false, currentRefHead: 'head-b' },
  };
  read.mockResolvedValue(stale);
  const preview = {
    schema: 't3x.application/workspace-reconciliation-preparation/v1',
    preparationDigest: `sha256:${'a'.repeat(64)}`,
    workspaceRevision: 4,
    refName: 'main',
    baseHead: 'head-a',
    currentRefHead: 'head-b',
    base: { title: 'base' },
    ours: { title: 'ours' },
    theirs: { title: 'base', status: 'live' },
    merged: { title: 'ours', status: 'live' },
    conflicts: [],
  };
  prepareReconciliation.mockResolvedValue(preview);
  const candidate = { id: 'ws', projectId: 'p', revision: 4 } as WorkspaceCandidate;
  const { result, unmount } = renderHook(() => useComposeActivity(candidate, true));
  await waitFor(() => expect(result.current.view).toEqual(stale));
  await act(async () => {
    expect(await result.current.prepareReconciliation()).toEqual(preview);
  });
  expect(result.current.reconciliationPreview).toEqual(preview);
  expect(prepareReconciliation).toHaveBeenCalledWith('p', 'ws', {
    expected_workspace_revision: 4,
    expected_ref_head: 'head-b',
  });
  decideReconciliation.mockImplementationOnce(async () => {
    read.mockResolvedValue(current);
    return { kind: 'reconciled' };
  });
  await act(async () => {
    expect(await result.current.decideReconciliation('adopt')).toBe(true);
  });
  expect(decideReconciliation).toHaveBeenCalledWith(
    'p',
    'ws',
    expect.objectContaining({
      expected_workspace_revision: 4,
      expected_ref_head: 'head-b',
      preparation_digest: preview.preparationDigest,
      action: 'adopt',
    })
  );
  expect(result.current.reconciliationPreview).toBeNull();
  expect(result.current.view).toEqual(current);
  unmount();
});

it('recognizes only the acknowledged local sync when a competing read supersedes the refresh', async () => {
  const view = {
    actions: [],
    netDiff: [],
    selected: null,
    nextBeforeSequence: null,
    workspaceRevision: 4,
    compositionRevision: 0,
    basis: { refName: 'main', refHead: 'old' },
    synchronization: { required: true, currentRefHead: 'next' },
  };
  read.mockReset().mockResolvedValue(view);
  const candidate = { id: 'ws', projectId: 'p', revision: 4 } as WorkspaceCandidate;
  const { result, unmount } = renderHook(() => useComposeActivity(candidate, true));
  await waitFor(() => expect(result.current.view).toEqual(view));
  const local = {
    expected_revision: 0,
    expected_ref_head: 'old',
    operations: [{ set: { path: 'title', value: 'mine' } }],
  };
  const preview = {
    workspaceRevision: 4,
    currentRefHead: 'next',
    preparationDigest: 'prepared',
    conflicts: [],
  };
  prepareReconciliation.mockReset().mockResolvedValue(preview);
  await act(async () => {
    await result.current.prepareReconciliation(undefined, local);
  });
  expect(prepareReconciliation).toHaveBeenCalledWith(
    'p',
    'ws',
    expect.objectContaining({ local_changes: local })
  );
  const ack = { kind: 'reconciled', preparationDigest: 'prepared', workspaceRevision: 5 };
  decideReconciliation
    .mockReset()
    .mockResolvedValueOnce({ ...ack, preparationDigest: 'unrelated' })
    .mockResolvedValue(ack);
  await act(async () => {
    expect(await result.current.decideReconciliation('adopt', undefined, local)).toBe(false);
  });
  expect(result.current.reconciliationPreview).toEqual(preview);
  let release!: () => void;
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  const synced = {
    ...view,
    workspaceRevision: 5,
    basis: { ...view.basis, refHead: 'next' },
    synchronization: { required: false, currentRefHead: 'next' },
  };
  read
    .mockImplementationOnce(async () => {
      await delayed;
      return view;
    })
    .mockResolvedValue(synced);
  await act(async () => {
    const pending = result.current.decideReconciliation('adopt', undefined, local);
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(3));
    await result.current.loadLatest(true);
    release();
    expect(await pending).toBe(true);
  });
  expect(decideReconciliation.mock.calls[1][2]).toMatchObject({
    local_changes: local,
    request_id: decideReconciliation.mock.calls[0][2].request_id,
  });
  expect(result.current.view).toEqual(synced);
  expect(result.current.newActivity).toBeNull();
  read.mockResolvedValue({ ...synced, workspaceRevision: 6 });
  await act(async () => {
    await result.current.loadLatest(true);
  });
  expect(result.current.newActivity?.workspaceRevision).toBe(6);
  unmount();
});

it('sends every selected structured conflict to the explicit resolve decision', async () => {
  read.mockReset();
  prepareReconciliation.mockReset();
  decideReconciliation.mockReset();
  const stale = {
    actions: [],
    netDiff: [],
    selected: null,
    nextBeforeSequence: null,
    workspaceRevision: 6,
    compositionRevision: 2,
    basis: { refName: 'main', refHead: 'head-a', baseDigest: 'base-a' },
    synchronization: { required: true, currentRefHead: 'head-b' },
  };
  const current = {
    ...stale,
    workspaceRevision: 7,
    basis: { ...stale.basis, refHead: 'head-b' },
    synchronization: { required: false, currentRefHead: 'head-b' },
  };
  const conflictId = `sha256:${'d'.repeat(64)}`;
  const preview = {
    schema: 't3x.application/workspace-reconciliation-preparation/v1',
    preparationDigest: `sha256:${'a'.repeat(64)}`,
    workspaceRevision: 6,
    refName: 'main',
    baseHead: 'head-a',
    currentRefHead: 'head-b',
    base: { priority: 'must' },
    ours: { priority: 'should' },
    theirs: { priority: 'could' },
    merged: { priority: 'should' },
    conflicts: [
      {
        id: conflictId,
        path: '/priority',
        kind: 'value',
        base: { source: 'base', present: true, value: 'must' },
        ours: { source: 'workspace_draft', present: true, value: 'should' },
        theirs: { source: 'branch', present: true, value: 'could' },
      },
    ],
  } as const;
  read.mockResolvedValue(stale);
  prepareReconciliation.mockResolvedValue(preview);
  const candidate = { id: 'ws', projectId: 'p', revision: 6 } as WorkspaceCandidate;
  const { result, unmount } = renderHook(() => useComposeActivity(candidate, true));
  await waitFor(() => expect(result.current.view).toEqual(stale));
  await act(async () => {
    await result.current.prepareReconciliation();
  });
  decideReconciliation.mockRejectedValueOnce(
    new T3xApiError('WORKSPACE_RECONCILIATION_VALIDATION_FAILED', 'Invalid resolution', 409, {
      issues: [{ path: '/priority', message: 'Select a permitted priority.' }],
    })
  );
  const invalid = [{ conflict_id: conflictId, choice: 'custom' as const, value: 'critical' }];
  await act(async () => {
    expect(await result.current.decideReconciliation('resolve', invalid)).toBe(false);
  });
  expect(decideReconciliation).toHaveBeenCalledWith(
    'p',
    'ws',
    expect.objectContaining({ resolutions: invalid })
  );
  expect(result.current.reconciliationError).toContain('/priority: Select a permitted priority.');
  expect(result.current.reconciliationPreview).toEqual(preview);
  expect(result.current.view).toEqual(stale);
  decideReconciliation.mockImplementationOnce(async () => {
    read.mockResolvedValue(current);
    return { kind: 'resolved' };
  });
  const resolutions = [{ conflict_id: conflictId, choice: 'ours' as const }];
  await act(async () => {
    expect(await result.current.decideReconciliation('resolve', resolutions)).toBe(true);
  });
  expect(decideReconciliation).toHaveBeenCalledWith('p', 'ws', {
    request_id: expect.any(String),
    expected_workspace_revision: 6,
    expected_ref_head: 'head-b',
    preparation_digest: preview.preparationDigest,
    action: 'resolve',
    resolutions,
  });
  expect(result.current.view).toEqual(current);
  unmount();
});

it('announces a newer revision without replacing the inspected Draft', async () => {
  const first = {
    actions: [],
    netDiff: [],
    selected: null,
    nextBeforeSequence: null,
    workspaceRevision: 1,
  };
  read.mockResolvedValueOnce(first);
  const candidate = { id: 'ws-a', projectId: 'p', revision: 1 } as WorkspaceCandidate;
  const { result, rerender, unmount } = renderHook(
    ({ workspace }) => useComposeActivity(workspace, true),
    { initialProps: { workspace: candidate } }
  );
  await waitFor(() => expect(result.current.view?.workspaceRevision).toBe(1));
  const visible = result.current.view;
  let resolveRefresh!: (value: typeof first) => void;
  read.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveRefresh = resolve;
      })
  );
  rerender({ workspace: { ...candidate, revision: 2 } });
  expect(result.current.view).toBe(visible);
  expect(result.current.loading).toBe(true);
  await act(async () => {
    resolveRefresh({ ...first, workspaceRevision: 2 });
  });
  expect(result.current.view).toBe(visible);
  expect(result.current.newActivity?.workspaceRevision).toBe(2);
  read.mockResolvedValueOnce({ ...first, workspaceRevision: 2 });
  await act(async () => {
    await result.current.loadLatest();
  });
  expect(result.current.view?.workspaceRevision).toBe(2);
  read.mockImplementationOnce(() => new Promise(() => {}));
  rerender({ workspace: { ...candidate, id: 'ws-b' } });
  expect(result.current.view).toBeNull();
  unmount();
});

it.each([
  'published',
  'reused',
  'no_change',
])('acknowledges %s before refresh and rejects a read older than the receipt', async (kind) => {
  const first = {
    actions: [],
    netDiff: [],
    selected: null,
    nextBeforeSequence: null,
    workspaceRevision: 1,
    compositionRevision: 1,
    basis: { refHead: null },
  };
  const refresh = deferred<unknown>();
  const outcome = {
    kind,
    ...(kind === 'no_change'
      ? { receipt: { actionId: 'save-1', outcome: 'no_change' } }
      : { action: { actionId: 'save-1', beforeRevision: 1, operations: [] } }),
    workspaceRevision: kind === 'no_change' ? 1 : 2,
    compositionRevision: kind === 'no_change' ? 1 : 2,
  };
  read.mockReset().mockResolvedValueOnce(first).mockReturnValueOnce(refresh.promise);
  publish.mockReset().mockResolvedValueOnce(outcome);
  const workspace = { id: 'ws', projectId: 'p', revision: 1 } as WorkspaceCandidate;
  const { result } = renderHook(() => useComposeActivity(workspace, true));
  await waitFor(() => expect(result.current.view).toEqual(first));
  await act(async () => {
    await expect(result.current.publish({ request_id: 'save-1', operations: [] })).resolves.toEqual(
      outcome
    );
  });
  expect(result.current.awaitingPublishRefresh).toBe(true);
  await act(async () => refresh.reject(new Error('Read failed')));
  expect(result.current.error).toBe('Read failed');
  expect(result.current.savedWorkspaceRevision).toBe(outcome.workspaceRevision);
  read.mockResolvedValueOnce({
    ...first,
    workspaceRevision: outcome.workspaceRevision + 1,
    compositionRevision: 0,
  });
  await act(async () => {
    await expect(result.current.loadLatest()).rejects.toThrow('older than the confirmed save');
  });
  expect(result.current.awaitingPublishRefresh).toBe(true);
  read.mockResolvedValueOnce({ ...first, ...outcome });
  await act(async () => {
    await result.current.loadLatest();
  });
  expect(result.current.awaitingPublishRefresh).toBe(false);
  expect(publish).toHaveBeenCalledTimes(1);
});

it('accepts a newer Content epoch at the same branch head after a confirmed save', async () => {
  const first = {
    actions: [],
    netDiff: [],
    selected: null,
    nextBeforeSequence: null,
    workspaceRevision: 1,
    compositionRevision: 1,
    basis: { refHead: null, contentEpoch: 'original' },
  };
  const outcome = {
    kind: 'published',
    workspaceRevision: 2,
    compositionRevision: 2,
    action: { actionId: 'save', beforeRevision: 1, operations: [] },
  };
  read
    .mockReset()
    .mockResolvedValueOnce(first)
    .mockResolvedValueOnce({ ...first, ...outcome });
  publish.mockReset().mockResolvedValueOnce(outcome);
  const workspace = { id: 'ws', projectId: 'p', revision: 1 } as WorkspaceCandidate;
  const { result } = renderHook(() => useComposeActivity(workspace, true));
  await waitFor(() => expect(result.current.view).toEqual(first));
  await act(async () => {
    await result.current.publish({ request_id: 'save', operations: [] });
  });
  const reset = {
    ...first,
    workspaceRevision: 3,
    compositionRevision: 0,
    basis: { refHead: null, contentEpoch: 'reset' },
  };
  read.mockResolvedValueOnce(reset);
  await act(async () => {
    await result.current.loadLatest();
  });
  expect(result.current.view).toEqual(reset);
});

it.each([
  'switch',
  'revocation',
])('isolates a confirmed save and its delayed reads after %s', async (change) => {
  const first = {
    actions: [],
    netDiff: [],
    selected: null,
    nextBeforeSequence: null,
    workspaceRevision: 1,
    compositionRevision: 1,
    basis: { refHead: null },
    current: { title: 'private workspace' },
  };
  const late = deferred<unknown>();
  const outcome = {
    kind: 'published',
    workspaceRevision: 2,
    compositionRevision: 2,
    action: { actionId: 'save', beforeRevision: 1, operations: [] },
  };
  read.mockReset().mockResolvedValueOnce(first).mockReturnValueOnce(late.promise);
  publish.mockReset().mockResolvedValueOnce(outcome);
  const workspace = { id: 'ws', projectId: 'p', revision: 1 } as WorkspaceCandidate;
  const { result, rerender } = renderHook((candidate) => useComposeActivity(candidate, true), {
    initialProps: workspace,
  });
  await waitFor(() => expect(result.current.view).toEqual(first));
  await act(async () => {
    await result.current.publish({ request_id: 'save', operations: [] });
  });
  expect(result.current.awaitingPublishRefresh).toBe(true);
  if (change === 'switch') {
    read.mockResolvedValueOnce({ ...first, current: { title: 'next workspace' } });
    rerender({ ...workspace, id: 'next' });
    await waitFor(() => expect(result.current.view?.current).toEqual({ title: 'next workspace' }));
  } else {
    read.mockRejectedValueOnce(new T3xApiError('FORBIDDEN', 'Access revoked', 403));
    await act(async () => {
      await expect(result.current.loadLatest(true)).rejects.toThrow('Access revoked');
    });
    expect(result.current.view).toBeNull();
  }
  await act(async () => late.resolve({ ...first, ...outcome }));
  expect(result.current.view?.current).not.toEqual(first.current);
  expect(result.current.awaitingPublishRefresh).toBe(false);
  expect(result.current.savedWorkspaceRevision).toBeUndefined();
  expect(publish).toHaveBeenCalledOnce();
});

it('keeps one Draft activity poll in flight when a reply takes multiple intervals', async () => {
  read.mockReset();
  const interval = vi.spyOn(window, 'setInterval');
  const first = {
    actions: [],
    netDiff: [],
    selected: null,
    nextBeforeSequence: null,
    workspaceRevision: 1,
    compositionRevision: 0,
  };
  read.mockResolvedValue(first);
  const candidate = { id: 'ws', projectId: 'p', revision: 1 } as WorkspaceCandidate;
  const view = renderHook(() => useComposeActivity(candidate, true));
  try {
    await waitFor(() => expect(view.result.current.view).toEqual(first));
    const poll = interval.mock.calls.find(([, delay]) => delay === 5000)?.[0] as () => void;
    let finish!: (value: typeof first) => void;
    read.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    act(() => {
      poll();
      poll();
    });
    expect(read).toHaveBeenCalledTimes(2);
    await act(async () => finish(first));
    await act(async () => poll());
    expect(read).toHaveBeenCalledTimes(3);
  } finally {
    view.unmount();
    interval.mockRestore();
  }
});

it('detects branch-head changes even when the composition revision stays at zero', async () => {
  read.mockReset();
  const interval = vi.spyOn(window, 'setInterval');
  const first = {
    actions: [],
    netDiff: [],
    selected: null,
    nextBeforeSequence: null,
    workspaceRevision: 1,
    compositionRevision: 0,
    synchronization: { currentRefHead: 'a', required: false },
  };
  read.mockResolvedValue(first);
  const candidate = { id: 'ws', projectId: 'p', revision: 1 } as WorkspaceCandidate;
  const { result, unmount } = renderHook(() => useComposeActivity(candidate, true));
  try {
    await waitFor(() => expect(result.current.view).toEqual(first));
    const poll = interval.mock.calls.find(([, delay]) => delay === 5000)?.[0] as () => void;
    const next = { ...first, synchronization: { currentRefHead: 'b', required: true } };
    read.mockResolvedValue(next);
    await act(async () => {
      poll?.();
    });
    expect(result.current.newActivity).toEqual(next);
    expect(result.current.view).toEqual(first);
  } finally {
    unmount();
    interval.mockRestore();
  }
});

it('keeps the selected field path when a historical action expands into several fields', async () => {
  read.mockReset();
  const action = {
    actionId: 'a1',
    sequence: 1,
    beforeRevision: 0,
    afterRevision: 1,
    channel: 'import',
    actor: { id: 'human:local-user', kind: 'human' },
    publishedAt: '2026-10-09T11:00:00Z',
    operations: [],
    reason: 'Imported draft',
  };
  const card = {
    nodeId: 'content-node',
    path: 'content',
    after: {
      trees: [
        {
          key: 'prd',
          slots: { title: 'Release' },
          children: [{ key: 'requirement', slots: { title: 'Approval' }, children: [] }],
        },
      ],
      relations: [],
    },
  };
  read.mockResolvedValue({
    actions: [action],
    netDiff: [card],
    selected: { action, cards: [card] },
    nextBeforeSequence: null,
    workspaceRevision: 1,
    compositionRevision: 1,
    node: null,
  });
  const candidate = { id: 'ws-a', projectId: 'p', revision: 1 } as WorkspaceCandidate;
  const { result, unmount } = renderHook(() => useComposeActivity(candidate, true));
  await waitFor(() => expect(result.current.loading).toBe(false));
  await act(async () => {
    const selected = await result.current.selectActionNode(
      'a1',
      'content-node',
      'content/trees/[key=prd]/slots/title'
    );
    expect(selected?.operation).toMatchObject({
      id: 'content-node',
      path: 'content/trees/[key=prd]/slots/title',
      afterValue: 'Release',
    });
  });
  unmount();
});

it('projects scalar history and the net draft onto their snapshot object while preserving API identities', async () => {
  read.mockReset();
  const path = 'tasks/[key=plane]';
  const task = { key: 'plane', slots: { goal: '开飞机', done: false }, children: [] };
  const after = { ...task, slots: { ...task.slots, done: true } };
  const action = {
    actionId: 'a1',
    sequence: 1,
    beforeRevision: 0,
    afterRevision: 1,
    channel: 'manual',
    actor: { id: 'human:local-user', kind: 'human' },
    publishedAt: '2026-10-12T08:00:00Z',
    operations: [],
    reason: 'Complete task',
  };
  const field = {
    nodeId: 'actual-done-id',
    path: `${path}/slots/done`,
    before: false,
    after: true,
  };
  read.mockResolvedValue({
    actions: [action],
    netDiff: [field],
    selected: { action, cards: [field], before: { tasks: [task] }, after: { tasks: [after] } },
    base: { tasks: [task] },
    current: { tasks: [after] },
    nextBeforeSequence: null,
    workspaceRevision: 1,
    compositionRevision: 1,
    node: null,
  });
  const { result, unmount } = renderHook(() =>
    useComposeActivity({ id: 'ws', projectId: 'p', revision: 1 } as WorkspaceCandidate, true)
  );
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.cards.a1).toHaveLength(1);
  expect(result.current.cards.a1[0]).toMatchObject({
    nodeId: 'actual-done-id',
    path,
    before: task,
    after,
  });
  expect(
    composeDraftChangeCards(
      result.current.view!.netDiff,
      result.current.view?.base,
      result.current.view?.current
    )[0].path
  ).toBe(path);
  expect(result.current.view?.netDiff[0]).toEqual(field);
  await act(async () => {
    const selected = await result.current.selectActionNode('a1', 'actual-done-id', path);
    expect(selected?.operation).toMatchObject({
      id: 'actual-done-id',
      path,
      beforeValue: task,
      afterValue: after,
    });
  });
  expect(result.current.inspectedAction?.actionId).toBe('a1');
  expect(read).toHaveBeenLastCalledWith('p', 'ws', { action_id: 'a1', node_id: 'actual-done-id' });
  unmount();
});

it('shows a cached saved Draft on return and removes it when revalidation denies access', async () => {
  const cache = { current: null as WorkspaceActivitySnapshot | null };
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(WorkspaceActivityCacheContext.Provider, { value: cache }, children);
  const candidate = {
    id: 'ws',
    projectId: 'p',
    targetBranch: 'main',
    baseCommitHash: null,
    revision: 5,
  } as WorkspaceCandidate;
  const saved = {
    actions: [],
    netDiff: [],
    selected: null,
    nextBeforeSequence: null,
    compositionRevision: 1,
    workspaceRevision: 5,
  };

  read.mockReset().mockResolvedValueOnce(saved);
  const first = renderHook(() => useComposeActivity(candidate, true), { wrapper });
  await waitFor(() => expect(first.result.current.view).toEqual(saved));
  first.unmount();

  read.mockReturnValueOnce(deferred<unknown>().promise);
  const newer = renderHook(() => useComposeActivity({ ...candidate, revision: 6 }, true), {
    wrapper,
  });
  expect(newer.result.current.view).toBeNull();
  newer.unmount();

  const revalidation = deferred<unknown>();
  read.mockReturnValueOnce(revalidation.promise);
  const next = renderHook(() => useComposeActivity(candidate, true), { wrapper });
  expect(next.result.current.view).toEqual(saved);
  await act(async () => revalidation.reject(new T3xApiError('FORBIDDEN', 'Access expired', 403)));
  expect(next.result.current.view).toBeNull();
  expect(next.result.current.error).toBe('Access expired');
  expect(cache.current).toBeNull();
  next.unmount();
});

it.each([
  ['timeout', true],
  ['timeout', false],
  ['disconnect', true],
  ['mismatch', false],
] as const)('looks up the exact publication after a %s (confirmed: %s)', async (failure, matches) => {
  const initial = {
    actions: [],
    selected: null,
    netDiff: [],
    nextBeforeSequence: null,
    workspaceRevision: 1,
    compositionRevision: 0,
  };
  const action = {
    actionId: 'publication',
    sequence: 1,
    beforeRevision: 0,
    afterRevision: 1,
    operations: [],
    generation: { transitionId: matches ? 'candidate' : 'other' },
  };
  read
    .mockReset()
    .mockResolvedValueOnce(initial)
    .mockResolvedValueOnce({
      ...initial,
      workspaceRevision: 2,
      compositionRevision: 1,
      selected: { action, cards: [] },
    })
    .mockResolvedValue(initial);
  publishCandidate.mockReset();
  if (failure === 'mismatch') publishCandidate.mockResolvedValueOnce({ kind: 'published', action });
  else
    publishCandidate.mockRejectedValueOnce(
      failure === 'timeout'
        ? new ApiError('TIMEOUT', 'Request timed out')
        : new TypeError('Connection lost')
    );
  const { result, unmount } = renderHook(() =>
    useComposeActivity({ id: 'ws', projectId: 'p' } as WorkspaceCandidate, true)
  );
  await waitFor(() => expect(result.current.view).toEqual(initial));
  const confirming = vi.fn();
  await act(async () => {
    const save = result.current.publishCandidate('candidate', 'publication', confirming);
    if (matches) await expect(save).resolves.toMatchObject({ kind: 'reused', action });
    else await expect(save).rejects.toMatchObject({ code: 'TIMEOUT' });
  });
  expect(confirming).toHaveBeenCalledOnce();
  expect(read).toHaveBeenCalledWith('p', 'ws', { action_id: 'publication', limit: 1 });
  expect(publishCandidate).toHaveBeenCalledExactlyOnceWith('p', 'ws', 'candidate', {
    request_id: 'publication',
  });
  unmount();
});

it('offers a renewed Workspace with a new base even when its Content revision restarts at zero', async () => {
  const first = {
    actions: [],
    netDiff: [],
    selected: null,
    nextBeforeSequence: null,
    workspaceRevision: 2,
    compositionRevision: 1,
    basis: { refHead: null },
    current: { title: 'original' },
  };
  const renewed = {
    ...first,
    workspaceRevision: 4,
    compositionRevision: 0,
    basis: { refHead: 'C2' },
    current: { title: 'committed' },
  };
  read.mockReset().mockResolvedValueOnce(first).mockResolvedValue(renewed);
  publish.mockReset().mockResolvedValueOnce({
    kind: 'published',
    workspaceRevision: 3,
    compositionRevision: 2,
    action: { actionId: 'save', beforeRevision: 1, operations: [] },
  });
  const candidate = { id: 'ws', projectId: 'p', revision: 2 } as WorkspaceCandidate;
  const { result } = renderHook(() => useComposeActivity(candidate, true));
  await waitFor(() => expect(result.current.view).toEqual(first));
  await act(async () => {
    await result.current.publish({ request_id: 'save', operations: [] });
  });
  expect(result.current.awaitingPublishRefresh).toBe(true);
  expect(result.current.newActivity).toEqual(renewed);
  expect(result.current.view).toEqual(first);
  await act(async () => {
    await result.current.loadLatest();
  });
  expect(result.current.awaitingPublishRefresh).toBe(false);
  expect(result.current.view).toEqual(renewed);
  expect(publish).toHaveBeenCalledOnce();
});

it.each([
  'wrong ID',
  'wrong edits',
  'missing no-change receipt',
])('does not confirm a save with %s', async (failure) => {
  const first = {
    workspaceRevision: 1,
    compositionRevision: 1,
    basis: { refHead: null },
    current: {},
    actions: [],
    nextBeforeSequence: null,
  };
  read.mockReset().mockResolvedValue(first);
  const input = { request_id: 'manual-a', operations: [{ set: { path: 'a', value: 1 } }] };
  publish.mockReset().mockResolvedValue({
    kind: failure === 'missing no-change receipt' ? 'no_change' : 'published',
    workspaceRevision: 2,
    compositionRevision: 2,
    action: {
      actionId: failure === 'wrong ID' ? 'manual-other' : input.request_id,
      beforeRevision: 1,
      operations: failure === 'wrong edits' ? [] : input.operations,
    },
  });
  const { result, unmount } = renderHook(() =>
    useComposeActivity({ id: 'w', projectId: 'p' } as WorkspaceCandidate, true)
  );
  await waitFor(() => expect(result.current.view).toBeTruthy());
  await act(async () => {
    await expect(result.current.publish(input)).rejects.toThrow(/does not match/);
  });
  expect(result.current.savedWorkspaceRevision).toBeUndefined();
  expect(result.current.notice).toBeNull();
  unmount();
});

it('ignores a late account A receipt after switching to B in the same project and branch', async () => {
  const first = {
    current: { name: 'A' },
    actions: [],
    nextBeforeSequence: null,
    workspaceRevision: 1,
    compositionRevision: 1,
    basis: { refHead: null },
  };
  read.mockReset().mockResolvedValue(first);
  const response = deferred<unknown>();
  publish.mockReset().mockReturnValueOnce(response.promise);
  setSessionUser({ id: 'A', username: 'A', name: 'A' });
  const { result, unmount } = renderHook(() =>
    useComposeActivity(
      { id: 'w', projectId: 'p', targetBranch: 'main' } as WorkspaceCandidate,
      true
    )
  );
  await waitFor(() => expect(result.current.view?.current).toEqual(first.current));
  const original = result.current.ownerKey;
  const late = result.current.publish({ request_id: 'manual-a', operations: [] });
  read.mockResolvedValue({ ...first, current: { name: 'B' } });
  act(() => setSessionUser({ id: 'B', username: 'B', name: 'B' }));
  await waitFor(() => expect(result.current.view?.current).toEqual({ name: 'B' }));
  expect(result.current.ownerKey).not.toBe(original);
  await act(async () => {
    response.resolve({
      kind: 'published',
      workspaceRevision: 2,
      compositionRevision: 2,
      action: { actionId: 'manual-a', beforeRevision: 1, operations: [] },
    });
    await expect(late).rejects.toThrow(/Workspace changed/);
  });
  expect(result.current.view?.current).toEqual({ name: 'B' });
  expect(result.current.savedWorkspaceRevision).toBeUndefined();
  unmount();
  localStorage.removeItem('t3x-user');
});

it.each([429, 503])('does not resend when receipt lookup returns %s', async (status) => {
  const first = {
    current: {},
    actions: [],
    nextBeforeSequence: null,
    workspaceRevision: 1,
    compositionRevision: 1,
    basis: { refHead: null },
  };
  read
    .mockReset()
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(new T3xApiError('UNAVAILABLE', 'Read unavailable', status));
  publish.mockReset();
  const { result, unmount } = renderHook(() =>
    useComposeActivity({ id: 'w', projectId: 'p' } as WorkspaceCandidate, true)
  );
  await waitFor(() => expect(result.current.view).toBeTruthy());
  await act(async () => {
    await expect(
      result.current.publish({ request_id: 'manual-a', operations: [] }, true)
    ).rejects.toThrow(/Read unavailable/);
  });
  expect(publish).not.toHaveBeenCalled();
  expect(result.current.savedWorkspaceRevision).toBeUndefined();
  unmount();
});

it('loads the latest Draft for comparison after a revision conflict without adopting it', async () => {
  const first = {
    current: { value: 0 },
    actions: [],
    nextBeforeSequence: null,
    workspaceRevision: 1,
    compositionRevision: 1,
    basis: { refHead: null },
  };
  const newer = { ...first, current: { value: 9 }, workspaceRevision: 2, compositionRevision: 2 };
  read.mockReset().mockResolvedValueOnce(first).mockResolvedValue(newer);
  publish.mockReset().mockRejectedValueOnce(new T3xApiError('CONFLICT', 'Outdated Draft', 409));
  const { result, unmount } = renderHook(() =>
    useComposeActivity({ id: 'w', projectId: 'p' } as WorkspaceCandidate, true)
  );
  await waitFor(() => expect(result.current.view).toBeTruthy());
  await act(async () => {
    await expect(
      result.current.publish({
        request_id: 'manual-conflict',
        operations: [{ set: { path: 'value', value: 1 } }],
      })
    ).rejects.toThrow(/Outdated Draft/);
  });
  expect(result.current.newActivity?.current).toEqual(newer.current);
  expect(result.current.view?.current).toEqual(first.current);
  expect(result.current.savedWorkspaceRevision).toBeUndefined();
  expect(publish).toHaveBeenCalledOnce();
  unmount();
});
