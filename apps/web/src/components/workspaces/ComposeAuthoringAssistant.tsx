'use client';

import type {
  WorkspaceAuthoringAction,
  WorkspaceAuthoringCard,
  WorkspaceAuthoringOutcome,
  WorkspaceGenerationPreview,
} from '@t3x-dev/api-client';
import {
  AlertTriangle,
  ArrowUp,
  FileText,
  HelpCircle,
  Layers,
  Loader2,
  Square,
  X,
} from 'lucide-react';
import NextImage from 'next/image';
import {
  type ClipboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  clipboardDocumentFiles,
  clipboardImageFiles,
  fileToAttachedImage,
} from '@/components/generation/attachedImageFile';
import { GenerationModelSelector } from '@/components/generation/GenerationModelSelector';
import { InferenceAvailabilityNotice } from '@/components/generation/InferenceAvailabilityNotice';
import { unsupportedChatMaterialSourceMessage } from '@/components/import/documentAcceptTypes';
import { activityValue, expandComposeActivityCards } from '@/domain/composeActivity';
import { providerSupports } from '@/domain/providerCapabilities';
import {
  composeObjectFieldChanges,
  isComposeObject,
} from '@/domain/workspaces/composeObjectChanges';
import { useChatModelSelection } from '@/hooks/shared/useChatModelSelection';
import {
  useSourceThreadSessionRef,
  useSourceThreadSessionState,
  useWorkspaceAssistantSession,
} from '@/hooks/sourceThreads/sourceThreadSession';
import { useSourceThreadGeneration } from '@/hooks/sourceThreads/useSourceThreadGeneration';
import { useComposeProposalPosture } from '@/hooks/workspaces/useComposeProposalPosture';
import type { WorkspaceAssistantContext } from '@/hooks/workspaces/useWorkspaceAuthoring';
import { useChatSessionStore } from '@/store/chatSessionStore';
import type { AttachedImage } from '@/types/generation';
import type { WorkspaceProposalPosture } from '@/types/workspaces';
import { PROPOSAL_POSTURE_OPTIONS, proposalPostureOption } from './ProposalPostureSelector';
import type { AssistantActivityRecord, AssistantPublication } from './WorkspaceAssistantActivity';
import {
  type SchemaReceipt,
  WorkspaceComposeChat,
  type WorkspaceComposeChatState,
  type WorkspaceComposeMessage,
} from './WorkspaceComposeChat';
import styles from './WorkspaceComposeSurface.module.css';

export function ComposeAuthoringAssistant({
  projectId,
  conversationId: initialConversationId,
  title,
  context,
  onCreateConversation,
  onPublishCandidate,
  onPreviewCandidate,
  initialPendingCandidate,
  activityActions,
  activityCards,
  prefill,
  onPrefillApplied,
  sourcesControl,
  allowProposal = true,
  proposalBlockedHint,
  contextLabel,
  onSchemaCandidateChange,
  onConversationChange,
  draftPreparation,
  beforeComposer,
  onOpenTurn,
  schemaReceipt,
}: {
  projectId: string;
  onSchemaCandidateChange?: (conversationId?: string) => void;
  onConversationChange?: (conversationId: string) => void;
  draftPreparation?: {
    start: () => void;
    busy: boolean;
    error?: string | null;
    importing: boolean;
    cancel: () => void;
  };
  beforeComposer?: ReactNode;
  schemaReceipt?: SchemaReceipt;
  onOpenTurn?: () => void;
  conversationId?: string;
  title?: string;
  context: WorkspaceAssistantContext;
  onCreateConversation: () => Promise<string>;
  onPublishCandidate: (
    transitionId: string,
    requestId: string,
    onConfirming?: () => void
  ) => Promise<WorkspaceAuthoringOutcome>;
  onPreviewCandidate?: (
    transitionId: string,
    signal: AbortSignal
  ) => Promise<WorkspaceGenerationPreview>;
  initialPendingCandidate?: string;
  activityActions?: WorkspaceAuthoringAction[];
  activityCards?: Record<string, WorkspaceAuthoringCard[]>;
  prefill?: string | null;
  onPrefillApplied?: () => void;
  sourcesControl?: ReactNode;
  allowProposal?: boolean;
  proposalBlockedHint?: string;
  contextLabel?: string;
}) {
  const session = useWorkspaceAssistantSession(projectId, context.workspaceId);
  const [conversationId, setConversationId] = useSourceThreadSessionState(
    session,
    'compose.conversation',
    initialConversationId
  );
  const [pendingCandidate, setPendingCandidate] = useSourceThreadSessionState<string | null>(
    session,
    'compose.pendingCandidate',
    initialPendingCandidate ?? null
  );
  const [publishing, setPublishing] = useSourceThreadSessionState(
    session,
    'compose.publishing',
    false
  );
  const [confirmingSave, setConfirmingSave] = useSourceThreadSessionState(
    session,
    'compose.confirmingSave',
    false
  );
  const [publicationError, setPublicationError] = useSourceThreadSessionState<{
    message: string;
    unconfirmed: boolean;
  } | null>(session, 'compose.publicationError', null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    transitionId: string;
    value?: WorkspaceGenerationPreview;
    error?: string;
  } | null>(null);
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const pendingTurn = useSourceThreadSessionRef<string | undefined>(
    session,
    'compose.pendingCandidateTurn',
    undefined
  );
  const [published, setPublished] = useSourceThreadSessionState<AssistantPublication | null>(
    session,
    'compose.published',
    null
  );
  const [attachedImages, setAttachedImages] = useState<AttachedImage[]>([]);
  const [attachedFiles, setAttachedFiles] = useState<File[]>([]);
  const publication = useSourceThreadSessionRef<{
    transitionId: string;
    requestId: string;
    turnId?: string;
  } | null>(session, 'compose.publication', null);
  const composeDefaultApplied = useRef(false);
  const model = useChatModelSelection({});
  const thinkingEnabled = useChatSessionStore((state) => state.thinkingEnabled);
  const setThinking = useChatSessionStore((state) => state.setThinking);
  const supportsThinking = providerSupports(model.selectedProvider ?? '', 'thinking');
  const { posture, setPosture } = useComposeProposalPosture(context.workspaceId);

  useEffect(() => {
    if (composeDefaultApplied.current || model.loading || !model.isSelectionReady) return;
    composeDefaultApplied.current = true;
    if (model.selectedProvider === 'openai' && model.selectedModel === 'gpt-5.4') return;
    const openai = model.providers.find((provider) => provider.name === 'openai');
    if (openai?.models.some((entry) => entry.id === 'gpt-5.4')) {
      model.handleModelChange('openai', 'gpt-5.4');
    }
  }, [model]);

  useEffect(() => {
    if (initialPendingCandidate) setPendingCandidate(initialPendingCandidate);
  }, [initialPendingCandidate, setPendingCandidate]);
  useEffect(() => {
    setConversationId(initialConversationId);
  }, [initialConversationId, setConversationId]);
  useEffect(() => {
    if (!pendingCandidate || !onPreviewCandidate || publishing || publicationError) return;
    const controller = new AbortController();
    void onPreviewCandidate(pendingCandidate, controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setPreview({ transitionId: pendingCandidate, value });
      },
      (error: unknown) => {
        if (!controller.signal.aborted)
          setPreview({
            transitionId: pendingCandidate,
            error: error instanceof Error ? error.message : 'Could not load the Draft preview.',
          });
      }
    );
    return () => controller.abort();
  }, [onPreviewCandidate, pendingCandidate, previewAttempt, publicationError, publishing]);
  const publishTransition = useCallback(
    async (transitionId: string, turnId?: string) => {
      const identity =
        publication.current?.transitionId === transitionId
          ? publication.current
          : { transitionId, requestId: crypto.randomUUID(), turnId };
      publication.current = identity;
      setPublishing(true);
      setLocalError(null);
      try {
        const outcome = await onPublishCandidate(identity.transitionId, identity.requestId, () =>
          setConfirmingSave(true)
        );
        if (identity.turnId)
          setPublished({ turnId: identity.turnId, kind: outcome.kind, action: outcome.action });
        publication.current = null;
        setPendingCandidate(null);
        setPublicationError(null);
      } catch (error) {
        setPublicationError({
          message: error instanceof Error ? error.message : 'Could not publish this proposal.',
          unconfirmed: error instanceof Error && 'code' in error && error.code === 'TIMEOUT',
        });
      } finally {
        setConfirmingSave(false);
        setPublishing(false);
      }
    },
    [
      onPublishCandidate,
      publication,
      setConfirmingSave,
      setPublished,
      setPublishing,
      setPendingCandidate,
      setPublicationError,
    ]
  );
  const chat = useSourceThreadGeneration({
    projectId,
    conversationId,
    title,
    provider: model.selectedProvider ?? undefined,
    model: model.selectedModel ?? undefined,
    workspaceAssistant: {
      ...context,
      allowProposal,
      posture,
      onSchemaSettings: (id) => onSchemaCandidateChange?.(id ?? conversationId),
      onCandidate: (transitionId, turnId, previewOnly) => {
        if (!allowProposal) return;
        setPublicationError(null);
        pendingTurn.current = turnId;
        setPendingCandidate(transitionId);
        if (!previewOnly) void publishTransition(transitionId, turnId);
      },
    },
    onConversationCreated: (nextConversationId) => {
      setConversationId(nextConversationId);
      onConversationChange?.(nextConversationId);
    },
    createConversation: onCreateConversation,
  });
  const { setInput } = chat;
  useEffect(() => {
    if (!prefill) return;
    setInput(prefill);
    onPrefillApplied?.();
  }, [prefill, onPrefillApplied, setInput]);
  const messages = useMemo(() => {
    const persisted: WorkspaceComposeMessage[] = chat.messages.map((message) => ({
      author: message.role === 'user' ? 'You' : 'Assistant',
      content: message.content,
      id: message.id,
      role: message.role,
      ...(message.images?.length ? { images: message.images } : {}),
      ...(message.files?.length ? { files: message.files } : {}),
    }));
    if (chat.streamingContent.trim())
      persisted.push({
        author: 'Assistant',
        content: chat.streamingContent,
        id: `${conversationId ?? projectId}:streaming`,
        role: 'assistant',
      });
    return persisted;
  }, [chat.messages, chat.streamingContent, conversationId, projectId]);
  const chatView: WorkspaceComposeChatState = {
    error: chat.error,
    input: chat.input,
    isLoading: chat.isLoading,
    isStreaming: chat.isStreaming,
    citations: chat.citations,
    isThinking: chat.isThinking,
    messages,
    searchQuery: chat.searchQuery,
    send: () => chat.sendMessage(),
    setInput: chat.setInput,
    stop: chat.stopGenerating,
    thinkingContent: chat.thinkingContent,
    warning: chat.warning,
  };
  const assistantPublication = published?.action
    ? { ...published, cards: activityCards?.[published.action.actionId] }
    : published;
  const assistantRecords = useMemo(() => {
    const records: Record<string, AssistantActivityRecord> = {};
    for (const message of chat.messages) {
      if (message.role !== 'assistant') continue;
      const transcript = message.rings?.workspace_assistant;
      if (!transcript || typeof transcript !== 'object' || !('operations' in transcript)) continue;
      if (!Array.isArray(transcript.operations)) continue;
      const operations = transcript.operations.flatMap((event) => {
        if (!event || typeof event !== 'object' || event.type !== 'operation') return [];
        if (typeof event.operationId !== 'string' || typeof event.name !== 'string') return [];
        const result = event.result;
        return [
          {
            id: event.operationId,
            name: event.name,
            status: 'completed' as const,
            transitionId:
              result && typeof result === 'object' && typeof result.transitionId === 'string'
                ? result.transitionId
                : undefined,
            resultStatus:
              result && typeof result === 'object' && typeof result.status === 'string'
                ? result.status
                : undefined,
            resultMessage:
              result && typeof result === 'object' && typeof result.message === 'string'
                ? result.message
                : undefined,
            warnings:
              result && typeof result === 'object' && Array.isArray(result.warnings)
                ? result.warnings.filter(
                    (warning: unknown): warning is string => typeof warning === 'string'
                  )
                : undefined,
          },
        ];
      });
      const transitionId = operations.find((operation) => operation.transitionId)?.transitionId;
      const action = transitionId
        ? activityActions?.find((entry) => entry.generation?.transitionId === transitionId)
        : undefined;
      records[message.id] = {
        activity: { turnId: message.id, phase: 'complete', operations },
        publication: action
          ? {
              turnId: message.id,
              kind: 'published',
              action,
              cards: activityCards?.[action.actionId],
            }
          : null,
      };
    }
    return records;
  }, [chat.messages, activityActions, activityCards]);
  const [firstMessage, setFirstMessage] = useState<{
    text: string;
    images: AttachedImage[];
    files: File[];
  } | null>(null);
  const modeHelpId = useId();
  const sendStatus = chat.isStreaming
    ? 'Generating…'
    : chat.isLoading
      ? 'Sending…'
      : firstMessage || draftPreparation?.busy
        ? 'Preparing Draft…'
        : draftPreparation?.importing
          ? 'Confirm the Draft import to continue.'
          : model.loading
            ? 'Checking models…'
            : !model.isSelectionReady
              ? 'You can keep writing or add sources.'
              : 'Enter to send · Shift+Enter for a new line';
  const sendDisabled =
    Boolean(firstMessage || draftPreparation?.busy || draftPreparation?.importing) ||
    chat.isLoading ||
    model.loading ||
    !model.isSelectionReady ||
    (!chat.input.trim() && attachedImages.length === 0 && attachedFiles.length === 0);

  const publish = async () => {
    if (!allowProposal || !pendingCandidate) return;
    await publishTransition(pendingCandidate, pendingTurn.current);
  };
  const candidatePreview = preview?.transitionId === pendingCandidate ? preview : null;
  const previewCards = candidatePreview?.value
    ? expandComposeActivityCards(candidatePreview.value.cards)
    : [];

  const removeImage = (id: string) => {
    setAttachedImages((current) => {
      const removed = current.find((image) => image.id === id);
      if (removed) URL.revokeObjectURL(removed.preview);
      return current.filter((image) => image.id !== id);
    });
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const imageFiles = clipboardImageFiles(event.clipboardData);
    const documentFiles = clipboardDocumentFiles(event.clipboardData);
    if (!imageFiles.length && !documentFiles.length) return;
    if (!event.clipboardData.getData('text/plain')) event.preventDefault();
    const rejected = documentFiles
      .map((file) => unsupportedChatMaterialSourceMessage(file))
      .find(Boolean);
    setLocalError(rejected ?? null);
    const accepted = documentFiles.filter((file) => !unsupportedChatMaterialSourceMessage(file));
    if (accepted.length) setAttachedFiles((current) => [...current, ...accepted]);
    void Promise.all(imageFiles.map(fileToAttachedImage)).then((images) => {
      setAttachedImages((current) => [...current, ...images]);
    });
  };

  const dispatchMessage = useCallback(
    (text: string, images: AttachedImage[], files: File[]) => {
      chat.sendMessage(
        text || (images.length ? 'Attached image' : 'Attached file'),
        images.length || files.length
          ? { ...(images.length ? { images } : {}), ...(files.length ? { files } : {}) }
          : undefined
      );
      for (const image of images) URL.revokeObjectURL(image.preview);
      setAttachedImages([]);
      setAttachedFiles([]);
    },
    [chat.sendMessage]
  );

  useEffect(() => {
    if (draftPreparation?.error) setFirstMessage(null);
  }, [draftPreparation?.error]);

  useEffect(() => {
    if (draftPreparation || !firstMessage) return;
    setFirstMessage(null);
    dispatchMessage(firstMessage.text, firstMessage.images, firstMessage.files);
  }, [draftPreparation, firstMessage, dispatchMessage]);

  const sendComposer = () => {
    if (chat.isStreaming || sendDisabled) return;
    const text = chat.input.trim();
    if (draftPreparation) {
      setFirstMessage({ text, images: attachedImages, files: attachedFiles });
      draftPreparation.start();
      return;
    }
    dispatchMessage(text, attachedImages, attachedFiles);
  };

  return (
    <div className={styles.authoringAssistant}>
      <WorkspaceComposeChat
        assistantActivity={chat.workspaceActivity}
        assistantPublication={assistantPublication}
        assistantRecords={assistantRecords}
        onOpenTurn={onOpenTurn}
        schemaReceipt={schemaReceipt}
        assistantPublishing={
          publishing && publication.current?.turnId === chat.workspaceActivity?.turnId
        }
        chat={chatView}
        variant="discussion"
      />
      {confirmingSave ? (
        <output className={styles.authoringAssistantNotice}>
          Checking whether the Draft was saved…
        </output>
      ) : null}
      {pendingCandidate && publicationError && !confirmingSave ? (
        <section
          className={styles.candidateNotice}
          aria-label={
            publicationError.unconfirmed ? 'Draft save unconfirmed' : 'Proposal publication failed'
          }
        >
          <div>
            <AlertTriangle aria-hidden="true" />
            <span>
              <strong>
                {publicationError.unconfirmed
                  ? 'Draft save unconfirmed'
                  : 'Proposal publication failed'}
              </strong>
              <small>
                {publicationError.unconfirmed
                  ? 'Retry to confirm the same publication.'
                  : 'Review the error below, then retry publication.'}
              </small>
            </span>
          </div>
          <button
            disabled={publishing || !allowProposal}
            onClick={() => void publish()}
            type="button"
          >
            {publishing ? 'Publishing…' : 'Retry publication'}
          </button>
        </section>
      ) : null}
      {pendingCandidate && !publicationError && !publishing && onPreviewCandidate ? (
        <section className={styles.candidatePreview} aria-label="Draft preview">
          <div className={styles.candidatePreviewHeader}>
            <strong>
              Draft preview
              {candidatePreview?.value
                ? ` · Content r${candidatePreview.value.compositionRevision}`
                : ''}
            </strong>
            <button
              disabled={!candidatePreview?.value || !allowProposal}
              onClick={() => void publish()}
              type="button"
            >
              Apply to Draft
            </button>
          </div>
          {candidatePreview?.error ? (
            <p role="alert">
              {candidatePreview.error}{' '}
              <button
                type="button"
                onClick={() => {
                  setPreview(null);
                  setPreviewAttempt((attempt) => attempt + 1);
                }}
              >
                Retry preview
              </button>
            </p>
          ) : candidatePreview?.value ? (
            <>
              {candidatePreview.value.warnings.length ? (
                <details>
                  <summary>
                    Skipped changes and warnings ({candidatePreview.value.warnings.length})
                  </summary>
                  <ul>
                    {candidatePreview.value.warnings.map((warning, index) => (
                      <li key={`${index}-${warning}`}>{warning}</li>
                    ))}
                  </ul>
                </details>
              ) : null}
              <dl>
                {previewCards.map((card) => {
                  const node = card.after ?? card.before;
                  const title =
                    isComposeObject(node) && typeof node.slots.title === 'string'
                      ? node.slots.title
                      : undefined;
                  const fields = composeObjectFieldChanges(card.before, card.after);
                  const changes = fields.length
                    ? fields
                    : [{ key: '', before: card.before, after: card.after }];
                  return (
                    <div key={`${card.nodeId}-${card.path}`}>
                      <dt title={card.path}>{title ?? card.path}</dt>
                      {changes.map((change, index) => (
                        <dd key={`${index}-${change.key}`}>
                          {change.key ? <span>{change.key}</span> : null}
                          {change.before !== undefined ? (
                            <del>{activityValue(change.before)}</del>
                          ) : null}
                          {change.after !== undefined ? (
                            <ins>{activityValue(change.after)}</ins>
                          ) : null}
                        </dd>
                      ))}
                    </div>
                  );
                })}
              </dl>
            </>
          ) : (
            <output>Loading Draft changes…</output>
          )}
        </section>
      ) : null}
      {!allowProposal && proposalBlockedHint ? (
        <output className={styles.authoringAssistantHint}>{proposalBlockedHint}</output>
      ) : null}
      {publicationError || localError || chat.error || chat.warning ? (
        <p
          className={styles.authoringAssistantNotice}
          role={publicationError || localError || chat.error ? 'alert' : 'status'}
        >
          {publicationError?.message ?? localError ?? chat.error ?? chat.warning}
        </p>
      ) : null}
      {!model.isSelectionReady ? (
        <div className={styles.composerAvailability}>
          <InferenceAvailabilityNotice
            loading={model.loading}
            ready={model.isSelectionReady}
            error={model.availabilityError}
            onRetry={model.refresh}
          />
        </div>
      ) : null}
      {draftPreparation?.importing ? (
        <div className={styles.activityBootstrap}>
          <p>Import the existing draft to continue editing with its current changes.</p>
          <div>
            <button type="button" disabled={draftPreparation.busy} onClick={draftPreparation.start}>
              Import draft and continue
            </button>
            <button
              type="button"
              disabled={draftPreparation.busy}
              onClick={() => {
                setFirstMessage(null);
                draftPreparation.cancel();
              }}
            >
              Cancel import
            </button>
          </div>
        </div>
      ) : firstMessage && !draftPreparation?.error ? (
        <output className={styles.authoringAssistantHint}>Preparing your draft…</output>
      ) : null}
      {draftPreparation?.error ? (
        <p role="alert" className={styles.authoringAssistantNotice}>
          {draftPreparation.error}
        </p>
      ) : null}
      {beforeComposer}
      <fieldset
        className={styles.discussionComposer}
        aria-label="Message composer"
        disabled={Boolean(firstMessage)}
      >
        {contextLabel ? (
          <div className={styles.chatContext}>
            <Layers aria-hidden="true" /> <span title={contextLabel}>{contextLabel}</span>
            {context.selectedNodeId ? <small>Selected field</small> : null}
          </div>
        ) : null}
        <textarea
          aria-label="Workspace instruction"
          disabled={chat.isLoading}
          onChange={(event) => chat.setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            sendComposer();
          }}
          onPaste={handlePaste}
          placeholder={
            messages.length
              ? 'Reply, or ask the assistant to change this node…'
              : 'Describe what you’d like to change…'
          }
          rows={3}
          value={chat.input}
        />
        {attachedImages.length > 0 ? (
          <div className={styles.imagePreview}>
            {attachedImages.map((image) => (
              <span className={styles.imagePreviewItem} key={image.id}>
                <NextImage alt="" height={48} src={image.preview} unoptimized width={48} />
                <button
                  aria-label="Remove image"
                  onClick={() => removeImage(image.id)}
                  type="button"
                >
                  <X aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        ) : null}
        {attachedFiles.length > 0 ? (
          <div className={styles.imagePreview}>
            {attachedFiles.map((file, index) => (
              <span className={styles.filePreviewItem} key={`${file.name}-${index}`}>
                <FileText aria-hidden="true" />
                <span>{file.name}</span>
                <button
                  aria-label={`Remove ${file.name}`}
                  onClick={() =>
                    setAttachedFiles((current) => current.filter((_, at) => at !== index))
                  }
                  type="button"
                >
                  <X aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        ) : null}
        <div className={styles.discussionComposerFooter}>
          {sourcesControl}
          <div className={styles.composerSubmit}>
            <div className={styles.composerControl}>
              <span>Model</span>
              <GenerationModelSelector
                availability={model}
                onModelChange={model.handleModelChange}
                onThinkingChange={setThinking}
                selectedModel={model.selectedModel ?? ''}
                selectedProvider={model.selectedProvider ?? ''}
                supportsThinking={supportsThinking}
                thinkingEnabled={thinkingEnabled}
              />
            </div>
            <label className={styles.composerControl}>
              <span>Mode</span>
              <select
                aria-label="Proposal mode"
                aria-describedby={modeHelpId}
                className={styles.postureSelect}
                disabled={chat.isLoading}
                onChange={(event) =>
                  setPosture(event.currentTarget.value as WorkspaceProposalPosture)
                }
                title={proposalPostureOption(posture).title}
                value={posture}
              >
                {PROPOSAL_POSTURE_OPTIONS.map((option) => (
                  <option key={option.value} title={option.description} value={option.value}>
                    {option.shortLabel}
                  </option>
                ))}
              </select>
            </label>
            <details className={styles.composerModeHelp}>
              <summary aria-label={`About ${proposalPostureOption(posture).shortLabel} mode`}>
                <HelpCircle size={15} aria-hidden="true" />
              </summary>
              <p id={modeHelpId}>
                {proposalPostureOption(posture).title}. {proposalPostureOption(posture).description}
              </p>
            </details>
            <button
              title={
                chat.isStreaming ? 'Stop generating' : sendDisabled ? sendStatus : 'Send message'
              }
              aria-label={chat.isStreaming ? 'Stop generating' : 'Send message'}
              className={styles.send}
              disabled={!chat.isStreaming && sendDisabled}
              onClick={() => (chat.isStreaming ? chat.stopGenerating() : sendComposer())}
              type="button"
            >
              {chat.isStreaming ? (
                <Square aria-hidden="true" className="size-4 fill-current text-current" />
              ) : chat.isLoading || firstMessage || draftPreparation?.busy ? (
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              ) : (
                <ArrowUp aria-hidden="true" className="size-4" />
              )}
            </button>
          </div>
        </div>
        <output className={styles.composerSendStatus} aria-live="polite">
          {sendStatus}
        </output>
      </fieldset>
    </div>
  );
}
