// @vitest-environment jsdom

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitForHook } from './renderHook';

vi.mock('@/infrastructure/branches', () => ({
  createBranch: vi.fn(),
  listBranches: vi.fn(),
}));

import { buildCommitCreatedDetail, COMMIT_CREATED_EVENT } from '@/hooks/commits/commitEvents';
import { useProjectPullRequestsApi } from '@/hooks/projects/useProjectPullRequestsApi';
import { useBranches } from '@/hooks/shared/useBranches';
import { createBranch, listBranches } from '@/infrastructure/branches';
import type { ApiProjectPullRequestDetail } from '@/infrastructure/pullRequests';
import type { Branch } from '@/infrastructure/types';
import * as pullRequests from '@/queries/projectPullRequests';

beforeEach(() => {
  vi.resetAllMocks();
});

afterEach(() => {
  cleanup();
});

describe('shared useBranches', () => {
  it('uses registered branches as the canonical switchable inventory', async () => {
    vi.mocked(listBranches).mockResolvedValue({
      branches: [
        { name: 'feature/registered', head_commit_hash: 'sha256:feature' },
        { name: 'main', head_commit_hash: 'sha256:main' },
      ],
    } as never);

    const { result, unmount } = renderHook(() => useBranches('proj_1', true));
    await waitForHook();

    expect(result.current.branches).toEqual(['main', 'feature/registered']);
    expect(result.current.branchHeads).toEqual({
      'feature/registered': 'sha256:feature',
      main: 'sha256:main',
    });
    expect(listBranches).toHaveBeenCalledWith('proj_1');
    unmount();
  });

  it('does not invent main when the branch API returns no registered branches', async () => {
    vi.mocked(listBranches).mockResolvedValue({ branches: [] } as never);

    const { result, unmount } = renderHook(() => useBranches('proj_1', true));
    await waitForHook();

    expect(result.current.branches).toEqual([]);
    expect(result.current.branchHeads).toEqual({});
    unmount();
  });

  it('publishes one complete inventory including branches beyond the first page', async () => {
    const second = deferred<Awaited<ReturnType<typeof listBranches>>>();
    vi.mocked(listBranches)
      .mockResolvedValueOnce({ branches: [branch('main'), branch('release')], limit: 2, offset: 0 })
      .mockReturnValueOnce(second.promise);
    const { result } = renderHook(() => useBranches('project-a', true));
    await waitForHook();
    expect(listBranches).toHaveBeenLastCalledWith('project-a', 2);
    expect(result.current).toMatchObject({ hasFullList: false, loading: true, branches: [] });
    await act(async () =>
      second.resolve({
        branches: [{ ...branch('dev'), parent_branch: 'main', updated_at: '2026-12-18T01:00:00Z' }],
        limit: 2,
        offset: 2,
      })
    );
    expect(result.current.hasFullList).toBe(true);
    expect(result.current.branches).toEqual(['main', 'dev', 'release']);
    expect(result.current.branchInfo.dev).toMatchObject({
      parent: 'main',
      updatedAt: '2026-12-18T01:00:00Z',
    });
  });

  it('does not treat a failed later page as a complete list', async () => {
    vi.mocked(listBranches)
      .mockResolvedValueOnce({ branches: [branch('main')], limit: 1, offset: 0 })
      .mockRejectedValueOnce(new Error('Offline'));
    const { result } = renderHook(() => useBranches('project-a', true));
    await waitForHook();
    expect(result.current).toMatchObject({
      hasFullList: false,
      loading: false,
      branches: [],
      error: 'Offline',
    });
  });

  it('does not add a mismatched creation acknowledgement to the inventory', async () => {
    vi.mocked(listBranches).mockResolvedValue(inventory('main'));
    vi.mocked(createBranch).mockResolvedValueOnce({ ...branch('dev'), project_id: 'project-b' });
    const { result } = renderHook(() => useBranches('project-a', true));
    await waitForHook();
    await expect(result.current.create('dev', 'main')).rejects.toThrow('Could not verify');
    expect(result.current.branches).toEqual(['main']);
    expect(result.current.branchInfo.dev).toBeUndefined();
  });

  it('invalidates the retained target HEAD after merging a PR while preserving other branches', async () => {
    const reread = deferred<Awaited<ReturnType<typeof listBranches>>>();
    vi.mocked(listBranches)
      .mockResolvedValueOnce({
        branches: [branch('main', 'before'), branch('feature')],
        limit: 100,
        offset: 0,
      })
      .mockReturnValueOnce(reread.promise);
    const merge = vi.spyOn(pullRequests, 'completeProjectPullRequest').mockResolvedValue({
      merge_commit_id: 'sha256:merged',
      target_branch: 'main',
    } as ApiProjectPullRequestDetail);
    const { result } = renderHook(() => ({
      inventory: useBranches('project-a', true),
      api: useProjectPullRequestsApi(),
    }));
    await waitForHook();
    const input = {
      number: 1,
      expected_source_commit_id: 'sha256:feature',
      expected_target_commit_id: 'sha256:before',
    };
    await act(async () => {
      await result.current.api.mergePullRequest('other-project', input);
    });
    expect(listBranches).toHaveBeenCalledTimes(1);
    await act(async () => {
      await result.current.api.mergePullRequest('project-a', input);
    });
    expect(result.current.inventory.loading).toBe(true);
    expect(result.current.inventory.branchHeads).toEqual({ feature: 'sha256:feature' });
    await act(async () =>
      reread.resolve({
        branches: [branch('main', 'merged'), branch('feature')],
        limit: 100,
        offset: 0,
      })
    );
    expect(result.current.inventory.branchHeads.main).toBe('sha256:merged');
    merge.mockRestore();
  });

  it('pins a new branch to the requested historical commit', async () => {
    vi.mocked(listBranches).mockResolvedValue({ branches: [] } as never);
    vi.mocked(createBranch).mockResolvedValue({
      name: 'restore/v1',
      head_commit_hash: 'sha256:historical',
    } as never);

    const { result, unmount } = renderHook(() => useBranches('proj_1', true));
    await waitForHook();
    await act(async () => {
      await result.current.create('restore/v1', 'main', 'sha256:historical');
    });

    expect(createBranch).toHaveBeenCalledWith(
      'proj_1',
      'restore/v1',
      'main',
      undefined,
      false,
      'sha256:historical'
    );
    expect(result.current.branchHeads).toEqual({ 'restore/v1': 'sha256:historical' });
    unmount();
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
function inventory(name: string) {
  return { branches: [{ name, head_commit_hash: `sha256:${name}` }] } as Awaited<
    ReturnType<typeof listBranches>
  >;
}
function branch(name: string, head = name) {
  return { name, head_commit_hash: `sha256:${head}` } as Branch;
}

it('checks a retained branch when entering State and supersedes earlier reads on commit', async () => {
  const entry = deferred<Awaited<ReturnType<typeof listBranches>>>();
  const second = deferred<Awaited<ReturnType<typeof listBranches>>>();
  const third = deferred<Awaited<ReturnType<typeof listBranches>>>();
  const withHead = (head: string) => ({ branches: [branch('main', head)], limit: 100, offset: 0 });
  vi.mocked(listBranches)
    .mockResolvedValueOnce(withHead('one'))
    .mockReturnValueOnce(entry.promise)
    .mockReturnValueOnce(second.promise)
    .mockReturnValueOnce(third.promise);
  const notify = (hash: string) =>
    window.dispatchEvent(
      new CustomEvent(COMMIT_CREATED_EVENT, {
        detail: buildCommitCreatedDetail({ projectId: 'project-a', branch: 'main', hash }),
      })
    );
  const { result, rerender } = renderHook(
    ({ stateBranch }) => useBranches('project-a', true, undefined, stateBranch),
    { initialProps: { stateBranch: undefined as string | undefined } }
  );
  await waitForHook();
  rerender({ stateBranch: 'main' });
  expect(listBranches).toHaveBeenCalledTimes(2);
  expect(result.current.awaitingStateHead).toBe(true);
  const beforeCommit = result.current.isStateHeadCurrent;
  act(() => {
    notify('sha256:two');
    expect(beforeCommit()).toBe(false);
  });
  act(() => notify('sha256:three'));
  rerender({ stateBranch: undefined });
  rerender({ stateBranch: 'main' });
  expect(listBranches).toHaveBeenCalledTimes(4);
  await act(async () => third.resolve(withHead('server-tip')));
  await act(async () => second.resolve(withHead('two')));
  await act(async () => entry.resolve(withHead('one')));
  expect(result.current.branchHeads.main).toBe('sha256:server-tip');
  expect(result.current.awaitingStateHead).toBe(false);
});

it('finishes the entry check when a concurrent branch creation supersedes its request', async () => {
  const old = deferred<Awaited<ReturnType<typeof listBranches>>>();
  vi.mocked(listBranches)
    .mockResolvedValueOnce(inventory('first'))
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce(inventory('verified'));
  vi.mocked(createBranch).mockResolvedValue(branch('feature'));
  const { result, rerender } = renderHook(
    ({ stateBranch }) => useBranches('project-a', true, undefined, stateBranch),
    { initialProps: { stateBranch: undefined as string | undefined } }
  );
  await waitForHook();
  rerender({ stateBranch: 'main' });
  await act(async () => {
    await result.current.create('feature', 'main');
  });
  await act(async () => old.resolve(inventory('obsolete')));
  expect(result.current.awaitingStateHead).toBe(false);
  expect(result.current.branches).toEqual(['verified']);
});

it('does not treat an earlier ordinary refresh from another view as the State entry read', async () => {
  const old = deferred<Awaited<ReturnType<typeof listBranches>>>();
  vi.mocked(listBranches)
    .mockResolvedValueOnce(inventory('main'))
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce(inventory('current'));
  const { result, rerender } = renderHook(
    ({ stateBranch }) => useBranches('project-a', true, undefined, stateBranch),
    { initialProps: { stateBranch: undefined as string | undefined } }
  );
  await waitForHook();
  act(() => {
    void result.current.refresh();
  });
  rerender({ stateBranch: 'main' });
  await waitForHook();
  await act(async () => old.resolve(inventory('obsolete')));
  expect(result.current.branches).toEqual(['current']);
});

it('ignores late project replies, including returning to the same project', async () => {
  const old = deferred<Awaited<ReturnType<typeof listBranches>>>();
  vi.mocked(listBranches)
    .mockImplementationOnce(() => old.promise)
    .mockResolvedValueOnce(inventory('other'))
    .mockResolvedValueOnce(inventory('current'));
  const { result, rerender } = renderHook(({ projectId }) => useBranches(projectId, true), {
    initialProps: { projectId: 'project-a' },
  });
  rerender({ projectId: 'project-b' });
  await waitForHook();
  expect(result.current.branches).toEqual(['other']);
  rerender({ projectId: 'project-a' });
  await waitForHook();
  expect(result.current.branches).toEqual(['current']);
  await act(async () => old.resolve(inventory('stale')));
  expect(result.current.branches).toEqual(['current']);
  expect(result.current.branchHeads).toEqual({ current: 'sha256:current' });
});

it('keeps the newest refresh when an older request fails later', async () => {
  const old = deferred<Awaited<ReturnType<typeof listBranches>>>();
  vi.mocked(listBranches)
    .mockImplementationOnce(() => old.promise)
    .mockResolvedValueOnce(inventory('newest'));
  const { result } = renderHook(() => useBranches('project-a', true));
  await act(async () => result.current.refresh());
  expect(result.current.branches).toEqual(['newest']);
  await act(async () => old.reject(new Error('Old request failed')));
  expect(result.current.branches).toEqual(['newest']);
  expect(result.current.loading).toBe(false);
});

it('ignores a late refresh after a branch creation acknowledgement', async () => {
  const read = deferred<Awaited<ReturnType<typeof listBranches>>>();
  vi.mocked(listBranches).mockImplementationOnce(() => read.promise);
  vi.mocked(createBranch).mockResolvedValue(branch('feature'));
  const { result } = renderHook(() => useBranches('project-a', true));
  await act(async () => {
    await result.current.create('feature', 'main');
  });
  await act(async () => read.resolve(inventory('main')));
  expect(result.current.branches).toEqual(['feature']);
  expect(result.current.branchHeads).toEqual({ feature: 'sha256:feature' });
  expect(result.current.loading).toBe(false);
});

it('returns a completed creation without applying it to a different project', async () => {
  const created = deferred<Branch>();
  vi.mocked(listBranches).mockImplementation(async (projectId) => inventory(projectId));
  vi.mocked(createBranch).mockImplementationOnce(() => created.promise);
  const { result, rerender } = renderHook(({ projectId }) => useBranches(projectId, true), {
    initialProps: { projectId: 'project-a' },
  });
  await waitForHook();
  const pending = result.current.create('feature', 'main');
  rerender({ projectId: 'project-b' });
  await waitForHook();
  await act(async () => created.resolve(branch('feature')));
  expect(await pending).toEqual(branch('feature'));
  expect(result.current.branches).toEqual(['project-b']);
  expect(result.current.branchHeads).toEqual({ 'project-b': 'sha256:project-b' });
});

it('invalidates requests on disable and rejects callbacks from the old context', async () => {
  const old = deferred<Awaited<ReturnType<typeof listBranches>>>();
  vi.mocked(listBranches)
    .mockImplementationOnce(() => old.promise)
    .mockResolvedValueOnce(inventory('fresh'));
  const { result, rerender } = renderHook(({ enabled }) => useBranches('project-a', enabled), {
    initialProps: { enabled: true },
  });
  const oldRefresh = result.current.refresh;
  const oldCreate = result.current.create;
  rerender({ enabled: false });
  await act(async () => old.resolve(inventory('stale')));
  expect(result.current.branches).toEqual([]);
  expect(result.current.branchHeads).toEqual({});
  expect(result.current.loading).toBe(false);
  await oldRefresh();
  await expect(oldCreate('feature', 'main')).rejects.toThrow('Branch context changed');
  expect(listBranches).toHaveBeenCalledTimes(1);
  expect(createBranch).not.toHaveBeenCalled();
  rerender({ enabled: true });
  await waitForHook();
  expect(result.current.branches).toEqual(['fresh']);
});

it('keeps late unmounted creation replies out of the next instance', async () => {
  const created = deferred<Branch>();
  vi.mocked(listBranches).mockResolvedValue(inventory('main'));
  vi.mocked(createBranch).mockImplementationOnce(() => created.promise);
  const first = renderHook(() => useBranches('project-a', true));
  await waitForHook();
  const pending = first.result.current.create('feature', 'main');
  first.unmount();
  const next = renderHook(() => useBranches('project-a', true));
  await waitForHook();
  await act(async () => created.resolve(branch('feature')));
  await pending;
  expect(next.result.current.branches).toEqual(['main']);
});

it('keeps simultaneous creations and ignores superseded replies for the same name', async () => {
  const first = deferred<Branch>();
  const second = deferred<Branch>();
  vi.mocked(listBranches).mockResolvedValue(inventory('main'));
  vi.mocked(createBranch)
    .mockImplementationOnce(() => first.promise)
    .mockImplementationOnce(() => second.promise)
    .mockResolvedValueOnce(branch('other'));
  const { result } = renderHook(() => useBranches('project-a', true));
  await waitForHook();
  const a = result.current.create('feature', 'main');
  const b = result.current.create('feature', 'main');
  await act(async () => {
    await result.current.create('other', 'main');
  });
  await act(async () => second.resolve(branch('feature', 'new')));
  await b;
  await act(async () => first.resolve(branch('feature', 'old')));
  await a;
  expect(result.current.branches).toEqual(['main', 'feature', 'other']);
  expect(result.current.branchHeads.feature).toBe('sha256:new');
});

it('ignores a superseded successful refresh in the same project', async () => {
  const first = deferred<Awaited<ReturnType<typeof listBranches>>>();
  const latest = deferred<Awaited<ReturnType<typeof listBranches>>>();
  vi.mocked(listBranches)
    .mockImplementationOnce(() => first.promise)
    .mockImplementationOnce(() => latest.promise);
  const { result } = renderHook(() => useBranches('project-a', true));
  let refresh!: Promise<void>;
  act(() => {
    refresh = result.current.refresh();
  });
  await act(async () => first.resolve(inventory('stale')));
  expect(result.current.loading).toBe(true);
  expect(result.current.branches).toEqual([]);
  await act(async () => latest.resolve(inventory('fresh')));
  await refresh;
  expect(result.current.branches).toEqual(['fresh']);
  expect(result.current.loading).toBe(false);
});

it.each([
  true,
  false,
])('preserves a newer list before a delayed create acknowledgement (listed: %s)', async (listed) => {
  const created = deferred<Branch>();
  vi.mocked(listBranches)
    .mockResolvedValueOnce(inventory('main'))
    .mockResolvedValueOnce({
      branches: [branch('main'), ...(listed ? [branch('feature', 'advanced')] : [])],
    } as Awaited<ReturnType<typeof listBranches>>);
  vi.mocked(createBranch).mockImplementationOnce(() => created.promise);
  const { result } = renderHook(() => useBranches('project-a', true));
  await waitForHook();
  const pending = result.current.create('feature', 'main');
  await act(async () => result.current.refresh());
  await act(async () => created.resolve(branch('feature', 'original')));
  await pending;
  expect(result.current.branches).toEqual(['main', 'feature']);
  expect(result.current.branchHeads.feature).toBe(listed ? 'sha256:advanced' : 'sha256:original');
});

it('distinguishes an initial failure from empty inventory and clears the error on retry', async () => {
  vi.mocked(listBranches).mockRejectedValueOnce(new Error('Branch service offline'));
  const { result } = renderHook(() => useBranches('project-a', true));
  await waitForHook();
  expect(result.current.loading).toBe(false);
  expect(result.current.error).toBe('Branch service offline');
  vi.mocked(listBranches).mockResolvedValueOnce({ branches: [] } as never);
  await act(async () => {
    expect(await result.current.refresh()).toBe(true);
  });
  expect(result.current.branches).toEqual([]);
  expect(result.current.error).toBeNull();
});

it('retains only the same project inventory on failure and keeps retry uncertainty until success', async () => {
  vi.mocked(listBranches).mockResolvedValueOnce(inventory('main'));
  const { result, rerender } = renderHook(({ projectId }) => useBranches(projectId, true), {
    initialProps: { projectId: 'project-a' },
  });
  await waitForHook();
  vi.mocked(listBranches).mockRejectedValueOnce(new Error('Offline'));
  await act(async () => {
    expect(await result.current.refresh()).toBe(false);
  });
  expect(result.current.branches).toEqual(['main']);
  expect(result.current.branchHeads).toEqual({ main: 'sha256:main' });
  expect(result.current.error).toBe('Offline');
  const retry = deferred<Awaited<ReturnType<typeof listBranches>>>();
  vi.mocked(listBranches).mockImplementationOnce(() => retry.promise);
  let pending!: Promise<boolean>;
  act(() => {
    pending = result.current.refresh();
  });
  expect(result.current.loading).toBe(true);
  expect(result.current.error).toBe('Offline');
  vi.mocked(listBranches).mockResolvedValueOnce(inventory('other'));
  rerender({ projectId: 'project-b' });
  await waitForHook();
  await act(async () => {
    retry.reject(new Error('Old failure'));
    await pending;
  });
  expect(result.current.branches).toEqual(['other']);
  expect(result.current.error).toBeNull();
});

it('does not erase an inventory error merely because one branch was created', async () => {
  vi.mocked(listBranches).mockRejectedValue(new Error('Offline'));
  vi.mocked(createBranch).mockResolvedValue(branch('feature'));
  const { result } = renderHook(() => useBranches('project-a', true));
  await waitForHook();
  await act(async () => {
    await result.current.create('feature', 'main');
  });
  expect(result.current.branches).toEqual(['feature']);
  expect(result.current.error).toBe('Offline');
});
