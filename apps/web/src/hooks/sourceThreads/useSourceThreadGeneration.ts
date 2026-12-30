import { useCallback, useEffect } from 'react';
import {
  deriveConversationTitleFromMessage,
  isPlaceholderConversationTitle,
  MAX_CONVERSATION_TITLE_LENGTH,
  normalizeGeneratedConversationTitle,
} from '@/domain/conversationTitle';
import { formatUserFacingError } from '@/domain/format/errors';
import type { WorkspaceAssistantActivity } from '@/domain/workspaces/assistantRun';
import { syncSavedTurnIntoWorkspace } from '@/hooks/conversations/syncSavedTurnIntoWorkspace';
import { type ChatMessage, useChatHistory } from '@/hooks/conversations/useChatHistory';
import {
  type UseChatStreamStateReturn,
  useChatStreamState,
} from '@/hooks/conversations/useChatStreamState';
import { useChatWarnings } from '@/hooks/conversations/useChatWarnings';
import { type GenerationCitation, generationApi } from '@/infrastructure/generation';
import { getSessionUserId } from '@/infrastructure/session';
import { sourceThreadApi } from '@/infrastructure/sourceThreads';
import type { WorkspaceAssistantContext } from '@/infrastructure/workspaceAssistant';
import { useChatSessionStore } from '@/store/chatSessionStore';
import { useChatStore } from '@/store/chatStore';
import { useCommitStore } from '@/store/commitStore';
import {
  bindCreatedConversation,
  sessionValue,
  useSourceThreadSessionRef,
  useSourceThreadSessionState,
  useWorkspaceAssistantSession,
  useWorkspaceSessionLoadState,
} from './sourceThreadSession';
import {
  canWithdraw,
  dispatchWorkspaceMessage,
  type PendingWorkspaceMessage,
  pendingInfo,
  prepareMessage,
  type SendMessageOptions,
} from './workspaceOutbox';
import { receiveWorkspaceReply } from './workspaceReply';

export type { WorkspaceAssistantContext };

export type { WorkspaceAssistantActivity } from '@/domain/workspaces/assistantRun';

export type SourceThreadMessage = ChatMessage;

export interface UseSourceThreadGenerationOptions {
  projectId: string;
  conversationId: string | undefined;
  draftKey?: string;
  folder?: { id: string; name: string };
  title?: string;
  provider?: string;
  model?: string;
  // An editable, local composer can exist before there is a server Draft.
  workspaceAssistant:
    | WorkspaceAssistantContext
    | (Omit<WorkspaceAssistantContext, 'workspaceRevision'> & { workspaceRevision: undefined });
  onConversationCreated?: (conversationId: string) => void;
  onConversationMissing?: (conversationId: string) => void;
}

export interface UseSourceThreadGenerationReturn {
  messages: SourceThreadMessage[];
  input: string;
  setInput: (value: string) => void;
  isLoading: boolean;
  isStreaming: boolean;
  streamingContent: string;
  error: string | null;
  warning: string | null;
  hasMore: boolean;
  isLoadingMore: boolean;
  sendMessage: (messageOverride?: string, options?: SendMessageOptions) => void;
  pendingMessage: { text: string; attachments: string[]; canWithdraw: boolean } | null;
  retryPendingMessage: () => void;
  withdrawPendingMessage: () => Pick<PendingWorkspaceMessage, 'text' | 'options'> | undefined;
  loadMore: () => void;
  stopGenerating: () => void;
  searchQuery: string | null;
  citations: GenerationCitation[];
  thinkingContent: string;
  isThinking: boolean;
  workspaceActivity: WorkspaceAssistantActivity | null;
}

function revealStream(stream: UseChatStreamStateReturn, text: string, final: boolean) {
  stream.tokenBufferRef.current = text;
  if (final) {
    if (stream.rafIdRef.current !== null) cancelAnimationFrame(stream.rafIdRef.current);
    stream.rafIdRef.current = null;
    stream.setStreamingContent(text);
  } else if (stream.rafIdRef.current === null) {
    stream.rafIdRef.current = requestAnimationFrame(() => {
      stream.rafIdRef.current = null;
      stream.setStreamingContent(stream.tokenBufferRef.current);
    });
  }
}

function syncConversationTitle(title: string) {
  const chatStore = useChatStore.getState();
  chatStore.setConversationTitle(title);
  chatStore.refreshSidebar();
  useCommitStore.getState().setConversationTitle(title);
}

async function generateConversationTitleFromFirstMessage(
  message: string,
  options: { provider?: string; model?: string }
): Promise<string> {
  const fallback = deriveConversationTitleFromMessage(message);

  try {
    const response = await generationApi.complete({
      provider: options.provider,
      model: options.model,
      temperature: 0.2,
      max_tokens: 32,
      messages: [
        {
          role: 'system',
          content: [
            'Summarize the user message as a conversation title of three to six words.',
            `Return only the title, with no quotes, no markdown, and no more than ${MAX_CONVERSATION_TITLE_LENGTH} characters.`,
          ].join(' '),
        },
        { role: 'user', content: message },
      ],
    });
    return normalizeGeneratedConversationTitle(response.content, fallback);
  } catch {
    return fallback;
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nameConversation(
  conversationId: string,
  title: string,
  userMessage: string,
  model: { provider?: string; model?: string },
  ownsSession: () => boolean
) {
  void generateConversationTitleFromFirstMessage(userMessage, model).then(async (generated) => {
    if (!generated || generated === title || !ownsSession()) return;
    try {
      const updated = await sourceThreadApi.update(conversationId, { title: generated });
      if (!ownsSession()) return;
      if (useChatStore.getState().activeConversationId === conversationId)
        syncConversationTitle(updated.title || generated);
      else useChatStore.getState().refreshSidebar();
    } catch {
      // Title generation is optional and cannot invalidate an acknowledged turn.
    }
  });
}

function localMessage(pending: PendingWorkspaceMessage): ChatMessage {
  const { images, files } = pending.options ?? {};
  return {
    id: pending.localId,
    role: 'user',
    content: pending.text,
    ...(images?.length
      ? {
          images: images.map((img) => ({
            id: img.id,
            src: `data:${img.mediaType};base64,${img.base64}`,
          })),
        }
      : {}),
    ...(files?.length
      ? {
          files: files.map((file, index) => ({
            id: `${file.name}-${index}`,
            name: file.name,
            mimeType: file.type,
          })),
        }
      : {}),
  };
}

// One Workspace send path for Compose and Shell. The outbox owns durable
// user-message retries. The assistant owns reply persistence on the server.
export function useSourceThreadGeneration({
  projectId,
  conversationId,
  draftKey,
  folder,
  title,
  provider,
  model,
  workspaceAssistant,
  onConversationCreated,
  onConversationMissing,
}: UseSourceThreadGenerationOptions): UseSourceThreadGenerationReturn {
  const session = useWorkspaceAssistantSession(
    projectId,
    workspaceAssistant.workspaceId,
    conversationId,
    draftKey
  );
  const sessionLoad = useWorkspaceSessionLoadState(session);
  const [pendingMessage, setPendingMessage] =
    useSourceThreadSessionState<PendingWorkspaceMessage | null>(
      session,
      'generation.pending',
      null
    );
  const history = useChatHistory(projectId, conversationId, session, onConversationMissing);
  const stream = useChatStreamState(session);
  const warnings = useChatWarnings(session);

  const [workspaceActivity, setWorkspaceActivity] =
    useSourceThreadSessionState<WorkspaceAssistantActivity | null>(
      session,
      'generation.activity',
      null
    );

  const conversationIdRef = useSourceThreadSessionRef(
    session,
    'generation.conversation',
    conversationId
  );
  const assistantRef = useSourceThreadSessionRef(
    session,
    'generation.assistant',
    workspaceAssistant
  );
  useEffect(() => {
    conversationIdRef.current = conversationId;
  }, [conversationId, conversationIdRef]);
  useEffect(() => {
    assistantRef.current = workspaceAssistant;
  }, [workspaceAssistant, assistantRef]);

  const reasoningEffort = useChatSessionStore((s) => s.reasoningEffort);
  const contextMode = useChatSessionStore((s) => s.contextMode);
  const fastEnabled = useChatSessionStore((s) => s.fastEnabled);

  const sendMessage = useCallback(
    async (messageOverride?: string, newOptions?: SendMessageOptions, retryPending = false) => {
      if (workspaceAssistant.workspaceRevision === undefined) return;
      const ownsSession = () =>
        !session || (!session.forgotten && session.userId === getSessionUserId());
      const assertOwner = () => {
        if (!ownsSession()) throw new DOMException('Chat session ended', 'AbortError');
      };
      const previousPending = sessionValue<PendingWorkspaceMessage>(session, 'generation.pending');
      if (!ownsSession() || !sessionLoad.value || Boolean(previousPending) !== retryPending) return;
      const options = previousPending?.options ?? newOptions;

      const existingId = conversationIdRef.current;
      const pending =
        previousPending ??
        prepareMessage({
          raw: messageOverride ?? history.input,
          options,
          conversationId: existingId,
          folder,
          title,
          revision: workspaceAssistant.workspaceRevision,
        });
      if (
        !pending ||
        stream.isChatStreaming ||
        sessionValue<boolean>(session, 'stream.running') ||
        history.isChatLoading
      )
        return;
      if (pending.request.conversation_id !== existingId) {
        warnings.setError('This pending message belongs to a different conversation.');
        return;
      }
      if (!retryPending) history.setInput('');
      warnings.setError(null);
      warnings.setWarning(null);
      stream.setSearchQuery(null);
      stream.setCitations([]);
      stream.setThinkingContent('');
      stream.setIsThinking(false);

      const currentTitle = title ?? useChatStore.getState().conversationTitle;
      const first = !history.messagesRef.current.some((msg) => msg.id !== pending.localId);
      const shouldName =
        first &&
        (existingId
          ? isPlaceholderConversationTitle(currentTitle)
          : !title?.trim() || isPlaceholderConversationTitle(title));
      history.setMessages((messages) =>
        messages.some((msg) => msg.id === pending.localId)
          ? messages
          : [...messages, localMessage(pending)]
      );
      setWorkspaceActivity({ turnId: pending.localId, phase: 'saving', operations: [] });
      stream.setIsChatStreaming(true);
      stream.setStreamingContent('');
      stream.tokenBufferRef.current = '';
      const requestController = new AbortController();
      stream.abortControllerRef.current = requestController;
      try {
        const receipt = await dispatchWorkspaceMessage(pending, {
          projectId,
          context: workspaceAssistant,
          session,
          setPending: setPendingMessage,
          assertOwner,
        });
        assertOwner();
        const {
          conversation_id: currentConversationId,
          turn_hash: savedUserTurnHash,
          workspace_revision: savedWorkspaceRevision,
        } = receipt;
        if (!existingId) {
          if (session)
            bindCreatedConversation(
              projectId,
              workspaceAssistant.workspaceId,
              currentConversationId,
              session
            );
          conversationIdRef.current = currentConversationId;
          onConversationCreated?.(currentConversationId);
          useChatStore.getState().refreshSidebar();
        }
        syncSavedTurnIntoWorkspace(currentConversationId, {
          ...receipt,
          role: 'user',
          content: pending.text,
        });
        history.setMessages((messages) => {
          // A lost acknowledgement can race with history hydration.
          if (messages.some((msg) => msg.id === savedUserTurnHash && msg.id !== pending.localId))
            return messages.filter((msg) => msg.id !== pending.localId);
          return messages.map((msg) =>
            msg.id === pending.localId
              ? {
                  ...msg,
                  id: savedUserTurnHash,
                  projectId,
                  conversationId: currentConversationId,
                  rings: receipt.rings,
                }
              : msg
          );
        });
        if (shouldName && !requestController.signal.aborted)
          nameConversation(
            currentConversationId,
            pending.request.title ??
              currentTitle ??
              deriveConversationTitleFromMessage(pending.text),
            pending.text,
            { provider, model },
            ownsSession
          );
        const reply = await receiveWorkspaceReply({
          projectId,
          context: { ...workspaceAssistant, workspaceRevision: savedWorkspaceRevision },
          turn: { conversationId: currentConversationId, userTurnHash: savedUserTurnHash },
          options: {
            signal: requestController.signal,
            provider,
            model,
            reasoningEffort,
            contextMode,
            fast: fastEnabled,
            confirmedSettingsId: options?.confirmedSettingsId,
          },
          assertOwner,
          currentContext: () =>
            assistantRef.current.workspaceRevision === undefined
              ? workspaceAssistant
              : assistantRef.current,
          onActivity: setWorkspaceActivity,
          onText: (text, final) => revealStream(stream, text, final),
          onWarning: warnings.setWarning,
        });
        if (reply) {
          // Allow the last delta to finish its visual reveal before replacing
          // the stream with the authoritative saved turn.
          const { message, lastDeltaLength } = reply;
          await delay(Math.min(450, Math.max(120, lastDeltaLength + 90)));
          assertOwner();
          history.setMessages((messages) =>
            messages.some((item) => item.id === message.id) ? messages : [...messages, message]
          );
        }
      } catch (err) {
        if (!ownsSession()) return;
        setWorkspaceActivity((current) => (current ? { ...current, phase: 'error' } : current));
        if (err instanceof DOMException && err.name === 'AbortError') return;
        warnings.setError(formatUserFacingError(err, 'Chat request failed.'));
      } finally {
        if (stream.rafIdRef.current !== null) {
          cancelAnimationFrame(stream.rafIdRef.current);
          stream.rafIdRef.current = null;
        }
        stream.abortControllerRef.current = null;
        stream.setIsChatStreaming(false);
        stream.setStreamingContent('');
      }
    },
    [
      history,
      sessionLoad,
      setPendingMessage,
      folder,
      stream,
      warnings,
      projectId,
      title,
      provider,
      model,
      workspaceAssistant,
      onConversationCreated,
      reasoningEffort,
      contextMode,
      fastEnabled,
      session,
      conversationIdRef,
      assistantRef,
      setWorkspaceActivity,
    ]
  );

  return {
    messages: history.messages,
    input: history.input,
    setInput: history.setInput,
    isLoading: history.isChatLoading || !sessionLoad.value,
    isStreaming: stream.isChatStreaming,
    streamingContent: stream.streamingContent,
    error: sessionLoad.error ?? warnings.error,
    warning: warnings.warning,
    hasMore: history.hasMore,
    isLoadingMore: history.isLoadingMore,
    sendMessage,

    pendingMessage: pendingInfo(pendingMessage),
    retryPendingMessage: () => {
      void sendMessage(undefined, undefined, true);
    },
    withdrawPendingMessage: () => {
      const pending = sessionValue<PendingWorkspaceMessage>(session, 'generation.pending');
      if (!pending || !canWithdraw(pending) || sessionValue(session, 'stream.running')) return;
      history.setMessages((messages) =>
        messages.filter((message) => message.id !== pending.localId)
      );
      setPendingMessage(null);
      setWorkspaceActivity(null);
      warnings.setError(null);
      return { text: pending.originalInput ?? pending.text, options: pending.options };
    },
    loadMore: history.loadMore,
    stopGenerating: stream.stopGenerating,
    searchQuery: stream.searchQuery,
    citations: stream.citations,
    thinkingContent: stream.thinkingContent,
    isThinking: stream.isThinking,
    workspaceActivity,
  };
}
