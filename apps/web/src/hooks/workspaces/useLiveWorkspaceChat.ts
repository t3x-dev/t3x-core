import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { useMemo } from 'react';
import {
  type ChatScope,
  chatFields,
  proposalForTurn,
  type Reply,
  readReply,
  sameDraft,
} from '@/domain/workspaces/richMessages';
import { useChatModelSelection } from '@/hooks/shared/useChatModelSelection';
import { useWorkspaceAssistantSession } from '@/hooks/sourceThreads/sourceThreadSession';
import { useSourceThreadGeneration } from '@/hooks/sourceThreads/useSourceThreadGeneration';
import type { WorkspaceCandidate } from '@/types/workspaces';
import { useChatProposal } from './useChatProposal';
import type { useComposeActivity } from './useComposeActivity';
import { useComposeProposalPosture } from './useComposeProposalPosture';
import { useWorkspaceChatNavigation } from './useWorkspaceChatNavigation';
import { useWorkspaceChatRevision } from './useWorkspaceChatRevision';
import { useWorkspaceChatSources } from './useWorkspaceChatSources';
import { useWorkspaceConversations } from './useWorkspaceConversations';

export interface LiveContext {
  candidate: WorkspaceCandidate;
  activity: ReturnType<typeof useComposeActivity>;
  view: WorkspaceAuthoringView;
  canEdit: boolean;
}

export function useLiveWorkspaceChat({ candidate, activity, view, canEdit }: LiveContext) {
  const { projectId, id: workspaceId } = candidate;
  const scope = useMemo<ChatScope>(() => ({ projectId, workspaceId }), [projectId, workspaceId]);
  const { fields, displayPaths } = useMemo(() => chatFields(view.current), [view.current]);
  const navigation = useWorkspaceChatNavigation(projectId, workspaceId);
  const { revision, acknowledge } = useWorkspaceChatRevision(
    navigation.scope,
    view.workspaceRevision
  );
  const sources = useWorkspaceChatSources({ candidate, activity, view, canEdit }, revision);
  const list = useWorkspaceConversations(projectId, true, workspaceId);
  const { posture } = useComposeProposalPosture(workspaceId);
  const model = useChatModelSelection({});
  const selected = navigation.selected;
  const conversationId = selected?.kind === 'conversation' ? selected.id : undefined;
  const { draftKey } = navigation;
  const thread = useWorkspaceAssistantSession(projectId, workspaceId, conversationId, draftKey);
  const newer =
    !!activity.newActivity &&
    (activity.newActivity.workspaceRevision !== revision ||
      !sameDraft(view, activity.newActivity) ||
      activity.newActivity.synchronization?.currentRefHead !==
        view.synchronization?.currentRefHead);
  const blocked = newer || activity.awaitingPublishRefresh || !!activity.error;
  const chat = useSourceThreadGeneration({
    projectId,
    conversationId,
    draftKey,
    folder: navigation.folder,
    provider: model.selectedProvider ?? undefined,
    model: model.selectedModel ?? undefined,
    workspaceAssistant: {
      richMessages: true,
      displayPaths,
      workspaceId,
      workspaceRevision: revision,
      onChatRevision: acknowledge,
      allowProposal: canEdit && !blocked && !view.synchronization?.required,
      posture,
      sourceMaterialIds: sources.ids,
      // Candidates become actionable only through the verified preview. Never
      // publish from an SSE callback, including on recovered or legacy events.
    },
    onConversationCreated: (id) => {
      if (draftKey) navigation.bindDraft(draftKey, id);
      void list.refetch();
    },
    onConversationMissing: (id) => {
      if (id === conversationId) navigation.forget({ kind: 'conversation', id });
    },
  });
  const replies = useMemo(() => {
    const result = new Map<string, Reply>();
    for (const message of chat.messages)
      if (message.role === 'assistant') result.set(message.id, readReply(message.rings, scope));
    return result;
  }, [chat.messages, scope]);
  const last = chat.messages.at(-1);
  const latest = last?.role === 'assistant' ? replies.get(last.id) : undefined;
  const active =
    !blocked &&
    !sources.busy &&
    !chat.isLoading &&
    !chat.isStreaming &&
    !chat.pendingMessage &&
    !!latest &&
    sameDraft(latest.subject, view) &&
    (!latest.subject || latest.subject.workspaceRevision === revision);
  const proposal = useChatProposal(
    scope,
    activity,
    revision,
    proposalForTurn(latest, view, revision, activity.actions),
    !active,
    !canEdit || !!view.synchronization?.required,
    latest?.warnings
  );

  const conversations = useMemo(() => {
    const threads = new Map<string, string>();
    const archived = new Set(list.archivedIds);
    for (const id of list.workspaceChatIds ?? [])
      if (!archived.has(id)) threads.set(id, 'Chat ' + id.slice(0, 8));
    for (const source of view.sources ?? candidate.sourceBundle ?? [])
      if (source.type === 'chat' && source.conversationId && !archived.has(source.conversationId))
        threads.set(source.conversationId, source.title || 'Workspace chat');
    for (const item of list.data?.conversations ?? [])
      if (item.project_id === projectId && threads.has(item.conversation_id) && item.title)
        threads.set(item.conversation_id, item.title);
    if (conversationId && !threads.has(conversationId))
      threads.set(conversationId, 'Workspace chat');
    const drafts = navigation.drafts.map((draft) => ({
      id: 'draft:' + draft.key,
      name: 'New chat',
    }));
    if (draftKey && !drafts.some(({ id }) => id === 'draft:' + draftKey))
      drafts.unshift({ id: 'draft:' + draftKey, name: 'New chat' });
    return [...drafts, ...Array.from(threads, ([id, name]) => ({ id, name }))];
  }, [
    projectId,
    conversationId,
    draftKey,
    navigation.drafts,
    list.data,
    list.archivedIds,
    list.workspaceChatIds,
    candidate.sourceBundle,
    view.sources,
  ]);

  function ensureSelection() {
    if (!selected) navigation.initialize();
  }
  const setInput = (value: string) => {
    ensureSelection();
    chat.setInput(value);
  };
  const current = conversationId ?? 'draft:' + draftKey;
  function select(_project: string, id?: string) {
    if (!id) navigation.openDraft();
    else if (id.startsWith('draft:')) navigation.select({ kind: 'draft', id: id.slice(6) });
    else navigation.select({ kind: 'conversation', id });
  }

  return {
    scope,
    sources,
    fields,
    thread,
    chat,
    model,
    revision,
    replies,
    latest,
    active,
    proposal,
    newer,
    blocked,
    conversations,
    current,
    select,
    setInput,
    ensureSelection,
    historyError: list.error,
    refreshHistory: list.refetch,
    ready:
      canEdit &&
      !blocked &&
      !sources.busy &&
      !sources.initializing &&
      model.isSelectionReady &&
      !chat.pendingMessage &&
      !chat.isLoading &&
      !chat.isStreaming &&
      !proposal.busy,
  };
}
export type LiveSession = ReturnType<typeof useLiveWorkspaceChat>;
