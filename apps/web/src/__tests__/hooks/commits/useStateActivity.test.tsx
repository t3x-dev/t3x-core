// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const list = vi.hoisted(() => vi.fn());
vi.mock('@/infrastructure/commits', () => ({ listCommits: list }));

import { useCommitCount } from '@/hooks/commits/useStateActivity';

it('counts the commits of a branch from one short page', async () => {
  list.mockResolvedValue([{}, {}, {}]);
  const { result } = renderHook(() => useCommitCount('p', 'main', true));
  expect(result.current).toBeUndefined();
  await waitFor(() => expect(result.current).toBe(3));
  expect(list.mock.calls[0]).toEqual(['p', 'main', 100, 0, expect.anything(), 'summary']);
});
