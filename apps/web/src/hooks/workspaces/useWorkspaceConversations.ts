import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  deleteConversation,
  type UpdateConversationInput,
  updateConversation,
} from '@/commands/conversations';
import { useSessionUserId } from '@/hooks/shared/useSession';
import type { ConversationListData } from '@/infrastructure/types';
import {
  fetchWorkspaceChatArchive,
  setWorkspaceChatArchived,
  type WorkspaceChatRevisionReceipt,
} from '@/infrastructure/workspaceChatMessages';
import { fetchConversation, fetchConversations } from '@/queries/conversations';

import { AccountChatsContext, useAccountChats } from './useAccountChats';

const PAGE_SIZE = 20;

export function useWorkspaceConversations(projectId: string, enabled = true, workspaceId?: string) {
  const userId = useSessionUserId();
  const scope = useMemo(
    () => ({ active: false, request: 0, loading: false, archiveVersion: 0 }),
    [projectId, userId, enabled, workspaceId]
  );
  const activeScope = useRef(scope);
  activeScope.current = scope;
  const [snapshot, setSnapshot] = useState<{
    scope: typeof scope;
    data: ConversationListData;
    nextOffset: number | null;
  }>();
  const [history, setHistory] = useState<{
    scope: typeof scope;
    conversation_ids: string[];
    archived_ids: string[];
  }>();
  const [status, setStatus] = useState<{
    scope: typeof scope;
    loading: boolean;
    error: Error | null;
  }>();

  const load = useCallback(
    async (offset: number) => {
      if (!enabled || !scope.active || activeScope.current !== scope || (offset && scope.loading))
        return;
      const request = ++scope.request;
      const isCurrent = () =>
        scope.active && activeScope.current === scope && scope.request === request;
      scope.loading = true;
      setStatus({ scope, loading: true, error: null });
      try {
        const archiveVersion = scope.archiveVersion;
        const [page, archive] = await Promise.all([
          fetchConversations(projectId, PAGE_SIZE, offset),
          !offset && workspaceId ? fetchWorkspaceChatArchive(projectId, workspaceId) : null,
        ]);
        if (!isCurrent()) return;
        if (archive && scope.archiveVersion === archiveVersion) setHistory({ scope, ...archive });
        setSnapshot((previous) => ({
          scope,
          nextOffset: page.conversations.length === PAGE_SIZE ? offset + PAGE_SIZE : null,
          data:
            offset && previous?.scope === scope
              ? {
                  ...page,
                  conversations: [
                    ...previous.data.conversations,
                    ...page.conversations.filter(
                      (item) =>
                        !previous.data.conversations.some(
                          (existing) => existing.conversation_id === item.conversation_id
                        )
                    ),
                  ],
                }
              : page,
        }));
        setStatus({ scope, loading: false, error: null });
      } catch (error) {
        if (isCurrent())
          setStatus({
            scope,
            loading: false,
            error: error instanceof Error ? error : new Error(String(error)),
          });
      } finally {
        if (isCurrent()) scope.loading = false;
      }
    },
    [enabled, projectId, scope, workspaceId]
  );

  const shared = useContext(AccountChatsContext);
  const refreshDirectory = shared?.refresh;
  const refetch = useCallback(() => {
    refreshDirectory?.();
    return load(0);
  }, [load, refreshDirectory]);
  useEffect(() => {
    scope.active = true;
    void load(0);
    return () => {
      scope.active = false;
      ++scope.request;
    };
  }, [load, scope]);

  const update = useCallback(
    async (conversationId: string, input: UpdateConversationInput) => {
      await updateConversation(conversationId, input);
      await refetch();
    },
    [refetch]
  );

  const get = useCallback((conversationId: string) => fetchConversation(conversationId), []);

  const remove = useCallback(
    async (conversationId: string, onDeleted?: (receipt: WorkspaceChatRevisionReceipt) => void) => {
      const receipt = await deleteConversation(conversationId, workspaceId);
      onDeleted?.(receipt);
      await refetch();
    },
    [refetch, workspaceId]
  );

  const setArchived = useCallback(
    async (conversationId: string, archived: boolean) => {
      if (!workspaceId || !scope.active || activeScope.current !== scope) return;
      await setWorkspaceChatArchived(projectId, workspaceId, conversationId, archived);
      if (!scope.active || activeScope.current !== scope) return;
      ++scope.archiveVersion;
      setHistory((previous) => {
        const ids = new Set(previous?.scope === scope ? previous.conversation_ids : []);
        const archivedIds = new Set(previous?.scope === scope ? previous.archived_ids : []);
        ids.add(conversationId);
        if (archived) archivedIds.add(conversationId);
        else archivedIds.delete(conversationId);
        return { scope, conversation_ids: [...ids], archived_ids: [...archivedIds] };
      });
    },
    [projectId, workspaceId, scope]
  );
  const current = enabled && snapshot?.scope === scope ? snapshot : undefined;
  const localDirectory = useAccountChats(!shared && enabled && !!workspaceId, current?.data);
  const directory = shared ?? localDirectory;
  return {
    directory,
    data: current?.data ?? null,
    workspaceChatIds: history?.scope === scope ? history.conversation_ids : undefined,
    archivedIds: history?.scope === scope ? history.archived_ids : undefined,
    setArchived,
    loading: enabled && (status?.scope === scope ? status.loading : true),
    error: status?.scope === scope ? status.error : null,
    hasMore: current?.nextOffset != null,
    loadMore: () => {
      if (current?.nextOffset != null) void load(current.nextOffset);
    },
    refetch,
    get,
    remove,
    update,
  };
}
