// @vitest-environment jsdom

import { beforeEach, expect, it, vi } from 'vitest';
import { forgetCommittedReads, readCommitted } from '@/infrastructure/committedReads';
import { invalidateSessionReads } from '@/infrastructure/session';

beforeEach(forgetCommittedReads);

it('reads the same commit once, also while the first read is still on its way', async () => {
  const read = vi.fn(async () => 'content');
  expect(await Promise.all([readCommitted('a', read), readCommitted('a', read)])).toEqual([
    'content',
    'content',
  ]);
  await readCommitted('a', read);
  expect(read).toHaveBeenCalledOnce();
});

it('tries again after a failed read', async () => {
  const read = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('content');
  await expect(readCommitted('a', read)).rejects.toThrow('offline');
  expect(await readCommitted('a', read)).toBe('content');
});

it('forgets everything when access changes', async () => {
  const read = vi.fn(async () => 'content');
  await readCommitted('a', read);
  invalidateSessionReads();
  await readCommitted('a', read);
  expect(read).toHaveBeenCalledTimes(2);
});

it('keeps a bounded number, and the ones in use stay', async () => {
  const read = vi.fn(async () => 'content');
  await readCommitted('used', read);
  for (let i = 0; i < 100; i++) {
    await readCommitted(`other ${i}`, async () => i);
    await readCommitted('used', read);
  }
  expect(read).toHaveBeenCalledOnce();
  const again = vi.fn(async () => 0);
  await readCommitted('other 0', again);
  expect(again).toHaveBeenCalledOnce();
});
