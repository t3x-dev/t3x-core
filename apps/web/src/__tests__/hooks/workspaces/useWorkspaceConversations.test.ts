// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { deleteConversation } from '@/commands/conversations';
import { useWorkspaceConversations } from '@/hooks/workspaces/useWorkspaceConversations';
import {
  fetchWorkspaceChatArchive,
  setWorkspaceChatArchived,
} from '@/infrastructure/workspaceChatMessages';
import { fetchConversations } from '@/queries/conversations';

vi.mock('@/infrastructure/workspaceChatMessages', () => ({
  fetchWorkspaceChatArchive: vi.fn(),
  setWorkspaceChatArchived: vi.fn(),
}));

vi.mock('@/queries/conversations', () => ({ fetchConversations: vi.fn() }));
vi.mock('@/commands/conversations', () => ({ deleteConversation: vi.fn() }));

it('loads a single page for the visible sidebar and appends the next page once on demand', async () => {
  const first = Array.from({ length: 20 }, (_, i) => ({
    conversation_id: `chat-${i}`,
    created_at: '2026-11-24',
  }));
  const last = { conversation_id: 'chat-20', created_at: '2026-11-24' };
  vi.mocked(fetchConversations)
    .mockResolvedValueOnce({ conversations: first, limit: 20, offset: 0 })
    .mockResolvedValueOnce({ conversations: [last], limit: 20, offset: 20 });

  const { result, rerender } = renderHook(
    ({ visible }) => useWorkspaceConversations('p', visible),
    {
      initialProps: { visible: false },
    }
  );
  expect(fetchConversations).not.toHaveBeenCalled();
  rerender({ visible: true });
  await waitFor(() => expect(result.current.hasMore).toBe(true));
  expect(fetchConversations).toHaveBeenCalledExactlyOnceWith('p', 20, 0, 'recent');
  act(() => {
    result.current.loadMore();
    result.current.loadMore();
  });
  await waitFor(() => expect(result.current.data?.conversations).toEqual([...first, last]));
  expect(fetchConversations).toHaveBeenCalledTimes(2);
  expect(fetchConversations).toHaveBeenLastCalledWith('p', 20, 20, 'recent');
  expect(result.current.hasMore).toBe(false);
});

it('keeps an acknowledged archive through a delayed read and scopes the history to the Workspace', async () => {
  vi.mocked(fetchConversations).mockResolvedValue({ conversations: [], limit: 20, offset: 0 });
  vi.mocked(fetchWorkspaceChatArchive).mockResolvedValueOnce({
    conversation_ids: ['a', 'b'],
    archived_ids: ['b'],
  });
  const { result, rerender } = renderHook(({ id }) => useWorkspaceConversations('p', true, id), {
    initialProps: { id: 'main' },
  });
  await waitFor(() => expect(result.current.archivedIds).toEqual(['b']));
  let resolveRead!: (data: { conversation_ids: string[]; archived_ids: string[] }) => void;
  vi.mocked(fetchWorkspaceChatArchive).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveRead = resolve;
      })
  );
  act(() => {
    void result.current.refetch();
  });
  vi.mocked(setWorkspaceChatArchived).mockResolvedValue({ conversation_id: 'a', archived: true });
  await act(() => result.current.setArchived('a', true));
  expect(setWorkspaceChatArchived).toHaveBeenCalledWith('p', 'main', 'a', true);
  await act(async () => resolveRead({ conversation_ids: ['a', 'b'], archived_ids: ['b'] }));
  expect(new Set(result.current.archivedIds)).toEqual(new Set(['a', 'b']));
  vi.mocked(fetchWorkspaceChatArchive).mockResolvedValueOnce({
    conversation_ids: ['c'],
    archived_ids: [],
  });
  rerender({ id: 'other' });
  expect(result.current.workspaceChatIds).toBeUndefined();
  await waitFor(() => expect(result.current.workspaceChatIds).toEqual(['c']));
  expect(result.current.archivedIds).toEqual([]);
});

it('acknowledges a deletion while the sidebar is still reloading', async () => {
  const page = { conversations: [], limit: 20, offset: 0 };
  const receipt = {
    deleted: true,
    conversation_id: 'chat',
    previous_workspace_revision: 7,
    workspace_revision: 8,
  };
  vi.mocked(fetchConversations).mockResolvedValueOnce(page);
  vi.mocked(deleteConversation).mockResolvedValueOnce(receipt);
  const { result } = renderHook(() => useWorkspaceConversations('p', true, 'main'));
  await waitFor(() => expect(result.current.data).toEqual(page));

  let resolveRead!: (data: typeof page) => void;
  vi.mocked(fetchConversations).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveRead = resolve;
      })
  );
  const onDeleted = vi.fn();
  let removing!: Promise<void>;
  act(() => {
    removing = result.current.remove('chat', onDeleted);
  });
  await waitFor(() => expect(result.current.loading).toBe(true));
  expect(deleteConversation).toHaveBeenCalledWith('chat', 'main');
  expect(onDeleted).toHaveBeenCalledExactlyOnceWith(receipt);
  await act(async () => {
    resolveRead(page);
    await removing;
  });
});

it('skips archive requests for a local starter and loads once when the same ID is persisted', async () => {
  const archive = vi.mocked(fetchWorkspaceChatArchive);
  archive.mockClear().mockResolvedValueOnce({ conversation_ids: ['c'], archived_ids: [] });
  vi.mocked(fetchConversations).mockResolvedValueOnce({ conversations: [], limit: 20, offset: 0 });
  const { result, rerender } = renderHook(
    ({ saved }) => useWorkspaceConversations('p', saved, 'same-id'),
    { initialProps: { saved: false } }
  );
  await act(async () => {
    await result.current.refetch();
  });
  expect(archive).not.toHaveBeenCalled();
  expect(result.current.error).toBeNull();
  rerender({ saved: true });
  await waitFor(() => expect(result.current.workspaceChatIds).toEqual(['c']));
  expect(archive).toHaveBeenCalledExactlyOnceWith('p', 'same-id');
  archive.mockRejectedValueOnce(new Error('Workspace not found'));
  await act(async () => {
    await result.current.refetch();
  });
  expect(result.current.error?.message).toBe('Workspace not found');
});
