// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useSchemaLibrary } from '@/hooks/schemas/useSchemaLibrary';

const api = vi.hoisted(() => ({ catalog: vi.fn(), guest: vi.fn(), versions: vi.fn() }));
vi.mock('@/infrastructure/schemaCatalog', () => ({
  fetchSchemaCatalog: api.catalog,
  fetchGuestCatalog: api.guest,
}));
vi.mock('@/infrastructure/schemaComposition', () => ({ loadProjectYSchemaVersions: api.versions }));
const item = (artifactId: string, id: string, visibility = 'community') => ({
  identity: { artifactId, publisher: 't3x', visibility, ownerProjectId: null },
  release: { artifactVersionId: id },
});
const page = (items: ReturnType<typeof item>[], next_cursor: string | null = null) => ({
  items,
  next_cursor,
  has_more: !!next_cursor,
});
const filters = new URLSearchParams('q=team&limit=24');
beforeEach(() => vi.resetAllMocks());

it('restricts mine to authorized release IDs even when an older release shares a name and artifact', async () => {
  api.versions.mockResolvedValue({ items: [{ artifactVersionId: 'owned' }] });
  api.catalog
    .mockResolvedValueOnce(page([item('a', 'newer')], 'next'))
    .mockResolvedValueOnce(page([item('a', 'owned'), item('b', 'not-mine')]));
  const hook = renderHook(() => useSchemaLibrary('mine-project', 'mine', filters, true));
  await waitFor(() => expect(hook.result.current.data?.items).toEqual([item('a', 'owned')]));
  expect(api.catalog.mock.calls[1][1]).toContain('cursor=next');
  expect(api.catalog.mock.calls[0][1]).not.toContain('group=');
  expect(api.guest).not.toHaveBeenCalled();
});
it('does not infer official status from the publisher or from a guest-supplied filter', async () => {
  const rows = [
    item('a', 'newer', 'official'),
    item('a', 'older', 'official'),
    item('b', 'community'),
  ];
  api.guest.mockResolvedValue(page(rows));
  const hook = renderHook(
    (target: string | null) => useSchemaLibrary(target, 'official', filters, true),
    { initialProps: 'p' as string | null }
  );
  await waitFor(() => expect(hook.result.current.data?.items).toEqual([rows[0]]));
  hook.rerender(null);
  await waitFor(() => expect(hook.result.current.data?.items).toEqual(rows));
  expect(api.guest.mock.calls.at(-1)?.[0]).not.toContain('publisher');
  expect(api.versions).not.toHaveBeenCalled();
  expect(api.catalog).not.toHaveBeenCalled();
});
it('keeps the failed page retryable without falling back to unrelated releases', async () => {
  api.versions.mockResolvedValue({ items: [{ artifactVersionId: 'owned' }] });
  api.catalog
    .mockResolvedValueOnce(page([item('a', 'newer')], 'next'))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(page([item('a', 'owned')]));
  const hook = renderHook(() => useSchemaLibrary('retry-project', 'mine', filters, true));
  await waitFor(() => expect(hook.result.current.moreError).toBe('offline'));
  expect(hook.result.current.data?.items).toEqual([]);
  expect(api.catalog).toHaveBeenCalledTimes(2);
  await act(async () => {
    await hook.result.current.loadMore();
  });
  await waitFor(() => expect(hook.result.current.data?.items).toEqual([item('a', 'owned')]));
});
