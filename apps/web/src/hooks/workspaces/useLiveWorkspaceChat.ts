import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { useEffect, useMemo, useRef } from 'react';
import {
  type ChatScope,
  chatFields,
  proposalForTurn,
  type Reply,
  readReply,
  sameDraft,
  savedAction,
} from '@/domain/workspaces/richMessages';
import { useChatModelSelection } from '@/hooks/shared/useChatModelSelection';
import { useWorkspaceAssistantSession } from '@/hooks/sourceThreads/sourceThreadSession';
import { useSourceThreadGeneration } from '@/hooks/sourceThreads/useSourceThreadGeneration';
import { useChatStore } from '@/store/chatStore';
import type { WorkspaceCandidate } from '@/types/workspaces';
import { useChatProposal } from './useChatProposal';
import type { useComposeActivity } from './useComposeActivity';
import { useComposeProposalPosture } from './useComposeProposalPosture';
import { useShellConversations } from './useShellConversations';
import { useWorkspaceChatNavigation } from './useWorkspaceChatNavigation';
import { useWorkspaceChatRevision } from './useWorkspaceChatRevision';
import { useWorkspaceChatSources } from './useWorkspaceChatSources';
import { useWorkspaceConversations } from './useWorkspaceConversations';

export interface LiveContext {
  unavailable?: { message: string; retry: () => void };
  commandPending?: boolean;
  candidate: WorkspaceCandidate;
  activity: ReturnType<typeof useComposeActivity>;
  view: WorkspaceAuthoringView;
  canEdit: boolean;
}

export function useLiveWorkspaceChat({
  candidate,
  activity,
  view,
  canEdit,
  unavailable,
  commandPending,
}: Omit<LiveContext, 'view'> & { view?: WorkspaceAuthoringView }) {
  const { projectId, id: workspaceId } = candidate;
  const scope = useMemo<ChatScope>(() => ({ projectId, workspaceId }), [projectId, workspaceId]);
  const { fields, displayPaths } = useMemo(() => chatFields(view?.current), [view?.current]);
  const navigation = useWorkspaceChatNavigation(projectId, workspaceId);
  const { revision, acknowledge } = useWorkspaceChatRevision(
    navigation.scope,
    view?.workspaceRevision
  );
  const sources = useWorkspaceChatSources({ candidate, activity, view, canEdit }, revision);
  const list = useWorkspaceConversations(
    projectId,
    !!view || candidate.revision !== undefined,
    workspaceId
  );
  const { posture, setPosture } = useComposeProposalPosture(workspaceId);
  const model = useChatModelSelection({});
  const selected = navigation.selected;
  const conversationId = selected?.kind === 'conversation' ? selected.id : undefined;
  const { draftKey } = navigation;
  const thread = useWorkspaceAssistantSession(projectId, workspaceId, conversationId, draftKey);
  const newer =
    !!view &&
    !!activity.newActivity &&
    (activity.newActivity.workspaceRevision !== revision ||
      !sameDraft(view, activity.newActivity) ||
      activity.newActivity.synchronization?.currentRefHead !==
        view.synchronization?.currentRefHead);
  const blocked =
    !!unavailable ||
    !!commandPending ||
    newer ||
    activity.awaitingPublishRefresh ||
    !!activity.error;
  const chat = useSourceThreadGeneration({
    projectId,
    conversationId,
    draftKey,
    folder: navigation.folder,
    provider: model.selectedProvider ?? undefined,
    model: model.selectedModel ?? undefined,
    workspaceAssistant:
      !view || revision === undefined
        ? { workspaceId, workspaceRevision: undefined, sourceMaterialIds: sources.ids }
        : {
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
  // A new chat gets its short name in the background, after its first message is saved.
  const renamed = useChatStore((state) => state.refreshKey);
  const listed = useRef(renamed);
  const { refetch } = list;
  useEffect(() => {
    if (listed.current === renamed) return;
    listed.current = renamed;
    void refetch();
  }, [renamed, refetch]);
  const last = chat.messages.at(-1);
  // A question in between does not decide about a proposal, so it stays open below its message.
  const offered = chat.messages.findLast(({ id }) => replies.get(id)?.block);
  const offer = offered && replies.get(offered.id)?.block;
  const openId =
    offer?.kind === 'proposal' && !savedAction(offer, activity.actions) ? offered?.id : undefined;
  const latest = replies.get(openId || (last?.role === 'assistant' && last.id) || '');
  // Storing a Schema proposal is this chat's own write, so it is not a newer draft.
  const stored = latest?.block?.kind === 'schema' ? latest.block.workspaceRevision : undefined;
  useEffect(() => {
    if (stored)
      acknowledge({ previous_workspace_revision: stored - 1, workspace_revision: stored });
  }, [stored, acknowledge]);
  const fitsDraft =
    !blocked &&
    !sources.busy &&
    !chat.isLoading &&
    !!view &&
    !!latest &&
    sameDraft(latest.subject, view) &&
    (!latest.subject || latest.subject.workspaceRevision === revision);
  const waiting = chat.isStreaming || !!chat.pendingMessage;
  const active = fitsDraft && !waiting;
  const proposal = useChatProposal(
    scope,
    activity,
    revision,
    view && revision !== undefined
      ? proposalForTurn(latest, view, revision, activity.actions)
      : undefined,
    !fitsDraft,
    waiting,
    !canEdit || !view || !!view.synchronization?.required,
    latest?.warnings
  );

  const history = useShellConversations({
    candidate,
    view: view ?? {},
    list,
    navigation,
    acknowledge,
    canEdit: canEdit && !proposal.busy && !sources.busy,
  });
  const conversations = history.threads.filter((item) => !item.archived);
  if (!selected)
    conversations.unshift({
      id: 'draft:' + draftKey,
      name: history.restoring ? 'Workspace chat' : 'New chat',
    });
  if (conversationId && !conversations.some((item) => item.id === conversationId))
    conversations.unshift({ id: conversationId, name: 'Workspace chat' });

  function ensureSelection() {
    if (!selected) navigation.initialize();
  }
  const setInput = (value: string) => {
    ensureSelection();
    chat.setInput(value);
  };
  const current = conversationId ?? 'draft:' + draftKey;
  function select(_project: string, id?: string) {
    if (!id) history.start();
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
    posture,
    setPosture,
    revision,
    replies,
    latest,
    /** The message whose proposal still waits for a decision. */
    openId: fitsDraft ? openId : undefined,
    active,
    proposal,
    newer,
    blocked,
    conversations,
    history,
    current,
    conversationId,
    select,
    setInput,
    ensureSelection,
    historyError: list.error,
    refreshHistory: list.refetch,
    ready:
      canEdit &&
      !blocked &&
      !history.restoring &&
      !history.busy &&
      !sources.busy &&
      !sources.initializing &&
      model.isSelectionReady &&
      !chat.pendingMessage &&
      !chat.isLoading &&
      !chat.isStreaming &&
      !proposal.busy,
  };
}
export type ChatSession = ReturnType<typeof useLiveWorkspaceChat>;
export type LiveSession = ChatSession & { revision: number };
