import { type WorkspaceClarification, WorkspaceClarificationSchema } from '@t3x-dev/api-client';
import { useCallback, useEffect } from 'react';
import {
  attachedImageFile,
  attachmentContentBlocks,
  type TurnAttachment,
} from '@/domain/conversations/turnAttachments';
import {
  deriveConversationTitleFromMessage,
  isPlaceholderConversationTitle,
  MAX_CONVERSATION_TITLE_LENGTH,
  normalizeGeneratedConversationTitle,
} from '@/domain/conversationTitle';
import { formatUserFacingError } from '@/domain/format/errors';
import { syncSavedTurnIntoWorkspace } from '@/hooks/conversations/syncSavedTurnIntoWorkspace';
import { type ChatMessage, useChatHistory } from '@/hooks/conversations/useChatHistory';
import { useChatStreamState } from '@/hooks/conversations/useChatStreamState';
import { useChatWarnings } from '@/hooks/conversations/useChatWarnings';
import { ApiError } from '@/infrastructure/core';
import { type GenerationCitation, generationApi } from '@/infrastructure/generation';
import { uploadDocumentMaterial } from '@/infrastructure/materials';
import { getSessionUserId } from '@/infrastructure/session';
import { getSharedApiClient } from '@/infrastructure/sharedApiClient';
import type { SourceChatDraftReplyResponse } from '@/infrastructure/sourceChatDraftReplies';
import { sourceThreadApi } from '@/infrastructure/sourceThreads';
import type { Turn } from '@/infrastructure/types';
import {
  recoverWorkspaceAssistantOperation,
  streamWorkspaceAssistant,
  type WorkspaceAssistantContext,
} from '@/infrastructure/workspaceAssistant';
import {
  saveWorkspaceChatMessage,
  type WorkspaceChatMessageRequest,
} from '@/infrastructure/workspaceChatMessages';
import { useChatSessionStore } from '@/store/chatSessionStore';
import { useChatStore } from '@/store/chatStore';
import { useCommitStore } from '@/store/commitStore';
import { useTemporaryChatsStore } from '@/store/temporaryChatsStore';
import type { AttachedImage } from '@/types/generation';
import {
  bindCreatedConversation,
  sessionValue,
  useSourceThreadSessionRef,
  useSourceThreadSessionState,
  useWorkspaceAssistantSession,
  useWorkspaceSessionLoadState,
} from './sourceThreadSession';

export type SourceThreadMessage = ChatMessage;

const TURN_SAVE_RETRY_DELAY_MS = 250;

interface SendMessageOptions {
  confirmedSettingsId?: string;
  historyOverride?: Array<{ role: string; content: string }>;
  skipMemoryFetch?: boolean;
  images?: AttachedImage[];
  /** Workspace Assistant only: stored as Source materials on the user turn. */
  files?: File[];
  fixtureAssistantResponse?: string;
}

interface PendingWorkspaceMessage {
  localId: string;
  text: string;
  originalInput?: string;
  request: WorkspaceChatMessageRequest;
  options?: SendMessageOptions;
  uploaded: TurnAttachment[];
  notSent?: boolean;
  revisionConflict?: boolean;
  rejected?: boolean;
}

export interface SourceDraftReplyContext {
  workspaceId: string;
  workspaceRevision?: number;
}

export interface UseSourceThreadGenerationOptions {
  projectId: string;
  conversationId: string | undefined;
  draftKey?: string;
  folder?: { id: string; name: string };
  title?: string;
  provider?: string;
  model?: string;
  parentCommitHash?: string;
  sourceDraftReply?: SourceDraftReplyContext;
  workspaceAssistant?: WorkspaceAssistantContext;
  onConversationCreated?: (conversationId: string) => void;
  onConversationMissing?: (conversationId: string) => void;
  onConversationReady?: (conversationId: string) => void | Promise<void>;
  onTurnsSaved?: () => void;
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
  regenerate: (messageIndex: number) => void;
  editAndResend: (messageIndex: number, newContent: string) => void;
  loadMore: () => void;
  stopGenerating: () => void;
  /** Incremented each time turns are persisted to the DB — use to trigger extraction */
  turnsSavedCounter: number;
  searchQuery: string | null;
  citations: GenerationCitation[];
  thinkingContent: string;
  isThinking: boolean;
  workspaceActivity: WorkspaceAssistantActivity | null;
}

export interface WorkspaceAssistantActivity {
  turnId: string;
  phase: 'saving' | 'reading' | 'generating' | 'responding' | 'complete' | 'error';
  operations: Array<{
    id: string;
    name: string;
    status: 'started' | 'completed';
    transitionId?: string;
    resultStatus?: string;
    resultMessage?: string;
    question?: WorkspaceClarification;
    warnings?: string[];
  }>;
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
            'Summarize the user message as a concise conversation title.',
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

async function saveTurnWithRetry(createTurn: () => Promise<Turn>, retriesLeft = 1) {
  try {
    return await createTurn();
  } catch (err) {
    if (retriesLeft <= 0) throw err;
    await delay(TURN_SAVE_RETRY_DELAY_MS);
    return saveTurnWithRetry(createTurn, retriesLeft - 1);
  }
}

function mirrorSavedTurn(
  conversationId: string,
  turn: Turn | undefined,
  role: 'user' | 'assistant',
  content: string
) {
  if (!turn?.turn_hash) return;
  syncSavedTurnIntoWorkspace(conversationId, {
    turn_hash: turn.turn_hash,
    ...(turn.project_id ? { project_id: turn.project_id } : {}),
    ...(turn.conversation_id ? { conversation_id: turn.conversation_id } : {}),
    ...(turn.rings ? { rings: turn.rings } : {}),
    role,
    content,
  });
}

function savedTurnMessage(turn: Turn, role: 'user' | 'assistant', content: string): ChatMessage {
  return {
    id: turn.turn_hash,
    ...(turn.project_id ? { projectId: turn.project_id } : {}),
    ...(turn.conversation_id ? { conversationId: turn.conversation_id } : {}),
    ...(turn.rings ? { rings: turn.rings } : {}),
    role,
    content,
  };
}

function sourceDraftReplyRings(reply: SourceChatDraftReplyResponse): Record<string, unknown> {
  return {
    source_chat_draft: {
      schema: 't3x/source-chat-draft-v1',
      version: 1,
      display: reply.display,
      source_items: reply.source_items,
      provider: reply.provider,
      model: reply.model,
      ...(reply.usage ? { usage: reply.usage } : {}),
      ...(reply.warnings.length > 0 ? { warnings: reply.warnings } : {}),
    },
  };
}

function assistantStreamStatusRings(
  reason: 'stream_eof' | 'stream_error' | 'user_aborted'
): Record<string, unknown> {
  return {
    assistant_stream_status: {
      schema: 't3x/assistant-stream-status-v1',
      version: 1,
      status: 'partial',
      reason,
    },
  };
}

/**
 * Repository-facing Source Thread generation capability. It composes
 * persisted history, generation stream state, and warnings while keeping
 * the transport and durable turn lifecycle outside any product route.
 *
 * The retiring Chat workbench consumes this through a compatibility export;
 * repository Workspaces import this capability directly.
 */
export function useSourceThreadGeneration({
  projectId,
  conversationId,
  draftKey,
  folder,
  title,
  provider,
  model,
  parentCommitHash,
  sourceDraftReply,
  workspaceAssistant,
  onConversationCreated,
  onConversationMissing,
  onConversationReady,
  onTurnsSaved,
}: UseSourceThreadGenerationOptions): UseSourceThreadGenerationReturn {
  const session = useWorkspaceAssistantSession(
    projectId,
    workspaceAssistant?.workspaceId,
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
  const isTemporaryMode = !projectId;

  const [turnsSavedCounter, setTurnsSavedCounter] = useSourceThreadSessionState(
    session,
    'generation.savedCounter',
    0
  );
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
      const ownsSession = () =>
        !session || (!session.forgotten && session.userId === getSessionUserId());
      const assertOwner = () => {
        if (!ownsSession()) throw new DOMException('Chat session ended', 'AbortError');
      };
      const previousPending = sessionValue<PendingWorkspaceMessage>(session, 'generation.pending');
      if (!ownsSession() || !sessionLoad.value || Boolean(previousPending) !== retryPending) return;
      const options = previousPending?.options ?? newOptions;
      const rawMessage = previousPending?.text ?? messageOverride ?? history.input;
      const images = options?.images;
      const files = workspaceAssistant ? options?.files : undefined;
      const userMessage =
        rawMessage.trim() ||
        (workspaceAssistant && images?.length
          ? 'Attached image'
          : files?.length
            ? 'Attached file'
            : '');
      if (
        !userMessage ||
        stream.isChatStreaming ||
        sessionValue<boolean>(session, 'stream.running') ||
        history.isChatLoading
      )
        return;

      if (!retryPending) history.setInput('');
      warnings.setError(null);
      warnings.setWarning(null);
      stream.setSearchQuery(null);
      stream.setCitations([]);
      stream.setThinkingContent('');
      stream.setIsThinking(false);

      const previousMessages = options?.historyOverride
        ? options.historyOverride.map((msg) => ({
            role: msg.role as 'user' | 'assistant',
            content: msg.content,
          }))
        : history.messagesRef.current
            .filter((msg) => msg.id !== previousPending?.localId)
            .map((msg) => ({
              role: msg.role as 'user' | 'assistant',
              content: msg.content,
            }));
      const messageTitle = deriveConversationTitleFromMessage(userMessage);
      const fixtureAssistantResponse = options?.fixtureAssistantResponse;
      const isFixtureReply = Boolean(fixtureAssistantResponse);
      const currentTitle = title ?? useChatStore.getState().conversationTitle;
      const hasExistingConversation = Boolean(conversationIdRef.current);
      const hasExplicitNonPlaceholderTitle =
        Boolean(title?.trim()) && !isPlaceholderConversationTitle(title);
      const shouldAutoGenerateTitle =
        previousMessages.length === 0 &&
        (hasExistingConversation
          ? isPlaceholderConversationTitle(currentTitle)
          : !hasExplicitNonPlaceholderTitle);
      const generateTitle = () =>
        shouldAutoGenerateTitle
          ? isFixtureReply
            ? null
            : generateConversationTitleFromFirstMessage(userMessage, { provider, model })
          : null;

      const applyGeneratedTitle = (targetConversationId: string, initialTitle: string) => {
        const generatedTitlePromise = generateTitle();
        if (!generatedTitlePromise) return;

        void generatedTitlePromise.then(async (generatedTitle) => {
          if (!generatedTitle || generatedTitle === initialTitle || !ownsSession()) return;

          if (isTemporaryMode) {
            useTemporaryChatsStore.getState().renameChat(targetConversationId, generatedTitle);
            if (useChatStore.getState().activeConversationId === targetConversationId) {
              syncConversationTitle(generatedTitle);
            }
            return;
          }

          try {
            const updated = await sourceThreadApi.update(targetConversationId, {
              title: generatedTitle,
            });
            if (useChatStore.getState().activeConversationId === targetConversationId) {
              syncConversationTitle(updated.title || generatedTitle);
            } else {
              useChatStore.getState().refreshSidebar();
            }
          } catch {
            // Title refresh is cosmetic; keep the saved chat turn.
          }
        });
      };

      const replaceLocalMessageWithSavedTurn = (
        localMessageId: string,
        turn: Turn | undefined,
        role: 'user' | 'assistant',
        content: string
      ) => {
        if (!turn?.turn_hash) return;
        const savedMessage = savedTurnMessage(turn, role, content);
        history.setMessages((prev) => {
          // A refresh can already contain the saved turn when an acknowledgement was lost.
          if (prev.some((msg) => msg.id === savedMessage.id && msg.id !== localMessageId))
            return prev.filter((msg) => msg.id !== localMessageId);
          const next = prev.map((msg) =>
            msg.id === localMessageId
              ? {
                  ...savedMessage,
                  ...(msg.images ? { images: msg.images } : {}),
                  ...(msg.files ? { files: msg.files } : {}),
                }
              : msg
          );
          history.messagesRef.current = next;
          return next;
        });
      };

      let pending = previousPending;
      let dispatched = false;
      if (workspaceAssistant && !pending) {
        const newTitle =
          title?.trim() && !isPlaceholderConversationTitle(title) ? title : messageTitle;
        const id = crypto.randomUUID();
        pending = {
          localId: id,
          text: userMessage,
          ...(rawMessage !== userMessage ? { originalInput: rawMessage } : {}),
          options,
          uploaded: [],
          notSent: true,
          request: {
            request_id: id,
            content: userMessage,
            ...(conversationIdRef.current
              ? { conversation_id: conversationIdRef.current }
              : {
                  title: newTitle,
                  if_revision: workspaceAssistant.workspaceRevision,
                  ...(folder ? { folder_id: folder.id, folder_name: folder.name } : {}),
                }),
          },
        };
      }
      const newUserMessage: ChatMessage = {
        id: pending?.localId ?? `msg-${Date.now()}`,
        role: 'user' as const,
        content: userMessage,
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
      history.setMessages((prev) =>
        prev.some((msg) => msg.id === newUserMessage.id) ? prev : [...prev, newUserMessage]
      );

      if (workspaceAssistant) {
        setWorkspaceActivity({ turnId: newUserMessage.id, phase: 'saving', operations: [] });
      }

      stream.setIsChatStreaming(true);
      stream.setStreamingContent('');
      const requestController = new AbortController();
      stream.abortControllerRef.current = requestController;

      let stableConversationId: string | null = null;
      const saveAssistantResponse = async (
        content: string,
        localMessageId: string | null,
        rings?: Record<string, unknown>
      ): Promise<void> => {
        const conversationForSave = stableConversationId;
        if (!projectId || !conversationForSave || content.trim().length === 0 || !ownsSession())
          return;
        try {
          const assistantTurn = await saveTurnWithRetry(() => {
            assertOwner();
            if (rings) {
              return sourceThreadApi.appendTurn(
                projectId,
                conversationForSave,
                'assistant',
                content,
                undefined,
                { rings }
              );
            }
            return sourceThreadApi.appendTurn(projectId, conversationForSave, 'assistant', content);
          });
          mirrorSavedTurn(conversationForSave, assistantTurn, 'assistant', content);
          if (localMessageId) {
            replaceLocalMessageWithSavedTurn(localMessageId, assistantTurn, 'assistant', content);
          }
        } catch {
          warnings.showWarning('Assistant reply not saved — API may be unavailable');
        }
      };

      try {
        let convId = conversationIdRef.current;
        let initialTitleForGeneratedTitle = currentTitle ?? messageTitle;
        let savedUserTurnHash: string | null = null;
        let userTurn: Turn | undefined;
        let savedWorkspaceRevision: number | undefined;
        if (workspaceAssistant && pending) {
          if (pending.revisionConflict && !convId) {
            const { workspace } = await getSharedApiClient().workspaces.get(
              projectId,
              workspaceAssistant.workspaceId
            );
            if (workspace.revision === undefined)
              throw new Error('Workspace revision is unavailable.');
            pending = {
              ...pending,
              revisionConflict: false,
              request: {
                ...pending.request,
                request_id: crypto.randomUUID(),
                if_revision: workspace.revision,
              },
            };
          }
          const uploads = [
            ...(images ?? []).map((image) => ({
              kind: 'image' as const,
              file: attachedImageFile(image),
            })),
            ...(files ?? []).map((file) => ({ kind: 'file' as const, file })),
          ];
          for (const upload of uploads.slice(pending.uploaded.length)) {
            setPendingMessage(pending);
            await session?.lastWrite;
            assertOwner();
            const material = await uploadDocumentMaterial(projectId, upload.file);
            pending = {
              ...pending,
              uploaded: [
                ...pending.uploaded,
                {
                  materialId: material.id,
                  kind: upload.kind,
                  title: upload.file.name,
                  mimeType: material.mime_type ?? upload.file.type,
                },
              ],
            };
          }
          const command = {
            ...pending.request,
            ...(pending.uploaded.length
              ? {
                  content_blocks: attachmentContentBlocks(projectId, userMessage, pending.uploaded),
                }
              : {}),
          };
          // Persist the exact replayable command before it can reach the server.
          const sending = { ...pending, notSent: false, rejected: false };
          setPendingMessage(sending);
          await session?.lastWrite;
          assertOwner();
          pending = sending;
          dispatched = true;
          const receipt = await saveWorkspaceChatMessage(
            projectId,
            workspaceAssistant.workspaceId,
            command
          );
          assertOwner();
          if (
            !receipt.conversation_id ||
            !receipt.turn_hash ||
            receipt.workspace_revision === undefined
          )
            throw new Error('Message receipt is incomplete.');
          userTurn = receipt;
          savedWorkspaceRevision = receipt.workspace_revision;
          if (!pending.request.conversation_id)
            workspaceAssistant.onChatRevision?.({
              previous_workspace_revision: pending.request.if_revision,
              workspace_revision: savedWorkspaceRevision,
            });
          setPendingMessage(null);
          try {
            await session?.lastWrite;
          } catch (error) {
            setPendingMessage(pending);
            throw error;
          }
          assertOwner();
          if (!convId) {
            convId = userTurn.conversation_id;
            if (session)
              bindCreatedConversation(projectId, workspaceAssistant.workspaceId, convId, session);
            conversationIdRef.current = convId;
            initialTitleForGeneratedTitle = pending.request.title ?? messageTitle;
            onConversationCreated?.(convId);
            useChatStore.getState().refreshSidebar();
          }
        } else if (!convId && isTemporaryMode) {
          const newTitle = title?.trim() ? title : messageTitle;
          const chat = useTemporaryChatsStore.getState().createChat(newTitle);
          convId = chat.id;
          conversationIdRef.current = convId;
          initialTitleForGeneratedTitle = chat.title;
          syncConversationTitle(chat.title);
          useChatStore.getState().setActiveConversation(convId, null);
          onConversationCreated?.(convId);
        } else if (!convId && projectId) {
          const newTitle = title?.trim() ? title : messageTitle;
          const newConv = await sourceThreadApi.create(projectId, newTitle, parentCommitHash);
          convId = newConv.conversation_id;
          conversationIdRef.current = convId;
          initialTitleForGeneratedTitle = newConv.title || newTitle;
          syncConversationTitle(newConv.title || newTitle);
          onConversationCreated?.(convId);
        }

        if (!convId) throw new Error('Conversation is not ready.');
        const currentConversationId = convId;
        stableConversationId = currentConversationId;
        if (isTemporaryMode) {
          useTemporaryChatsStore.getState().addMessage(currentConversationId, {
            id: newUserMessage.id,
            role: newUserMessage.role,
            content: newUserMessage.content,
          });
        } else {
          userTurn ??= await saveTurnWithRetry(() =>
            sourceThreadApi.appendTurn(projectId, currentConversationId, 'user', userMessage)
          );
          savedUserTurnHash = userTurn.turn_hash;
          mirrorSavedTurn(currentConversationId, userTurn, 'user', userMessage);
          replaceLocalMessageWithSavedTurn(newUserMessage.id, userTurn, 'user', userMessage);
        }
        applyGeneratedTitle(currentConversationId, initialTitleForGeneratedTitle);
        setTurnsSavedCounter((c) => c + 1);
        onTurnsSaved?.();

        if (!isTemporaryMode && onConversationReady) {
          try {
            await onConversationReady(currentConversationId);
          } catch {
            // Context prep is best-effort; memory may be empty if it fails.
          }
        }

        let fullResponse = '';
        let localAssistantMessageId: string | null = null;
        stream.tokenBufferRef.current = '';

        if (fixtureAssistantResponse) {
          await delay(450);
          fullResponse = fixtureAssistantResponse;
          localAssistantMessageId = `msg-${Date.now()}-assistant`;
          history.setMessages((prev) => [
            ...prev,
            {
              id: localAssistantMessageId!,
              role: 'assistant' as const,
              content: fullResponse,
            },
          ]);
          if (isTemporaryMode) {
            useTemporaryChatsStore.getState().addMessage(currentConversationId, {
              id: localAssistantMessageId,
              role: 'assistant',
              content: fullResponse,
            });
          }
          if (!isTemporaryMode) await saveAssistantResponse(fullResponse, localAssistantMessageId);
          return;
        }

        if (!isTemporaryMode && workspaceAssistant && savedUserTurnHash) {
          if (savedWorkspaceRevision === undefined)
            throw new Error('Workspace revision is unavailable.');
          const assistantContext = {
            ...workspaceAssistant,
            workspaceRevision: savedWorkspaceRevision,
          };
          const controller = requestController;
          controller.signal.throwIfAborted();
          const unfinished = new Set<string>();
          const completedCandidates = new Map<string, boolean>();
          const operations: unknown[] = [];
          const deliveredCandidates = new Set<string>();
          let streamFailure: { error: unknown } | undefined;
          let receivedText = false;
          let completed = false;
          let completedTurnHash: string | undefined;
          let richMessage: unknown;
          let lastTextDeltaLength = 0;
          const flushWorkspaceStream = () => {
            stream.setStreamingContent(stream.tokenBufferRef.current);
            stream.rafIdRef.current = null;
          };
          try {
            for await (const event of streamWorkspaceAssistant(
              projectId,
              assistantContext,
              { conversationId: currentConversationId, userTurnHash: savedUserTurnHash },
              {
                signal: controller.signal,
                provider,
                model,
                reasoningEffort,
                contextMode,
                fast: fastEnabled,
                confirmedSettingsId: options?.confirmedSettingsId,
              }
            )) {
              assertOwner();
              if (event.type === 'context') {
                setWorkspaceActivity((current) =>
                  current ? { ...current, phase: 'reading' } : current
                );
              }
              if (event.type === 'text') {
                const delta = event.content ?? '';
                if (!receivedText) {
                  receivedText = true;
                  setWorkspaceActivity((current) =>
                    current ? { ...current, phase: 'responding' } : current
                  );
                }
                lastTextDeltaLength = delta.length;
                fullResponse += delta;
                stream.tokenBufferRef.current = fullResponse;
                if (stream.rafIdRef.current === null) {
                  stream.rafIdRef.current = requestAnimationFrame(flushWorkspaceStream);
                }
              }
              if (event.type === 'operation' && event.operationId) {
                if (event.status === 'started') {
                  unfinished.add(event.operationId);
                  setWorkspaceActivity((current) =>
                    current
                      ? {
                          ...current,
                          phase: event.name === 'requestProposal' ? 'generating' : 'reading',
                          operations: [
                            ...current.operations,
                            {
                              id: event.operationId!,
                              name: event.name ?? 'operation',
                              status: 'started',
                            },
                          ],
                        }
                      : current
                  );
                }
                if (event.status === 'completed') {
                  operations.push(event);
                  // Rich proposals show the operation warnings beside the verified diff,
                  // including when the user returns to the saved conversation.
                  const inPreview =
                    assistantContext.richMessages &&
                    event.name === 'requestProposal' &&
                    event.result?.status === 'candidate';
                  if (!inPreview && event.result?.warnings?.length)
                    warnings.setWarning(event.result.warnings.slice(0, 3).join(' '));
                  if (event.name === 'showSchemaChangeCard' || event.result?.kind === 'schema')
                    assistantRef.current?.onSchemaSettings?.(
                      event.result?.settings?.conversationId
                    );
                  unfinished.delete(event.operationId);
                  if (
                    event.name === 'requestProposal' &&
                    event.result?.kind !== 'schema' &&
                    event.result?.transitionId
                  )
                    completedCandidates.set(
                      event.result.transitionId,
                      completedCandidates.get(event.result.transitionId) === true ||
                        event.result.previewOnly === true
                    );
                  setWorkspaceActivity((current) =>
                    current
                      ? {
                          ...current,
                          phase: receivedText ? 'responding' : 'generating',
                          operations: current.operations.map((operation) =>
                            operation.id === event.operationId
                              ? {
                                  ...operation,
                                  status: 'completed',
                                  transitionId:
                                    event.name === 'requestProposal' &&
                                    event.result?.kind !== 'schema'
                                      ? event.result?.transitionId
                                      : undefined,
                                  resultStatus: event.result?.status,
                                  resultMessage: event.result?.message,
                                  question:
                                    event.name === 'askClarification'
                                      ? WorkspaceClarificationSchema.safeParse(
                                          event.result?.question
                                        ).data
                                      : undefined,
                                  warnings: event.result?.warnings,
                                }
                              : operation
                          ),
                        }
                      : current
                  );
                }
              }
              if (
                event.type === 'proposal_ready' &&
                event.transitionId &&
                completedCandidates.has(event.transitionId) &&
                !deliveredCandidates.has(event.transitionId)
              ) {
                deliveredCandidates.add(event.transitionId);
                setWorkspaceActivity((current) =>
                  current ? { ...current, turnId: savedUserTurnHash, phase: 'responding' } : current
                );
                // The originating request owns delivery even if the shared session is
                // later opened in a different Workspace surface.
                if (assistantContext.richMessages) continue;
                if (completedCandidates.get(event.transitionId))
                  assistantRef.current?.onCandidate?.(event.transitionId, savedUserTurnHash, true);
                else assistantRef.current?.onCandidate?.(event.transitionId, savedUserTurnHash);
              }
              if (event.type === 'error') throw new Error(event.message ?? 'Assistant failed');
              if (event.type === 'done') {
                completed = true;
                completedTurnHash = event.turnHash;
                richMessage = event.richMessage;
                if (event.content && event.content !== fullResponse) {
                  lastTextDeltaLength = Math.max(0, event.content.length - fullResponse.length);
                }
                fullResponse = event.content ?? fullResponse;
                stream.tokenBufferRef.current = fullResponse;
                if (stream.rafIdRef.current !== null) {
                  cancelAnimationFrame(stream.rafIdRef.current);
                  stream.rafIdRef.current = null;
                }
                if (fullResponse.trim()) stream.setStreamingContent(fullResponse);
                if (event.reason === 'step_limit')
                  warnings.setWarning(
                    'Assistant reached its step limit. Saved proposals remain available.'
                  );
              }
            }
          } catch (error) {
            streamFailure = { error };
          } finally {
            // Reconcile persisted business results; never replay tool calls after EOF or disconnect.
            for (const operationId of unfinished) {
              if (!ownsSession()) break;
              try {
                const result = await recoverWorkspaceAssistantOperation(
                  projectId,
                  workspaceAssistant.workspaceId,
                  operationId
                );
                if (result.status === 'candidate' && result.transitionId)
                  completedCandidates.set(result.transitionId, true);
              } catch {
                warnings.setWarning('Connection ended. Recheck saved proposals before retrying.');
              }
            }
          }
          assertOwner();
          if (!completed && !streamFailure)
            warnings.setWarning(
              'Assistant stream ended before completion. Saved business results were checked.'
            );
          const assistantTurnId =
            completedTurnHash ?? (completed ? `reply-${savedUserTurnHash}` : savedUserTurnHash);
          if (completed && fullResponse.trim()) {
            // Keep the streaming surface mounted just long enough for the last
            // provider delta to finish its visual reveal. This does not delay or
            // reshape the network stream; it only prevents the final static
            // message from replacing the animated text in the same frame.
            await delay(Math.min(450, Math.max(120, lastTextDeltaLength + 90)));
            history.setMessages((prev) => [
              ...prev,
              {
                id: assistantTurnId,
                role: 'assistant',
                content: fullResponse,
                rings: {
                  workspace_assistant: {
                    operations,
                    ...(richMessage !== undefined ? { richMessage } : {}),
                  },
                },
              },
            ]);
          }
          stream.setStreamingContent('');
          for (const [transitionId, previewOnly] of completedCandidates) {
            if (assistantContext.richMessages || deliveredCandidates.has(transitionId)) continue;
            if (previewOnly)
              assistantRef.current?.onCandidate?.(transitionId, assistantTurnId, true);
            else assistantRef.current?.onCandidate?.(transitionId, assistantTurnId);
          }
          setWorkspaceActivity((current) =>
            current
              ? {
                  ...current,
                  turnId: deliveredCandidates.size > 0 ? savedUserTurnHash : assistantTurnId,
                  phase: completed ? 'complete' : 'error',
                }
              : current
          );
          if (streamFailure) throw streamFailure.error;
          return;
        }

        if (!isTemporaryMode && sourceDraftReply && savedUserTurnHash && !images?.length) {
          const reply = await sourceThreadApi.draftReply(projectId, sourceDraftReply.workspaceId, {
            conversation_id: currentConversationId,
            user_turn_hash: savedUserTurnHash,
            provider,
            model,
            ...(sourceDraftReply.workspaceRevision
              ? { if_revision: sourceDraftReply.workspaceRevision }
              : {}),
          });
          fullResponse = reply.content;
          if (reply.warnings.length > 0) {
            warnings.setWarning(reply.warnings.slice(0, 3).join(' '));
          }
          if (fullResponse.trim().length > 0) {
            localAssistantMessageId = `msg-${Date.now()}-assistant`;
            history.setMessages((prev) => [
              ...prev,
              {
                id: localAssistantMessageId!,
                role: 'assistant' as const,
                content: fullResponse,
              },
            ]);
            stream.setStreamingContent('');
            await saveAssistantResponse(
              fullResponse,
              localAssistantMessageId,
              sourceDraftReplyRings(reply)
            );
            return;
          }
          warnings.setError('Model returned no content. Try again or check the provider key.');
          stream.setStreamingContent('');
          return;
        }

        throw new Error('Workspace assistant context is required to send a message.');
      } catch (err) {
        if (workspaceAssistant)
          setWorkspaceActivity((current) => (current ? { ...current, phase: 'error' } : current));
        if (pending && !dispatched && ownsSession()) setPendingMessage(pending);
        if (err instanceof DOMException && err.name === 'AbortError') {
          const partial = stream.tokenBufferRef.current;
          if (partial && !workspaceAssistant) {
            const localAssistantMessageId = `msg-${Date.now()}-assistant`;
            history.setMessages((prev) => [
              ...prev,
              {
                id: localAssistantMessageId,
                role: 'assistant' as const,
                content: partial,
              },
            ]);
            if (isTemporaryMode && stableConversationId) {
              useTemporaryChatsStore.getState().addMessage(stableConversationId, {
                id: localAssistantMessageId,
                role: 'assistant',
                content: partial,
              });
            } else {
              await saveAssistantResponse(
                partial,
                localAssistantMessageId,
                assistantStreamStatusRings('user_aborted')
              );
            }
          }
          stream.setStreamingContent('');
          stream.setIsChatStreaming(false);
          return;
        }
        if (
          pending &&
          dispatched &&
          !stableConversationId &&
          err instanceof ApiError &&
          ['CONFLICT', 'INVALID_REQUEST', 'VALIDATION_ERROR', 'FORBIDDEN', 'NOT_FOUND'].includes(
            err.code
          )
        ) {
          setPendingMessage({
            ...pending,
            rejected: true,
            revisionConflict:
              err.code === 'CONFLICT' && err.details?.reason === 'workspace_revision_mismatch',
          });
        }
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
      parentCommitHash,
      sourceDraftReply,
      workspaceAssistant,
      onConversationCreated,
      onConversationReady,
      onTurnsSaved,
      reasoningEffort,
      contextMode,
      fastEnabled,
      isTemporaryMode,
      session,
      conversationIdRef,
      assistantRef,
      setTurnsSavedCounter,
      setWorkspaceActivity,
    ]
  );

  const regenerate = useCallback(
    async (messageIndex: number) => {
      const currentMessages = history.messagesRef.current;
      const historyUpToPoint = currentMessages.slice(0, messageIndex);
      history.setMessages(historyUpToPoint);
      history.messagesRef.current = historyUpToPoint;

      const lastUserMsg = historyUpToPoint[historyUpToPoint.length - 1];
      if (!lastUserMsg || lastUserMsg.role !== 'user') return;

      await sendMessage(lastUserMsg.content, {
        historyOverride: historyUpToPoint
          .slice(0, -1)
          .map((m) => ({ role: m.role, content: m.content })),
        skipMemoryFetch: true,
      });
    },
    [sendMessage, history]
  );

  const editAndResend = useCallback(
    async (messageIndex: number, newContent: string) => {
      const currentMessages = history.messagesRef.current;
      const historyUpToPoint = currentMessages.slice(0, messageIndex);
      history.setMessages(historyUpToPoint);
      history.messagesRef.current = historyUpToPoint;

      await sendMessage(newContent, {
        historyOverride: historyUpToPoint.map((m) => ({ role: m.role, content: m.content })),
      });
    },
    [sendMessage, history]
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
    pendingMessage: pendingMessage
      ? {
          text: pendingMessage.text,
          canWithdraw: Boolean(pendingMessage.notSent || pendingMessage.rejected),
          attachments: [
            ...(pendingMessage.options?.files ?? []).map((file) => file.name),
            ...(pendingMessage.options?.images ?? []).map(() => 'Attached image'),
          ],
        }
      : null,
    retryPendingMessage: () => {
      void sendMessage(undefined, undefined, true);
    },
    withdrawPendingMessage: () => {
      const pending = sessionValue<PendingWorkspaceMessage>(session, 'generation.pending');
      if (
        !pending ||
        !(pending.notSent || pending.rejected) ||
        sessionValue(session, 'stream.running')
      )
        return;
      history.setMessages((messages) =>
        messages.filter((message) => message.id !== pending.localId)
      );
      setPendingMessage(null);
      setWorkspaceActivity(null);
      warnings.setError(null);
      return { text: pending.originalInput ?? pending.text, options: pending.options };
    },
    regenerate,
    editAndResend,
    loadMore: history.loadMore,
    stopGenerating: stream.stopGenerating,
    turnsSavedCounter,
    searchQuery: stream.searchQuery,
    citations: stream.citations,
    thinkingContent: stream.thinkingContent,
    isThinking: stream.isThinking,
    workspaceActivity,
  };
}
