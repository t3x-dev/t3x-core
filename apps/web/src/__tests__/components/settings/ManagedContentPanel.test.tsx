// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ManagedContentPanel } from '@/components/settings/ManagedContentPanel';

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('@/hooks/explore/useExploreData', () => ({
  usePublicCatalogTags: () => ({ data: { items: [] } }),
}));

const api = vi.hoisted(() => ({
  request: vi.fn(),
  refresh: vi.fn(),
  allowed: true,
  namespace: 'garden',
}));
vi.mock('@/hooks/settings/useSettingsNamespace', () => ({
  useSettingsNamespace: () => ({
    account: {
      namespace: { namespace_id: api.namespace, display_name: api.namespace },
      current_membership: { membership_id: 'member-' + api.namespace },
      authorized_actions: api.allowed ? ['content:manage'] : ['project:edit'],
    },
    refetch: api.refresh,
  }),
}));
const current = {
  snapshotId: 'cs_once',
  title: 'Seed inventory',
  summary: 'December stock',
  tags: [],
  publisher: { namespaceId: 'garden', slug: 'garden' },
  publishedAt: '2026-12-03T12:00:00Z',
  status: 'published',
  withdrawnAt: null,
};
function result(data: unknown) {
  return Response.json({ success: true, data });
}
function page(items: unknown[], next: string | null = null) {
  return result({ items, has_more: !!next, next_cursor: next });
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', api.request);
  api.allowed = true;
  api.namespace = 'garden';
});
afterEach(() => vi.unstubAllGlobals());
async function choose(item: string) {
  const menu = await screen.findByRole('button', { name: 'Manage Seed inventory' });
  fireEvent.keyDown(menu, { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
}
async function openConfirm() {
  await choose('Withdraw');
  return within(await screen.findByRole('dialog'));
}
it('manages an independent snapshot by its publishing namespace and confirms the withdrawn record', async () => {
  api.request
    .mockResolvedValueOnce(page([current]))
    .mockResolvedValueOnce(result({ snapshotId: current.snapshotId, status: 'withdrawn' }))
    .mockResolvedValueOnce(
      page([{ ...current, status: 'withdrawn', withdrawnAt: '2026-12-04T12:00:00Z' }])
    );
  render(<ManagedContentPanel />);
  expect(await screen.findByRole('link', { name: current.title })).toHaveAttribute(
    'href',
    '/explore/content/cs_once'
  );
  fireEvent.click((await openConfirm()).getByRole('button', { name: 'Cancel' }));
  expect(api.request).toHaveBeenCalledTimes(1);
  fireEvent.click((await openConfirm()).getByRole('button', { name: 'Withdraw snapshot' }));
  expect(await screen.findByText('Withdrew “Seed inventory”.')).toBeVisible();
  await screen.findByText('Withdrawn');
  expect(screen.queryByRole('link', { name: current.title })).toBeNull();
  expect(screen.queryByRole('button', { name: /Manage/ })).toBeNull();
  expect(api.request.mock.calls.map(([url]) => url)).toEqual([
    '/api/v1/namespaces/garden/content-snapshots?limit=24',
    '/api/v1/namespaces/garden/content-snapshots/cs_once/withdraw',
    '/api/v1/namespaces/garden/content-snapshots?limit=24',
  ]);
  expect(api.request.mock.calls[1][1].method).toBe('POST');
});
it('edits the public details and refreshes the managed list without changing the snapshot link', async () => {
  const revised = { ...current, title: 'Seed stock', summary: 'January stock', tags: ['garden'] };
  api.request
    .mockResolvedValueOnce(page([current]))
    .mockResolvedValueOnce(result({ snapshotId: current.snapshotId, status: 'published' }))
    .mockResolvedValueOnce(page([revised]));
  render(<ManagedContentPanel />);
  await choose('Edit details');
  const editor = within(await screen.findByRole('dialog'));
  fireEvent.change(editor.getByRole('textbox', { name: 'Title' }), {
    target: { value: 'Seed stock' },
  });
  fireEvent.change(editor.getByRole('textbox', { name: 'Summary' }), {
    target: { value: 'January stock' },
  });
  fireEvent.change(editor.getByPlaceholderText('Choose or create a tag'), {
    target: { value: 'garden' },
  });
  fireEvent.click(editor.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Updated “Seed stock”.')).toBeVisible();
  expect(await screen.findByRole('link', { name: 'Seed stock' })).toHaveAttribute(
    'href',
    '/explore/content/cs_once'
  );
  expect(api.request.mock.calls[1][0]).toBe('/api/v1/namespaces/garden/content-snapshots/cs_once');
  expect(api.request.mock.calls[1][1]).toMatchObject({ method: 'PATCH' });
  expect(JSON.parse(api.request.mock.calls[1][1].body)).toEqual({
    title: 'Seed stock',
    summary: 'January stock',
    tags: ['garden'],
  });
});
it('keeps direct management entry closed for a viewer or editor without the namespace action', () => {
  api.allowed = false;
  render(<ManagedContentPanel />);
  expect(screen.getByText('Only an owner or an admin can manage what is published.')).toBeVisible();
  expect(api.request).not.toHaveBeenCalled();
});
it('drops the confirmation if the user changes the publishing namespace', async () => {
  api.request.mockResolvedValueOnce(page([current])).mockResolvedValueOnce(page([]));
  const view = render(<ManagedContentPanel />);
  await openConfirm();
  api.namespace = 'other';
  view.rerender(<ManagedContentPanel />);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(await screen.findByText('Nothing published yet.')).toBeVisible();
  expect(api.request.mock.lastCall?.[0]).toBe(
    '/api/v1/namespaces/other/content-snapshots?limit=24'
  );
});
it.each([
  'revoked',
  'wrong receipt',
])('does not report success after %s at confirmation', async (cause) => {
  const denied = { success: false, error: { code: 'FORBIDDEN', message: 'Access revoked' } };
  api.request
    .mockResolvedValueOnce(page([current]))
    .mockResolvedValueOnce(
      cause === 'revoked'
        ? Response.json(denied, { status: 403 })
        : result({ status: 'withdrawn', snapshotId: 'cs_other' })
    )
    .mockResolvedValueOnce(
      cause === 'revoked' ? Response.json(denied, { status: 403 }) : page([current])
    );
  render(<ManagedContentPanel />);
  fireEvent.click((await openConfirm()).getByRole('button', { name: 'Withdraw snapshot' }));
  await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
  expect(api.refresh).toHaveBeenCalledTimes(cause === 'revoked' ? 1 : 0);
  expect(screen.queryByText('Withdrew “Seed inventory”.')).toBeNull();
  expect(toast.error).toHaveBeenCalledWith(
    'Could not withdraw “Seed inventory”.',
    expect.objectContaining({ description: expect.any(String) })
  );
  if (cause === 'revoked') expect(screen.queryByRole('link', { name: current.title })).toBeNull();
});
it('loads the next management page by cursor and returns to the first page', async () => {
  api.request
    .mockResolvedValueOnce(page([current], 'cursor-a'))
    .mockResolvedValueOnce(page([]))
    .mockResolvedValueOnce(page([current], 'cursor-a'));
  render(<ManagedContentPanel />);
  fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
  expect(await screen.findByText('Nothing more.')).toBeVisible();
  expect(api.request.mock.lastCall?.[0]).toBe(
    '/api/v1/namespaces/garden/content-snapshots?limit=24&cursor=cursor-a'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
  expect(await screen.findByRole('button', { name: 'Manage Seed inventory' })).toBeVisible();
});
