// @vitest-environment jsdom
import { T3xApiError } from '@t3x-dev/api-client';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { stageDraftOps } from '@/domain/workspaces/manualStaging';
import { useDraftSaveQueue } from '@/hooks/workspaces/useDraftSaveQueue';
import { readDraftSave } from '@/infrastructure/draftSaveRecovery';
import { invalidateSessionReads } from '@/infrastructure/session';
import { deferred } from './deferred';

const sessionMock = vi.hoisted(() => vi.fn());
vi.mock('@/infrastructure/auth', () => ({ getExploreSession: sessionMock, getAuthMe: vi.fn() }));
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const a = { set: { path: 'value', value: 1 } };
const b = { set: { path: 'value', value: 2 } };
const first = stageDraftOps({ value: 0 }, [a]);
const second = stageDraftOps(first.current, [b]);
const tick = (ms = 500) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

function setup() {
  const publish = vi.fn().mockResolvedValue({ workspaceRevision: 4 });
  const refresh = vi.fn().mockResolvedValue(undefined);
  const activity = {
    view: {
      current: { value: 0 },
      basis: { refHead: 'base' },
      workspaceRevision: 2,
      compositionRevision: 1,
    },
    publish,
    loading: false,
    newActivity: null,
    awaitingPublishRefresh: false,
    savedWorkspaceRevision: undefined,
  } as unknown as Parameters<typeof useDraftSaveQueue>[0];
  const hook = renderHook((blocked = false) => useDraftSaveQueue(activity, blocked, refresh), {
    initialProps: false,
  });
  return { ...hook, activity, publish, refresh };
}

it('batches rapid edits in order and sends nothing before apply or after discard', async () => {
  const { result, publish } = setup();
  await tick();
  expect(publish).not.toHaveBeenCalled();
  act(() => result.current.append(first.items));
  act(() => result.current.discard());
  await tick();
  expect(publish).not.toHaveBeenCalled();
  act(() => result.current.append(first.items));
  await tick(300);
  act(() => result.current.append(second.items));
  await tick(300);
  expect(publish).not.toHaveBeenCalled();
  await tick();
  expect(publish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ operations: [a, b] }));
  expect(result.current.items).toEqual([]);
});

it('preserves the second edit to the same field until both readbacks finish', async () => {
  const { result, activity, publish, refresh, rerender } = setup();
  const receipt = deferred<{ workspaceRevision: number }>();
  publish.mockReturnValueOnce(receipt.promise);
  act(() => result.current.append(first.items));
  await tick();
  act(() => result.current.append(second.items));
  await tick(1000);
  expect(publish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ operations: [a] }));
  activity.awaitingPublishRefresh = true;
  activity.savedWorkspaceRevision = 3;
  await act(async () => receipt.resolve({ workspaceRevision: 3 }));
  expect(refresh).toHaveBeenCalledWith(3);
  expect(result.current.items).toEqual(second.items);
  expect(result.current.current).toEqual(first.current);
  await tick();
  activity.awaitingPublishRefresh = false;
  activity.view = {
    ...activity.view!,
    current: { value: 1 },
    workspaceRevision: 3,
    compositionRevision: 2,
  };
  rerender(true);
  await tick();
  expect(publish).toHaveBeenCalledOnce();
  rerender(false);
  await tick();
  expect(publish).toHaveBeenCalledTimes(2);
  expect(publish.mock.calls[1][0]).toMatchObject({
    operations: [b],
    expected_workspace_revision: 3,
    expected_revision: 2,
    expected_ref_head: 'base',
  });
  expect(publish.mock.calls[1][0].request_id).not.toEqual(publish.mock.calls[0][0].request_id);
  expect(result.current.items).toEqual([]);
});

it('freezes an uncertain batch for explicit retry without absorbing later edits', async () => {
  const { result, publish } = setup();
  publish.mockRejectedValueOnce(new Error('timeout'));
  act(() => result.current.append(first.items));
  await tick();
  expect(result.current.retryOriginal).toBe(true);
  act(() => result.current.append(second.items));
  expect(result.current.discard()).toBe(false);
  expect(result.current.items).toEqual([...first.items, ...second.items]);
  await tick(5000);
  expect(publish).toHaveBeenCalledOnce();
  await act(async () => {
    expect(await result.current.save()).toBe(false);
  });
  expect(publish.mock.calls[1][0]).toBe(publish.mock.calls[0][0]);
  expect(result.current.items).toEqual(second.items);
});

it('keeps a rejected edit and refuses to overwrite a changed value', async () => {
  const { result, publish, activity, rerender } = setup();
  publish.mockRejectedValueOnce(new T3xApiError('CONFLICT', 'Revision changed', 409));
  act(() => result.current.append(first.items));
  await tick();
  expect(result.current.error).toBe('Revision changed');
  expect(result.current.retryOriginal).toBe(false);
  activity.newActivity = { ...activity.view!, current: { value: 9 }, workspaceRevision: 8 };
  rerender(false);
  expect(result.current.canSave).toBe(false);
  activity.view = activity.newActivity;
  activity.newActivity = null;
  rerender(false);
  await act(async () => {
    await result.current.save();
  });
  expect(result.current.workingCopy.error).toContain('branch changed at value');
  expect(result.current.canSave).toBe(false);
  expect(result.current.items).toEqual(first.items);
  expect(publish).toHaveBeenCalledOnce();
});

it('cancels unsent work and ignores late receipts after the surface unmounts', async () => {
  const old = setup();
  act(() => old.result.current.append(first.items));
  old.unmount();
  await tick();
  expect(old.publish).not.toHaveBeenCalled();
  const current = setup();
  const receipt = deferred<{ workspaceRevision: number }>();
  current.publish.mockReturnValueOnce(receipt.promise);
  act(() => current.result.current.append(first.items));
  await tick();
  current.unmount();
  await act(async () => receipt.resolve({ workspaceRevision: 3 }));
  expect(current.refresh).not.toHaveBeenCalled();
});

it('pauses unsent changes offline, then saves once when connectivity returns', async () => {
  const { result, publish, unmount } = setup();
  act(() => {
    window.dispatchEvent(new Event('offline'));
    result.current.append(first.items);
  });
  await tick(3000);
  expect(result.current.offline).toBe(true);
  expect(publish).not.toHaveBeenCalled();
  act(() => window.dispatchEvent(new Event('online')));
  await tick();
  expect(publish).toHaveBeenCalledOnce();
  unmount();
});

it.each([
  'same',
  'revision conflict',
  'new session',
  'sign out',
])('scopes exact recovery after remount to the original session (%s)', async (scenario) => {
  const scope = 'server/user/project/workspace/main';
  const original = setup();
  original.activity.saveScope = scope;
  original.rerender(false);
  sessionMock.mockResolvedValue({ viewer: 'member', scope: 'local' });
  original.publish.mockRejectedValueOnce(new Error('lost response'));
  act(() => original.result.current.append(first.items));
  await tick();
  expect(original.result.current.retryOriginal).toBe(true);
  const command = original.publish.mock.calls[0][0];
  original.unmount();
  expect(readDraftSave(scope)?.input).toEqual(command);
  expect(readDraftSave(scope)?.edits[0]).not.toHaveProperty('beforeDocument');
  expect(readDraftSave(scope + '/other')).toBeNull();
  if (scenario === 'sign out') invalidateSessionReads();
  if (scenario === 'new session') sessionMock.mockResolvedValue({ viewer: 'guest' });
  const next = setup();
  next.activity.saveScope = scope;
  next.rerender(false);
  await tick();
  expect(next.publish).not.toHaveBeenCalled();
  if (scenario === 'revision conflict') {
    next.activity.view = { ...next.activity.view!, current: { value: 9 }, workspaceRevision: 5 };
    next.rerender(false);
    next.publish.mockRejectedValueOnce(new T3xApiError('CONFLICT', 'Outdated Draft', 409));
    await act(async () => {
      await next.result.current.save();
    });
    expect(next.result.current.items[0]?.card).toEqual(first.items[0]?.card);
    expect(next.result.current.workingCopy.error).toContain('branch changed at value');
    expect(next.result.current.canSave).toBe(false);
    await tick();
    expect(next.publish).toHaveBeenCalledExactlyOnceWith(command, true);
  } else if (scenario === 'same') {
    expect(next.result.current.dirty).toBe(true);
    expect(next.result.current.discard()).toBe(false);
    expect(readDraftSave(scope)?.input).toEqual(command);
    await act(async () => {
      await next.result.current.save();
    });
    expect(next.publish).toHaveBeenCalledExactlyOnceWith(command, true);
  } else {
    expect(next.result.current.retryOriginal).toBe(false);
    expect(next.result.current.dirty).toBe(false);
  }
  expect(readDraftSave(scope)).toBeNull();
  next.unmount();
});

it('resumes after going offline during the session check before a save', async () => {
  const queue = setup();
  queue.activity.saveScope = 'session-check';
  queue.rerender(false);
  sessionMock
    .mockRejectedValueOnce(new Error('Network unavailable'))
    .mockResolvedValue({ viewer: 'member', scope: 'local' });
  act(() => queue.result.current.append(first.items));
  await tick();
  expect(queue.publish).not.toHaveBeenCalled();
  act(() => window.dispatchEvent(new Event('offline')));
  act(() => window.dispatchEvent(new Event('online')));
  await tick();
  expect(queue.publish).toHaveBeenCalledOnce();
  expect(queue.result.current.dirty).toBe(false);
  queue.unmount();
});

it('retains the original command when session recovery fails and blocks discard until verified', async () => {
  const scope = 'server/user/project/failed-recovery/main';
  const original = setup();
  original.activity.saveScope = scope;
  original.rerender(false);
  sessionMock.mockResolvedValue({ viewer: 'member', scope: 'local' });
  original.publish.mockRejectedValueOnce(new Error('lost response'));
  act(() => original.result.current.append(first.items));
  await tick();
  const command = original.publish.mock.calls[0][0];
  original.unmount();

  sessionMock.mockRejectedValueOnce(new Error('offline'));
  const next = setup();
  next.activity.saveScope = scope;
  next.rerender(false);
  await tick();
  expect(next.result.current.error).toContain('Cannot verify');
  expect(next.result.current.discard()).toBe(false);
  expect(next.result.current.dirty).toBe(true);
  expect(readDraftSave(scope)?.input).toEqual(command);
  expect(next.publish).not.toHaveBeenCalled();
  next.unmount();
  invalidateSessionReads();
});
