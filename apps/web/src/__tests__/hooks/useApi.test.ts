// @vitest-environment jsdom
/**
 * Tests for useApi hooks (useTurn, and the shared request rules behind it)
 */

import { renderHook as renderChangingHook, waitFor } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deferred } from './deferred';
import { cleanupRoots, renderHook, waitForHook } from './renderHook';

// Mock the api module before importing hooks
vi.mock('@/infrastructure', () => ({
  getTurn: vi.fn(),
}));

import { useTurn } from '@/hooks/shared/useApi';
import * as api from '@/infrastructure';

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanupRoots();
  vi.restoreAllMocks();
});

describe('useTurn', () => {
  it('fetches turn by hash', async () => {
    const turn = { turn_hash: 'sha256:abc', content: 'hi' };
    vi.mocked(api.getTurn).mockResolvedValue(turn as never);

    const { result, unmount } = renderHook(() => useTurn('sha256:abc'));
    await waitForHook();

    expect(api.getTurn).toHaveBeenCalledWith('sha256:abc');
    expect(result.current.data).toEqual(turn);
    unmount();
  });

  it('returns null when hash is undefined', async () => {
    const { result, unmount } = renderHook(() => useTurn(undefined));
    await waitForHook();

    expect(api.getTurn).not.toHaveBeenCalled();
    expect(result.current.data).toBeNull();
    unmount();
  });
});

describe('useApiCall error handling', () => {
  it('converts non-Error throws to Error instances', async () => {
    vi.mocked(api.getTurn).mockRejectedValue('string error');

    const { result, unmount } = renderHook(() => useTurn('a'));
    await waitForHook();

    expect(result.current.error).toBeInstanceOf(Error);
    expect(result.current.error?.message).toBe('string error');
    unmount();
  });
});

describe('useApiCall refetch', () => {
  it('does not expose or restore data from a previous turn', async () => {
    const old = deferred<never>();
    vi.mocked(api.getTurn)
      .mockResolvedValueOnce({ turn_hash: 'a' } as never)
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce({ turn_hash: 'b' } as never);
    const { result, rerender, unmount } = renderChangingHook(({ id }) => useTurn(id), {
      initialProps: { id: 'a' },
    });
    await waitFor(() => expect(result.current.data?.turn_hash).toBe('a'));
    act(() => {
      result.current.refetch();
    });
    rerender({ id: 'b' });
    expect(result.current.data).toBeNull();
    await waitFor(() => expect(result.current.data?.turn_hash).toBe('b'));
    await act(async () => old.resolve({ turn_hash: 'a' } as never));
    expect(result.current.data?.turn_hash).toBe('b');
    unmount();
  });

  it('does not finish loading when a superseded refresh settles', async () => {
    const old = deferred<never>();
    const latest = deferred<never>();
    vi.mocked(api.getTurn).mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise);
    const { result } = renderHook(() => useTurn('a'));
    act(() => {
      result.current.refetch();
    });
    await act(async () => old.reject(new Error('old failure')));
    expect(result.current.loading).toBe(true);
    expect(result.current.error).toBeNull();
    await act(async () => latest.resolve({ turn_hash: 'a' } as never));
    expect(result.current.loading).toBe(false);
  });

  it('re-fetches data when refetch is called', async () => {
    vi.mocked(api.getTurn).mockResolvedValue({ turn_hash: 'a', content: '1' } as never);

    const { result, unmount } = renderHook(() => useTurn('a'));
    await waitForHook();

    expect(api.getTurn).toHaveBeenCalledTimes(1);
    expect(result.current.data).toEqual({ turn_hash: 'a', content: '1' });

    // Update mock return value and refetch
    vi.mocked(api.getTurn).mockResolvedValue({ turn_hash: 'a', content: '999' } as never);

    await act(async () => {
      result.current.refetch();
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(api.getTurn).toHaveBeenCalledTimes(2);
    expect(result.current.data).toEqual({ turn_hash: 'a', content: '999' });
    unmount();
  });
});
