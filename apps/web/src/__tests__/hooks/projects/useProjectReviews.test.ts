// @vitest-environment jsdom

import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { dispatchCommitCreated } from '@/hooks/commits/commitEvents';
import {
  announceReviewsChanged,
  prefetchProjectReviews,
  useProjectReviews,
  useWaitingReviewCount,
} from '@/hooks/projects/useProjectReviews';
import { clearQueryCache } from '@/hooks/shared/useQuery';

const fetchProjectReviews = vi.hoisted(() => vi.fn());
vi.mock('@/queries/reviews', () => ({ fetchProjectReviews }));

const answer = (ready: number) => ({ counts: { needs_decision: 0, ready } });
beforeEach(() => {
  clearQueryCache();
  fetchProjectReviews.mockReset();
});

it('follows a new pull request and a commit without a new visit', async () => {
  fetchProjectReviews.mockResolvedValueOnce(answer(0)).mockResolvedValueOnce(answer(1));
  const { result } = renderHook(() => useWaitingReviewCount('p1'));
  await waitFor(() => expect(result.current).toBe(0));
  act(() => announceReviewsChanged('other'));
  expect(fetchProjectReviews).toHaveBeenCalledTimes(1);
  act(() => announceReviewsChanged('p1'));
  await waitFor(() => expect(result.current).toBe(1));
  fetchProjectReviews.mockResolvedValueOnce(answer(0));
  act(() => dispatchCommitCreated({ projectId: 'p1', hash: 'a', branch: 'main' }));
  await waitFor(() => expect(result.current).toBe(0));
});

it('shows what someone else opened a moment ago, and does not read twice for one click', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(10_000);
  fetchProjectReviews.mockResolvedValueOnce(answer(0)).mockResolvedValueOnce(answer(1));
  prefetchProjectReviews('p1');
  await waitFor(() => expect(fetchProjectReviews).toHaveBeenCalledTimes(1));
  const click = renderHook(() => useProjectReviews('p1', { state: 'open' }));
  await waitFor(() => expect(click.result.current.data).toEqual(answer(0)));
  expect(fetchProjectReviews).toHaveBeenCalledTimes(1);
  click.unmount();

  now.mockReturnValue(13_000);
  const later = renderHook(() => useProjectReviews('p1', { state: 'open' }));
  await waitFor(() => expect(later.result.current.data).toEqual(answer(1)));
  now.mockRestore();
});
