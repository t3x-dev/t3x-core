'use client';

import type {
  WorkspaceAuthoringAction,
  WorkspaceAuthoringCard,
  WorkspaceAuthoringOutcome,
  WorkspaceAuthoringView,
  WorkspaceGenerationPreview,
} from '@t3x-dev/api-client';
import { WorkspaceClarificationSchema } from '@t3x-dev/api-client';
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
  useLayoutEffect,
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
import { providerSupports } from '@/domain/providerCapabilities';
import { authoringSemanticPath } from '@/domain/workspaces/authoringReview';
import type { OpenChatTarget } from '@/domain/workspaces/chatReferences';
import { useChatModelSelection } from '@/hooks/shared/useChatModelSelection';
import {
  useSourceThreadSessionRef,
  useSourceThreadSessionState,
  useWorkspaceAssistantSession,
} from '@/hooks/sourceThreads/sourceThreadSession';
import { useSourceThreadGeneration } from '@/hooks/sourceThreads/useSourceThreadGeneration';
import { useComposeProposalPosture } from '@/hooks/workspaces/useComposeProposalPosture';
import type { useNewChatTarget } from '@/hooks/workspaces/useNewChatTarget';
import type { WorkspaceAssistantContext } from '@/hooks/workspaces/useWorkspaceAuthoring';
import { useWorkspaceReady } from '@/hooks/workspaces/workspaceRoute';
import { useChatSessionStore } from '@/store/chatSessionStore';
import type { AttachedImage } from '@/types/generation';
import type { WorkspaceProposalPosture } from '@/types/workspaces';
import { PROPOSAL_POSTURE_OPTIONS, proposalPostureOption } from './ProposalPostureSelector';
import type { AssistantActivityRecord, AssistantPublication } from './WorkspaceAssistantActivity';
import { WorkspaceChatTarget } from './WorkspaceChatTarget';
import {
  type SchemaReceipt,
  WorkspaceComposeChat,
  type WorkspaceComposeChatState,
  type WorkspaceComposeMessage,
} from './WorkspaceComposeChat';
import styles from './WorkspaceComposeSurface.module.css';
import { ProposalCard } from './WorkspaceReplyTool';

export function ComposeAuthoringAssistant({
  projectId,
  conversationId,
  title,
  context,
  draftKey,
  folder,
  onDraftEdit,
  onConversationCreated,
  onPublishCandidate,
  onPreviewCandidate,
  pendingCandidates,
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
  chatTarget,
  onOpenTurn,
  schemaReceipt,
}: {
  projectId: string;
  onSchemaCandidateChange?: (conversationId?: string) => void;
  onConversationChange?: (conversationId: string | undefined) => void;
  draftPreparation?: {
    start: () => void;
    busy: boolean;
    error?: string | null;
    importing: boolean;
    cancel: () => void;
  };
  beforeComposer?: ReactNode;
  chatTarget?: ReturnType<typeof useNewChatTarget>;
  schemaReceipt?: SchemaReceipt;
  onOpenTurn?: OpenChatTarget;
  conversationId?: string;
  title?: string;
  context: WorkspaceAssistantContext;
  draftKey?: string;
  folder?: { id: string; name: string };
  onDraftEdit?: () => void;
  onConversationCreated?: (id: string) => void;
  onPublishCandidate: (
    transitionId: string,
    requestId: string,
    onConfirming?: () => void
  ) => Promise<WorkspaceAuthoringOutcome>;
  onPreviewCandidate?: (
    transitionId: string,
    signal: AbortSignal
  ) => Promise<WorkspaceGenerationPreview>;
  pendingCandidates?: WorkspaceAuthoringView['pendingCandidates'];
  activityActions?: WorkspaceAuthoringAction[];
  activityCards?: Record<string, WorkspaceAuthoringCard[]>;
  prefill?: string | null;
  onPrefillApplied?: () => void;
  sourcesControl?: ReactNode;
  allowProposal?: boolean;
  proposalBlockedHint?: string;
  contextLabel?: string;
}) {
  const session = useWorkspaceAssistantSession(
    projectId,
    context.workspaceId,
    conversationId,
    draftKey
  );
  const visibleCallbacks = useSourceThreadSessionRef<{
    onConversationChange: typeof onConversationChange;
    onSchemaCandidateChange: typeof onSchemaCandidateChange;
  } | null>(session, 'compose.visibleCallbacks', null);
  useLayoutEffect(() => {
    visibleCallbacks.current = { onConversationChange, onSchemaCandidateChange };
    return () => {
      visibleCallbacks.current = null;
    };
  }, [visibleCallbacks, onConversationChange, onSchemaCandidateChange]);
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
    workspaceRevision: number;
    value?: WorkspaceGenerationPreview;
    error?: string;
  } | null>(null);
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const [liveCandidate, setLiveCandidate] = useSourceThreadSessionState<{
    transitionId: string;
    turnId?: string;
  } | null>(session, 'compose.pendingCandidate', null);
  const [published, setPublished] = useSourceThreadSessionState<
    (AssistantPublication & { transitionId: string }) | null
  >(session, 'compose.published', null);
  const [attachedImages, setAttachedImages] = useSourceThreadSessionState<AttachedImage[]>(
    session,
    'compose.attachedImages',
    []
  );
  const [attachedFiles, setAttachedFiles] = useSourceThreadSessionState<File[]>(
    session,
    'compose.attachedFiles',
    []
  );
  const publication = useSourceThreadSessionRef<{
    transitionId: string;
    requestId: string;
    turnId?: string;
  } | null>(session, 'compose.publication', null);
  const inFlight = useSourceThreadSessionRef(session, 'compose.applying', false);
  const handled = useSourceThreadSessionRef(session, 'compose.handled', new Set<string>());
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

  const publishTransition = useCallback(
    async (transitionId: string, turnId?: string) => {
      if (inFlight.current || handled.current.has(transitionId)) return;
      if (publication.current && publication.current.transitionId !== transitionId) return;
      inFlight.current = true;
      // A Transition identifies one immutable candidate. A reload can reconstruct this ID
      // from an authorized preview without retaining private command data in storage.
      const identity =
        publication.current?.transitionId === transitionId
          ? publication.current
          : { transitionId, requestId: `compose:${transitionId}`, turnId };
      publication.current = identity;
      setPublishing(true);
      setLocalError(null);
      try {
        const outcome = await onPublishCandidate(identity.transitionId, identity.requestId, () =>
          setConfirmingSave(true)
        );
        handled.current.add(transitionId);
        if (identity.turnId)
          setPublished({
            transitionId,
            turnId: identity.turnId,
            kind: outcome.kind,
            action: outcome.action,
          });
        publication.current = null;
        setLiveCandidate(null);
        setPublicationError(null);
      } catch (error) {
        const status =
          error instanceof Error && 'status' in error ? Number(error.status) : undefined;
        const refused = !!status && status >= 400 && status < 500 && status !== 408;
        if (refused) {
          publication.current = null;
          handled.current.add(transitionId);
          setLiveCandidate(null);
        }
        setPublicationError({
          message: error instanceof Error ? error.message : 'Could not publish this proposal.',
          unconfirmed: !refused,
        });
      } finally {
        inFlight.current = false;
        setConfirmingSave(false);
        setPublishing(false);
      }
    },
    [
      onPublishCandidate,
      inFlight,
      handled,
      publication,
      setConfirmingSave,
      setPublished,
      setLiveCandidate,
      setPublishing,
      setPublicationError,
    ]
  );
  // A refresh can resolve an interrupted save without replaying the command.
  useEffect(() => {
    const request = publication.current;
    if (!publicationError?.unconfirmed || !request || publishing) return;
    const action = activityActions?.find(
      (entry) =>
        entry.actionId === request.requestId &&
        entry.generation?.transitionId === request.transitionId
    );
    if (!action) return;
    handled.current.add(request.transitionId);
    if (request.turnId)
      setPublished({
        transitionId: request.transitionId,
        turnId: request.turnId,
        kind: 'reused',
        action,
      });
    publication.current = null;
    setLiveCandidate(null);
    setPublicationError(null);
  }, [
    publication,
    publicationError,
    activityActions,
    handled,
    publishing,
    setPublished,
    setLiveCandidate,
    setPublicationError,
  ]);
  const onConversationMissing = useCallback(
    (id: string) => {
      if (id === conversationId) visibleCallbacks.current?.onConversationChange?.(undefined);
    },
    [conversationId, visibleCallbacks]
  );
  const chat = useSourceThreadGeneration({
    projectId,
    conversationId,
    draftKey,
    folder,
    title,
    provider: model.selectedProvider ?? undefined,
    model: model.selectedModel ?? undefined,
    workspaceAssistant: {
      ...context,
      allowProposal,
      posture,
      onSchemaSettings: (id) =>
        visibleCallbacks.current?.onSchemaCandidateChange?.(id ?? conversationId),
      onCandidate: (transitionId, turnId, previewOnly) => {
        if (
          !allowProposal ||
          handled.current.has(transitionId) ||
          inFlight.current ||
          publication.current
        )
          return;
        setPublicationError(null);
        setLiveCandidate({ transitionId, turnId });
        if (!previewOnly) void publishTransition(transitionId, turnId);
      },
    },
    onConversationCreated,
    onConversationMissing,
  });
  useWorkspaceReady(!chat.isLoading || !!chat.error);
  const { setInput } = chat;
  const editInput = (value: string) => {
    setInput(value);
    onDraftEdit?.();
  };
  const instruction = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const input = instruction.current;
    if (!input || window.CSS?.supports?.('field-sizing', 'content')) return;

    const resize = () => {
      input.style.height = '';
      if (chat.input) input.style.height = `${input.scrollHeight}px`;
    };
    resize();
    if (!chat.input || !window.ResizeObserver) return;
    let width = input.clientWidth;
    const observer = new ResizeObserver(() => {
      if (input.clientWidth === width) return;
      width = input.clientWidth;
      resize();
    });
    observer.observe(input);
    return () => observer.disconnect();
  }, [chat.input]);
  const appliedPrefill = useRef<string | null>(null);
  useEffect(() => {
    if (!prefill) {
      appliedPrefill.current = null;
      return;
    }
    if (chat.isLoading || prefill === appliedPrefill.current) return;
    appliedPrefill.current = prefill;
    // Preserve unsent instructions when returning from a field discussion.
    if (!chat.input.endsWith(prefill)) setInput(chat.input ? chat.input + '\n' + prefill : prefill);
    onPrefillApplied?.();
  }, [prefill, chat.isLoading, chat.input, onPrefillApplied, setInput]);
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
    loadEarlier: chat.hasMore ? chat.loadMore : undefined,
    loadingEarlier: chat.isLoadingMore,
    error: chat.error,
    input: chat.input,
    isLoading: chat.isLoading,
    isStreaming: chat.isStreaming,
    citations: chat.citations,
    isThinking: chat.isThinking,
    messages,
    searchQuery: chat.searchQuery,
    send: () => chat.sendMessage(),
    setInput: editInput,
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
        if (event.status !== undefined && event.status !== 'completed') return [];
        if (typeof event.operationId !== 'string' || typeof event.name !== 'string') return [];
        const result = event.result;
        return [
          {
            question:
              event.name === 'askClarification'
                ? WorkspaceClarificationSchema.safeParse(result?.question).data
                : undefined,
            id: event.operationId,
            name: event.name,
            status: 'completed' as const,
            transitionId:
              event.name === 'requestProposal' &&
              result &&
              typeof result === 'object' &&
              result.kind !== 'schema' &&
              typeof result.transitionId === 'string'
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
      const proposals = operations.flatMap((operation) =>
        operation.transitionId ? [operation.transitionId] : []
      );
      const recent = published && proposals.includes(published.transitionId) ? published : null;
      const action =
        recent?.action ??
        activityActions?.find(
          (entry) => entry.generation && proposals.includes(entry.generation.transitionId)
        );
      records[message.id] = {
        activity: { turnId: message.id, phase: 'complete', operations },
        publication: action
          ? {
              turnId: message.id,
              kind: recent?.kind ?? 'published',
              action,
              cards: activityCards?.[action.actionId],
            }
          : recent,
      };
    }
    return records;
  }, [chat.messages, activityActions, activityCards, published]);
  const [firstMessage, setFirstMessage] = useSourceThreadSessionState<{
    text: string;
    images: AttachedImage[];
    files: File[];
  } | null>(session, 'compose.preparingMessage', null);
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
              : null;
  const sendDisabled =
    chatTarget?.switching ||
    Boolean(
      chat.pendingMessage || firstMessage || draftPreparation?.busy || draftPreparation?.importing
    ) ||
    chat.isLoading ||
    publishing ||
    publicationError?.unconfirmed === true ||
    model.loading ||
    !model.isSelectionReady ||
    (!chat.input.trim() && attachedImages.length === 0 && attachedFiles.length === 0);

  // Server candidates belong to the Workspace; only restore ones evidenced by this chat.
  const restoredCandidate = useMemo(() => {
    const latest = chat.messages.at(-1);
    if (!pendingCandidates?.length || latest?.role !== 'assistant') return null;
    const turnByTransition = new Map<string, string>();
    for (const { activity } of Object.values(assistantRecords)) {
      if (activity.turnId !== latest.id) continue;
      for (const operation of activity.operations) {
        if (operation.name === 'requestProposal' && operation.transitionId) {
          turnByTransition.set(operation.transitionId, activity.turnId);
        }
      }
    }
    for (const candidate of pendingCandidates) {
      const turnId = turnByTransition.get(candidate.transitionId);
      if (
        candidate.status === 'candidate' &&
        candidate.workspaceRevision === context.workspaceRevision &&
        !handled.current.has(candidate.transitionId) &&
        candidate.transitionId !== published?.transitionId &&
        turnId
      )
        return { transitionId: candidate.transitionId, turnId };
    }
    return null;
  }, [
    assistantRecords,
    pendingCandidates,
    published?.transitionId,
    chat.messages,
    context.workspaceRevision,
    handled,
  ]);
  const pending = liveCandidate ?? restoredCandidate;
  const workspaceRevision = context.workspaceRevision;
  const pendingCandidate = pending?.transitionId;
  useEffect(() => {
    if (!pendingCandidate || !onPreviewCandidate || publishing || publicationError) return;
    const controller = new AbortController();
    void onPreviewCandidate(pendingCandidate, controller.signal).then(
      (value) => {
        if (controller.signal.aborted) return;
        if (
          value.workspaceRevision !== undefined &&
          value.workspaceRevision !== workspaceRevision
        ) {
          setPreview({
            transitionId: pendingCandidate,
            workspaceRevision,
            error:
              'This proposal is for another Draft revision. Refresh and request a new preview.',
          });
        } else setPreview({ transitionId: pendingCandidate, workspaceRevision, value });
      },
      (error: unknown) => {
        if (!controller.signal.aborted)
          setPreview({
            transitionId: pendingCandidate,
            workspaceRevision,
            error: error instanceof Error ? error.message : 'Could not load the Draft preview.',
          });
      }
    );
    return () => controller.abort();
  }, [
    onPreviewCandidate,
    pendingCandidate,
    previewAttempt,
    publicationError,
    publishing,
    workspaceRevision,
  ]);
  const publish = async () => {
    if (!allowProposal || !pending || publishing) return;
    if (!publication.current && (candidatePreview?.value?.canApply !== true || chat.isLoading))
      return;
    await publishTransition(pending.transitionId, pending.turnId);
  };
  const candidatePreview =
    preview?.transitionId === pendingCandidate && preview?.workspaceRevision === workspaceRevision
      ? preview
      : null;
  // The preview endpoint describes generation. A chat operation can also
  // disclose why the candidate was held for inspection instead of applied.
  const operationWarnings = pendingCandidate
    ? [chat.workspaceActivity, pending?.turnId && assistantRecords[pending.turnId]?.activity]
        .flatMap((activity) => (activity ? activity.operations : []))
        .find((operation) => operation.transitionId === pendingCandidate)?.warnings
    : undefined;
  const previewWithWarnings =
    candidatePreview?.value && operationWarnings?.length
      ? {
          ...candidatePreview.value,
          warnings: [...new Set([...operationWarnings, ...candidatePreview.value.warnings])],
        }
      : candidatePreview?.value;
  const proposalCard =
    pendingCandidate && !publicationError && onPreviewCandidate
      ? {
          transitionId: pendingCandidate,
          preview: previewWithWarnings,
          content: publishing ? (
            <output className={styles.authoringAssistantNotice}>Applying to Draft…</output>
          ) : (
            <ProposalCard
              transitionId={pendingCandidate}
              preview={previewWithWarnings}
              error={candidatePreview?.error}
              retry={() => {
                setPreview(null);
                setPreviewAttempt((attempt) => attempt + 1);
              }}
              blocked={chat.isLoading || !allowProposal}
              apply={() => void publish()}
              open={onOpenTurn}
            />
          ),
        }
      : undefined;

  const removeImage = (id: string) => {
    setAttachedImages((current) => current.filter((image) => image.id !== id));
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
    if (accepted.length || imageFiles.length) onDraftEdit?.();
    if (accepted.length) setAttachedFiles((current) => [...current, ...accepted]);
    void Promise.all(imageFiles.map(fileToAttachedImage)).then((images) => {
      setAttachedImages((current) => [...current, ...images]);
    });
  };

  const dispatchMessage = useCallback(
    (text: string, images: AttachedImage[], files: File[]) => {
      if (liveCandidate && !publication.current) {
        handled.current.add(liveCandidate.transitionId);
        setLiveCandidate(null);
      }
      if (!publication.current) setPublicationError(null);
      chat.sendMessage(
        text,
        images.length || files.length
          ? { ...(images.length ? { images } : {}), ...(files.length ? { files } : {}) }
          : undefined
      );
      setAttachedImages([]);
      setAttachedFiles([]);
    },
    [
      chat.sendMessage,
      setAttachedImages,
      setAttachedFiles,
      liveCandidate,
      publication,
      handled,
      setLiveCandidate,
      setPublicationError,
    ]
  );

  useEffect(() => {
    if (draftPreparation?.error) setFirstMessage(null);
  }, [draftPreparation?.error, setFirstMessage]);

  useEffect(() => {
    if (draftPreparation || chat.isLoading || !firstMessage) return;
    setFirstMessage(null);
    dispatchMessage(firstMessage.text, firstMessage.images, firstMessage.files);
  }, [draftPreparation, chat.isLoading, firstMessage, dispatchMessage, setFirstMessage]);

  const sendComposer = () => {
    if (chat.isStreaming || sendDisabled) return;
    const text = chat.input;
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
        proposalCard={proposalCard}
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
      {publicationError && !confirmingSave ? (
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
                  : 'Check your access and the current Draft before requesting a new proposal.'}
              </small>
            </span>
          </div>
          {publicationError.unconfirmed && (
            <button
              disabled={publishing || !allowProposal}
              onClick={() => void publish()}
              type="button"
            >
              {publishing ? 'Publishing…' : 'Retry publication'}
            </button>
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
      {chat.pendingMessage && !chat.isStreaming ? (
        <section className={styles.candidateNotice} aria-label="Pending message">
          <div>
            <AlertTriangle aria-hidden="true" />
            <span>
              <strong>
                {chat.pendingMessage.canWithdraw
                  ? 'Message could not be sent'
                  : 'Message not confirmed'}
              </strong>
              <small>{chat.pendingMessage.text}</small>
              {chat.pendingMessage.attachments.length ? (
                <small>{chat.pendingMessage.attachments.join(', ')}</small>
              ) : null}
            </span>
          </div>
          <button type="button" disabled={chat.isLoading} onClick={chat.retryPendingMessage}>
            Retry message
          </button>
          {chat.pendingMessage.canWithdraw ? (
            <>
              {!chat.input && !attachedImages.length && !attachedFiles.length ? (
                <button
                  type="button"
                  disabled={chat.isLoading}
                  onClick={() => {
                    const message = chat.withdrawPendingMessage();
                    if (!message) return;
                    setInput(message.text);
                    setAttachedImages(message.options?.images ?? []);
                    setAttachedFiles(message.options?.files ?? []);
                    instruction.current?.focus();
                  }}
                >
                  Edit message
                </button>
              ) : null}
              <button type="button" disabled={chat.isLoading} onClick={chat.withdrawPendingMessage}>
                Discard failed message
              </button>
            </>
          ) : null}
        </section>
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
        <div className={styles.activityBootstrap}>
          <output>Preparing your draft…</output>
          <button type="button" onClick={() => setFirstMessage(null)}>
            Cancel send
          </button>
        </div>
      ) : null}
      {draftPreparation?.error ? (
        <p role="alert" className={styles.authoringAssistantNotice}>
          {draftPreparation.error}
        </p>
      ) : null}
      {beforeComposer}
      {chatTarget ? (
        <WorkspaceChatTarget
          current={chatTarget.current}
          disabled={Boolean(
            chatTarget.switching ||
              firstMessage ||
              chat.pendingMessage ||
              chat.isLoading ||
              chat.isStreaming ||
              draftPreparation?.busy ||
              draftPreparation?.importing
          )}
          onChoose={
            conversationId ? undefined : (target) => chatTarget.switchTarget(target, chat.input)
          }
        />
      ) : null}
      <fieldset
        className={styles.discussionComposer}
        aria-label="Message composer"
        disabled={Boolean(firstMessage || chatTarget?.switching)}
      >
        {contextLabel ? (
          <div className={styles.chatContext}>
            <Layers aria-hidden="true" /> <span title={contextLabel}>{contextLabel}</span>
            {context.selectedPath ? (
              <small title={context.selectedPath}>
                {authoringSemanticPath(context.selectedPath) ?? context.selectedPath}
              </small>
            ) : context.selectedNodeId ? (
              <small>Selected field</small>
            ) : null}
          </div>
        ) : null}
        <textarea
          aria-label="Workspace instruction"
          ref={instruction}
          disabled={chat.isLoading}
          onChange={(event) => editInput(event.currentTarget.value)}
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
          rows={2}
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
              <summary aria-label="Composer help">
                <HelpCircle size={15} aria-hidden="true" />
              </summary>
              <p id={modeHelpId}>
                {proposalPostureOption(posture).title}. {proposalPostureOption(posture).description}
                <span>Enter to send · Shift+Enter for a new line</span>
              </p>
            </details>
            <button
              title={chat.isStreaming ? 'Stop generating' : (sendStatus ?? 'Send message')}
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
