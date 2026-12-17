// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { deleteConversation } from '@/commands/conversations';
import { useAccountChats } from '@/hooks/workspaces/useAccountChats';
import { type ChatPage, fetchAccountChats, saveChatFolders } from '@/infrastructure/accountChats';
import { setWorkspaceChatArchived } from '@/infrastructure/workspaceChatMessages';

vi.mock('@/commands/conversations', () => ({ deleteConversation: vi.fn() }));
const session = vi.hoisted(() => ({ id: 'alice' }));
vi.mock('@/hooks/shared/useSession', () => ({ useSessionUserId: () => session.id }));
vi.mock('@/infrastructure/accountChats', () => ({
  fetchAccountChats: vi.fn(),
  saveChatFolders: vi.fn(),
}));
vi.mock('@/infrastructure/workspaceChatMessages', () => ({ setWorkspaceChatArchived: vi.fn() }));
const fetchPage = vi.mocked(fetchAccountChats);
const chat = {
  conversation_id: 'c1',
  project_id: 'p1',
  title: 'Plan',
  project_name: 'fdasdf',
  workspace_id: 'w1',
  branch: 'main',
  archived: false,
  created_at: '2026-12-15',
  folder_id: 'folder-a',
  folder_name: 'Ideas',
};
const page: ChatPage = {
  user_id: 'alice',
  chats: [chat],
  preferences: { folders: [], placements: {}, removed: [], revision: 0 },
  has_more: false,
};

afterEach(() => {
  session.id = 'alice';
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});
it('loads the same account across repository changes and ignores late responses from the last account', async () => {
  vi.stubEnv('NEXT_PUBLIC_AUTH_DISABLED', 'false');
  let finish!: (p: ChatPage) => void;
  fetchPage
    .mockResolvedValueOnce(page)
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    )
    .mockResolvedValueOnce({ ...page, user_id: 'bob', chats: [] });
  const { result, rerender } = renderHook(({ repo }) => useAccountChats(true, repo), {
    initialProps: { repo: 'p1' },
  });
  await waitFor(() => expect(result.current?.items?.[0]?.title).toBe('Plan'));
  rerender({ repo: 'p2' });
  expect(result.current?.items?.[0].title).toBe('Plan');
  session.id = 'bob';
  rerender({ repo: 'p2' });
  expect(result.current?.items).toBeUndefined();
  await waitFor(() => expect(result.current?.items).toEqual([]));
  await act(async () => finish(page));
  expect(result.current?.items).toEqual([]);
});
it('paginates without duplicates and keeps changes to folders private to the account', async () => {
  vi.stubEnv('NEXT_PUBLIC_AUTH_DISABLED', 'false');
  fetchPage
    .mockResolvedValueOnce({ ...page, has_more: true })
    .mockResolvedValueOnce({
      ...page,
      chats: [chat, { ...chat, conversation_id: 'c2', project_id: 'p2' }],
    })
    .mockResolvedValue(page);
  const { result } = renderHook(() => useAccountChats(true, 'scope'));
  await waitFor(() => expect(result.current?.hasMore).toBe(true));
  act(() => result.current?.loadMore());
  await waitFor(() => expect(result.current?.items).toHaveLength(2));
  expect(fetchPage.mock.calls[1][0]).toBe(1);
  expect(result.current?.folders).toEqual([{ id: 'folder-a', name: 'Ideas' }]);
  vi.mocked(saveChatFolders).mockImplementation(async (_, prefs) => ({ ...prefs, revision: 1 }));
  await act(async () => result.current?.organize([], undefined, 'folder-a'));
  expect(result.current?.folders).toEqual([]);
  expect(result.current?.items?.[0].metadata?.workspace_folder_id).toBeUndefined();
  expect(saveChatFolders).toHaveBeenCalledWith(
    'alice',
    expect.objectContaining({ removed: ['folder-a'] })
  );
  await act(async () => result.current?.archive(chat, true));
  expect(setWorkspaceChatArchived).toHaveBeenCalledWith('p1', 'w1', 'c1', true);
});
it('never asks for a personal directory when authentication is disabled', () => {
  vi.stubEnv('NEXT_PUBLIC_AUTH_DISABLED', 'true');
  const { result } = renderHook(() => useAccountChats(true, 1));
  expect(result.current).toBeUndefined();
  expect(fetchPage).not.toHaveBeenCalled();
});

it('deletes with the source workspace ID and reloads the account directory', async () => {
  vi.stubEnv('NEXT_PUBLIC_AUTH_DISABLED', 'false');
  fetchPage.mockResolvedValueOnce(page).mockResolvedValue({ ...page, chats: [] });
  const { result } = renderHook(() => useAccountChats(true, 'other-repo'));
  await waitFor(() => expect(result.current?.items).toHaveLength(1));
  await act(async () => result.current?.remove(chat));
  expect(deleteConversation).toHaveBeenCalledWith('c1', 'w1');
  expect(result.current?.items).toHaveLength(0);
});
