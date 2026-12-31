import type { ConversationVisibility } from '@t3x-dev/api-client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { updateConversation } from '@/commands/conversations';
import { formatUserFacingError } from '@/domain/format/errors';
import {
  type ChatFolder,
  type ConversationItem,
  chatActiveAt,
  chatFolder,
  chatPinned,
  conversationFolders,
  readFolders,
  withChatFolder,
  withChatPin,
} from '@/domain/workspaces/shellConversations';
import {
  forgetWorkspaceChatDraft,
  forgetWorkspaceConversation,
  useWorkspaceAssistantSession,
  useWorkspaceSessionLoadState,
  workspaceChatDraftHasWork,
  workspaceChatHasPendingSend,
} from '@/hooks/sourceThreads/sourceThreadSession';
import type { WorkspaceChatRevisionReceipt } from '@/infrastructure/workspaceChatMessages';
import type { Conversation } from '@/types/api';
import type { LiveContext } from './useLiveWorkspaceChat';
import type { useWorkspaceChatNavigation } from './useWorkspaceChatNavigation';
import type { useWorkspaceConversations } from './useWorkspaceConversations';

type ChatList = ReturnType<typeof useWorkspaceConversations>;
type Navigation = ReturnType<typeof useWorkspaceChatNavigation>;

export function useShellConversations({
  candidate,
  view,
  canEdit,
  list,
  navigation,
  acknowledge,
}: Pick<LiveContext, 'candidate' | 'canEdit'> & {
  view: Pick<LiveContext['view'], 'sources'>;
  list: ChatList;
  navigation: Navigation;
  acknowledge: (receipt?: WorkspaceChatRevisionReceipt) => void;
}) {
  const { projectId, id: workspaceId } = candidate;
  const storageKey = `t3x-workspace-chat-folders:${projectId}:${workspaceId}`;
  const [local, setLocal] = useState<ChatFolder[]>(() => {
    try {
      return readFolders(localStorage.getItem(storageKey));
    } catch {
      return [];
    }
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [removed, setRemoved] = useState<Set<string>>(() => new Set());
  const [older, setOlder] = useState<Conversation[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const alive = useMemo(() => ({ current: false }), [navigation.scope]);
  const running = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, [alive]);

  const selected = navigation.selected;
  const conversationId = selected?.kind === 'conversation' ? selected.id : undefined;
  // Don't re-sort a long history on each streamed token or keystroke.
  const { archived, linked, records, chats } = useMemo(() => {
    const archived = new Set(list.archivedIds);
    const titles = new Map<string, string>();
    for (const source of [...candidate.sourceBundle, ...(view.sources ?? [])]) {
      if (source.type === 'chat' && source.conversationId)
        titles.set(source.conversationId, source.title || 'Workspace chat');
    }
    // The project page may include other branches. Once loaded, membership
    // from the archive endpoint supersedes stale sources in the inspected Draft.
    const linked = new Set(list.workspaceChatIds ?? titles.keys());
    const records = new Map<string, Conversation>();
    for (const chat of [...older, ...(list.data?.conversations ?? [])]) {
      const id = chat.conversation_id;
      if (chat.project_id !== projectId || removed.has(id)) continue;
      if (!list.workspaceChatIds && chat.metadata?.workspace_id === workspaceId) linked.add(id);
      if (linked.has(id)) records.set(id, chat);
    }
    for (const id of removed) linked.delete(id);
    const chats: ConversationItem[] = [...linked]
      .map((id) => {
        const chat = records.get(id);
        return {
          id,
          name: chat?.title?.trim() || titles.get(id) || 'Chat ' + id.slice(0, 8),
          archived: archived.has(id),
          folder: chat && chatFolder(chat),
          visibility: chat?.visibility,
          pinned: !!chat && chatPinned(chat),
          activeAt: chat && chatActiveAt(chat),
        };
      })
      .sort((a, b) => (b.activeAt ?? '').localeCompare(a.activeAt ?? ''));
    return { archived, linked, records, chats };
  }, [
    candidate.sourceBundle,
    view.sources,
    list.archivedIds,
    list.workspaceChatIds,
    list.data,
    older,
    removed,
    projectId,
    workspaceId,
  ]);
  const drafts: ConversationItem[] = navigation.drafts.map((draft) => ({
    id: 'draft:' + draft.key,
    draftKey: draft.key,
    name: 'New chat',
    folder: draft.folder,
  }));
  const threads = [...drafts, ...chats];
  const folders = conversationFolders(local, threads);
  const first = chats.find((item) => !item.archived)?.id;
  // Draft sources can be stale. Wait for this workspace's history before
  // defaulting, and let a saved selection or a new draft take precedence.
  const initialChat = !selected && list.data ? first : undefined;
  const activeArchived = conversationId && archived.has(conversationId);
  // A blank New chat is a temporary view. On re-entry only, prefer the
  // last actual conversation unless the local composer has work to restore.
  const entered = useRef(selected);
  const returning =
    selected?.kind === 'draft' && selected.id === entered.current?.id ? selected.id : undefined;
  const saved = useWorkspaceAssistantSession(
    projectId,
    returning ? workspaceId : undefined,
    undefined,
    returning
  );
  const loaded = useWorkspaceSessionLoadState(saved);
  const last = navigation.lastConversationId;
  const resume = last && linked.has(last) && !archived.has(last) ? last : first;
  const { forget, initialize } = navigation;
  useEffect(() => {
    if (selected?.id !== entered.current?.id) entered.current = undefined;
    // Membership can change in another tab. Only invalidate a remembered
    // selection here. A new first-send receipt can precede the list refresh.
    if (
      conversationId &&
      entered.current?.kind === 'conversation' &&
      list.data &&
      list.workspaceChatIds
    ) {
      entered.current = undefined;
      if (!linked.has(conversationId)) {
        forget({ kind: 'conversation', id: conversationId }, first);
        return;
      }
    }
    if (returning && entered.current && loaded.value && list.data) {
      entered.current = undefined;
      if (resume && !workspaceChatDraftHasWork(projectId, workspaceId, returning))
        forget({ kind: 'draft', id: returning }, resume);
    }
    if (initialChat) initialize(initialChat);
    else if (activeArchived && conversationId)
      forget({ kind: 'conversation', id: conversationId }, first);
  }, [
    selected?.id,
    returning,
    loaded.value,
    list.data,
    list.workspaceChatIds,
    linked,
    resume,
    projectId,
    workspaceId,
    initialChat,
    initialize,
    conversationId,
    activeArchived,
    first,
    forget,
  ]);

  // Recover metadata for older archived chats without walking every project
  // page. An older response can never reattach a deleted or unrelated chat.
  const missing = useMemo(
    () =>
      chats
        .filter(
          (chat) =>
            !records.has(chat.id) && (chat.id === conversationId || (showArchived && chat.archived))
        )
        .map((chat) => chat.id),
    [chats, records, conversationId, showArchived]
  );
  const { get } = list;
  useEffect(() => {
    if (!get || !missing.length || list.loading) return;
    let active = true;
    const ids = missing;
    void Promise.allSettled(ids.map((id) => get(id))).then((results) => {
      if (!active) return;
      const found = results.flatMap((r, i) =>
        r.status === 'fulfilled' &&
        r.value?.project_id === projectId &&
        r.value.conversation_id === ids[i]
          ? [r.value]
          : []
      );
      if (found.length)
        setOlder((prev) => [...prev.filter((row) => !ids.includes(row.conversation_id)), ...found]);
      if (found.length !== ids.length) setError('Some conversations could not be loaded.');
    });
    return () => {
      active = false;
    };
  }, [get, missing, list.loading, projectId]);

  function saveFolders(next: ChatFolder[]) {
    setLocal(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      setError('Folder preferences are available only while this page stays open.');
    }
  }
  async function run(fn: () => Promise<void>) {
    if (!canEdit || !alive.current || running.current) return false;
    setError('');
    running.current = true;
    setBusy(true);
    try {
      await fn();
      return alive.current;
    } catch (cause) {
      if (alive.current) setError(formatUserFacingError(cause, 'Could not update conversations.'));
      return false;
    } finally {
      running.current = false;
      if (alive.current) setBusy(false);
    }
  }
  function check(id: string) {
    if (!linked.has(id) || !alive.current) throw new Error('This chat is no longer available.');
    if (workspaceChatHasPendingSend(projectId, workspaceId, { kind: 'conversation', id }))
      throw new Error('Finish the pending message first.');
  }
  async function load(id: string) {
    const chat = records.get(id) ?? (await list.get(id));
    if (
      !alive.current ||
      !chat ||
      chat.project_id !== projectId ||
      chat.conversation_id !== id ||
      !linked.has(id)
    )
      throw new Error('This chat is no longer available.');
    return chat;
  }
  function leave(id: string) {
    forget(
      { kind: 'conversation', id },
      chats.find((chat) => chat.id !== id && !chat.archived)?.id
    );
  }
  function rename(id: string, title: string) {
    return run(async () => {
      check(id);
      if (!title.trim()) throw new Error('Enter a chat name.');
      await list.update(id, { title: title.trim() });
      setOlder((rows) =>
        rows.map((row) => (row.conversation_id === id ? { ...row, title: title.trim() } : row))
      );
    });
  }
  function share(id: string, visibility: ConversationVisibility) {
    return run(async () => {
      check(id);
      await list.update(id, { visibility });
      setOlder((rows) =>
        rows.map((row) => (row.conversation_id === id ? { ...row, visibility } : row))
      );
    });
  }
  function changeDetails(
    id: string,
    change: (chat: Conversation) => { metadata: Record<string, unknown> }
  ) {
    return run(async () => {
      check(id);
      const patch = change(await load(id));
      await list.update(id, patch);
      setOlder((rows) =>
        rows.map((row) => (row.conversation_id === id ? { ...row, ...patch } : row))
      );
    });
  }
  const move = (id: string, folder?: ChatFolder) =>
    changeDetails(id, (chat) => withChatFolder(chat, workspaceId, folder));
  const pinChat = (id: string, pinned: boolean) =>
    changeDetails(id, (chat) => withChatPin(chat, workspaceId, pinned));
  function archive(id: string, value: boolean) {
    return run(async () => {
      check(id);
      await list.setArchived(id, value);
      if (alive.current && value) leave(id);
    });
  }
  function discard(item: ConversationItem) {
    return run(async () => {
      const { id, draftKey } = item;
      if (draftKey) {
        const target = { kind: 'draft' as const, id: draftKey };
        if (
          !navigation.drafts.some((draft) => draft.key === draftKey) ||
          workspaceChatHasPendingSend(projectId, workspaceId, target)
        )
          throw new Error('Finish the pending message first.');
        forgetWorkspaceChatDraft(projectId, workspaceId, draftKey);
        forget(target, first);
        return;
      }
      check(id);
      await list.remove(id, (receipt) => {
        if (!alive.current) return;
        acknowledge(receipt);
        setRemoved((previous) => new Set(previous).add(id));
        forgetWorkspaceConversation(projectId, workspaceId, id);
        leave(id);
      });
    });
  }
  function changeFolder(folder: ChatFolder, name?: string) {
    return run(async () => {
      const next = name ? { ...folder, name } : undefined;
      // Resolve every linked member (including archived and off-page rows)
      // before editing metadata. No folder command deletes a conversation.
      const members = (await Promise.all(chats.map((chat) => load(chat.id)))).filter(
        (row) => chatFolder(row)?.id === folder.id
      );
      for (const member of members) check(member.conversation_id);
      const results = await Promise.allSettled(
        members.map((row) =>
          updateConversation(row.conversation_id, withChatFolder(row, workspaceId, next))
        )
      );
      if (!alive.current) return;
      if (members.length) {
        const updated = new Map(
          members.flatMap((row, i) =>
            results[i].status === 'fulfilled'
              ? [
                  [
                    row.conversation_id,
                    { ...row, ...withChatFolder(row, workspaceId, next) },
                  ] as const,
                ]
              : []
          )
        );
        setOlder((previous) => [
          ...previous.filter((row) => !updated.has(row.conversation_id)),
          ...updated.values(),
        ]);
        await list.refetch();
        if (!alive.current) return;
        if (results.some((result) => result.status === 'rejected'))
          throw new Error('Some chats could not be moved. Try again.');
      }
      navigation.changeFolder(folder.id, next);
      saveFolders(
        folders.flatMap((item) => (item.id === folder.id ? (next ? [next] : []) : [item]))
      );
    });
  }
  return {
    threads,
    folders,
    projectId,
    workspaceId,
    canEdit,
    busy,
    error,
    showArchived,
    setShowArchived,
    restoring: !selected && (list.loading || !!initialChat),
    loading: list.loading,
    hasMore: list.hasMore,
    loadMore: list.loadMore,
    start: (folder?: ChatFolder) => {
      entered.current = undefined;
      navigation.openDraft(folder);
    },
    refresh: list.refetch,
    dismiss: () => setError(''),
    createFolder: (name: string) =>
      run(async () => saveFolders([...folders, { id: 'folder:' + crypto.randomUUID(), name }])),
    pin: (folder: ChatFolder) =>
      run(async () =>
        saveFolders(
          folders.map((item) => (item.id === folder.id ? { ...item, pinned: !item.pinned } : item))
        )
      ),
    changeFolder,
    archive,
    discard,
    share,
    rename,
    move,
    pinChat,
  };
}
export type ShellConversations = ReturnType<typeof useShellConversations>;
