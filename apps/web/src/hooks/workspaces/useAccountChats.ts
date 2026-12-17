import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { deleteConversation } from '@/commands/conversations';
import { useSessionUserId } from '@/hooks/shared/useSession';
import {
  type ChatPage,
  type ChatPreferences,
  type DirectoryEntry,
  fetchAccountChats,
  saveChatFolders,
} from '@/infrastructure/accountChats';
import { setWorkspaceChatArchived } from '@/infrastructure/workspaceChatMessages';
import { fetchTurns } from '@/queries/turns';
import type { Conversation, Turn } from '@/types/api';
export type SidebarChat = Conversation & { origin?: DirectoryEntry };

function present(page: ChatPage) {
  const { folders, placements, removed } = page.preferences;
  const known = new Map(folders.map((f) => [f.id, f]));
  const items: SidebarChat[] = page.chats.map((origin) => {
    const { conversation_id, project_id, title, created_at } = origin;
    const folder = Object.hasOwn(placements, conversation_id)
      ? placements[conversation_id]
      : origin.folder_id;
    const id = folder && !removed.includes(folder) ? folder : undefined;
    if (id && !known.has(id)) known.set(id, { id, name: origin.folder_name || 'Folder' });
    return {
      conversation_id,
      project_id,
      title,
      created_at,
      origin,
      metadata: { workspace_folder_id: id },
    };
  });
  return { items, folders: [...known.values()] };
}

// Keep the account directory independent of the current editor's list and selected chat.
export function useAccountChats(enabled: boolean, refreshToken: unknown) {
  const userId = useSessionUserId();
  const account =
    process.env.NEXT_PUBLIC_AUTH_DISABLED !== 'true' && userId !== 'local-user' ? userId : null;
  const [state, setState] = useState<{
    user: string;
    page?: ChatPage;
    loading: boolean;
    error?: string;
    offset: number;
  }>();
  const current = state?.user === account ? state : undefined;
  const pending = useRef<AbortController | null>(null);
  const load = useCallback(
    async (offset = 0) => {
      if (!account) return;
      pending.current?.abort();
      const controller = new AbortController();
      pending.current = controller;
      setState((prev) => ({
        user: account,
        loading: true,
        offset,
        page: prev?.user === account ? prev.page : undefined,
      }));
      try {
        const data = await fetchAccountChats(offset, controller.signal);
        if (controller.signal.aborted) return;
        if (data.user_id !== account)
          throw new Error('Account changed. Refresh to reload your chats.');
        setState((prev) => {
          const chats = offset && prev?.user === account ? (prev.page?.chats ?? []) : [];
          const ids = new Set(chats.map((item) => item.conversation_id));
          const page = {
            ...data,
            preferences:
              prev?.user === account &&
              prev.page &&
              prev.page.preferences.revision > data.preferences.revision
                ? prev.page.preferences
                : data.preferences,
            chats: [...chats, ...data.chats.filter((item) => !ids.has(item.conversation_id))],
          };
          return { user: account, page, offset: offset + data.chats.length, loading: false };
        });
      } catch (error) {
        if (!controller.signal.aborted)
          setState({
            user: account,
            loading: false,
            offset: 0,
            error: error instanceof Error ? error.message : 'Could not load account chats.',
          });
      }
    },
    [account]
  );
  useEffect(() => {
    if (!enabled || !account) {
      setState(undefined);
      return;
    }
    const refresh = () => void load();
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      pending.current?.abort();
      window.removeEventListener('focus', refresh);
    };
  }, [enabled, account, load, refreshToken]);
  const refreshDirectory = useCallback(() => void load(), [load]);
  const page = current?.page;
  const view = useMemo(() => (page ? present(page) : undefined), [page]);
  if (!account) return undefined;
  return {
    ...view,
    loading: current?.loading ?? true,
    error: current?.error,
    hasMore: page?.has_more ?? false,
    loadMore: () => void load(current?.offset),
    refresh: refreshDirectory,
    async organize(
      folders: ChatPreferences['folders'],
      move?: { id: string; to: string | null },
      remove?: string
    ) {
      if (!page) throw new Error('Load your chat folders before editing them.');
      const old = page.preferences;
      try {
        const preferences = await saveChatFolders(account, {
          ...old,
          folders,
          placements: move ? { ...old.placements, [move.id]: move.to } : old.placements,
          removed: remove ? [...new Set([...old.removed, remove])] : old.removed,
        });
        setState((prev) =>
          prev?.user === account &&
          prev.page &&
          prev.page.preferences.revision < preferences.revision
            ? { ...prev, page: { ...prev.page, preferences } }
            : prev
        );
      } catch (error) {
        void load();
        throw error;
      }
    },
    async remove(origin: DirectoryEntry) {
      // A remote receipt must never advance the currently mounted editor.
      await deleteConversation(origin.conversation_id, origin.workspace_id);
      await load();
    },
    async archive(origin: DirectoryEntry, archived: boolean) {
      await setWorkspaceChatArchived(
        origin.project_id,
        origin.workspace_id,
        origin.conversation_id,
        archived
      );
      await load();
    },
  };
}

export const AccountChatsContext = createContext<ReturnType<typeof useAccountChats> | null>(null);

const previewPageSize = 6;
export function useChatPreview(project_id: string, conversation_id: string) {
  const [messages, setMessages] = useState<Turn[]>([]);
  const [error, setError] = useState(false);
  const [more, setMore] = useState(true);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void fetchTurns(project_id, conversation_id, {
      order: 'desc',
      limit: previewPageSize,
      offset,
      signal: controller.signal,
    })
      .then(({ turns }) => {
        if (controller.signal.aborted) return;
        if (
          turns.some(
            (turn) => turn.project_id !== project_id || turn.conversation_id !== conversation_id
          )
        )
          throw new Error('Chat changed');
        setMessages((prev) => [...prev, ...turns]);
        setMore(turns.length === previewPageSize);
        setLoading(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setMessages([]);
          setError(true);
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [project_id, conversation_id, offset]);
  return { messages, error, more, loading, loadEarlier: () => setOffset(messages.length) };
}
