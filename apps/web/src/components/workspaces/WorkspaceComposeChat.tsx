'use client';

import type { WorkspaceClarification, WorkspaceGenerationPreview } from '@t3x-dev/api-client';
import {
  ArrowUpRight,
  Braces,
  Check,
  ChevronRight,
  Copy,
  FileText,
  Loader2,
  Search,
  Sparkles,
  Terminal,
} from 'lucide-react';
import Image from 'next/image';
import { lazy, type ReactNode, Suspense, useCallback, useState } from 'react';
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationScrollButton,
} from '@/components/ai-elements/conversation';
import { MessageAction, MessageActions } from '@/components/ai-elements/message';
import type { MessageResponseProps } from '@/components/ai-elements/message-response';
import {
  chatReference,
  type OpenChatTarget,
  type ReplyTarget,
  turnTarget,
} from '@/domain/workspaces/chatReferences';
import type { ChatMessageFile, ChatMessageImage } from '@/hooks/conversations/useChatHistory';
import { useMaterialImageSrc } from '@/hooks/materials/useMaterialImageSrc';
import type {
  WorkspaceAssistantActivity as AssistantActivity,
  useSourceThreadGeneration,
} from '@/hooks/sourceThreads/useSourceThreadGeneration';
import { cn } from '@/utils/cn';
import {
  type AssistantActivityRecord,
  type AssistantPublication,
  WorkspaceAssistantActivity,
  WorkspaceTurnReceipt,
} from './WorkspaceAssistantActivity';
import receiptStyles from './WorkspaceAssistantActivity.module.css';
import styles from './WorkspaceComposeChat.module.css';

const RichMessageResponse = lazy(() =>
  import('./WorkspaceMessageResponse').then(({ WorkspaceMessageResponse }) => ({
    default: WorkspaceMessageResponse,
  }))
);

function MessageResponse({
  children,
  className,
  ...props
}: MessageResponseProps & { references?: boolean }) {
  return (
    <Suspense fallback={<div className={cn('whitespace-pre-wrap', className)}>{children}</div>}>
      <RichMessageResponse className={className} {...props}>
        {children}
      </RichMessageResponse>
    </Suspense>
  );
}

export interface WorkspaceComposeMessage {
  author: string;
  content: string;
  id: string;
  role: 'assistant' | 'user';
  images?: ChatMessageImage[];
  files?: ChatMessageFile[];
}

type SourceThreadGeneration = ReturnType<typeof useSourceThreadGeneration>;

export interface WorkspaceComposeChatState {
  loadEarlier?: () => void;
  loadingEarlier?: boolean;
  error: string | null;
  input: string;
  isLoading: boolean;
  isStreaming: boolean;
  citations: SourceThreadGeneration['citations'];
  isThinking: boolean;
  messages: WorkspaceComposeMessage[];
  searchQuery: SourceThreadGeneration['searchQuery'];
  send: () => void;
  setInput: (value: string) => void;
  stop: () => void;
  thinkingContent: string;
  warning: SourceThreadGeneration['warning'];
}

type WorkspaceComposeCitation = NonNullable<WorkspaceComposeChatState['citations']>[number];

const STREAM_ANIMATION = {
  animation: 'fadeIn',
  duration: 90,
  easing: 'cubic-bezier(0.2, 0, 0, 1)',
  maxBacklogMs: 160,
  sep: 'char',
  stagger: 1,
} as const;

export interface SchemaReceipt {
  settingsIds: string[];
  open: () => void;
}

interface WorkspaceComposeChatProps {
  chat: WorkspaceComposeChatState;
  variant?: 'default' | 'discussion';
  assistantActivity?: AssistantActivity | null;
  assistantPublication?: AssistantPublication | null;
  assistantPublishing?: boolean;
  schemaReceipt?: SchemaReceipt;
  onOpenTurn?: OpenChatTarget;
  proposalCard?: { transitionId: string; preview?: WorkspaceGenerationPreview; content: ReactNode };
  assistantRecords?: Record<string, AssistantActivityRecord>;
}

export function WorkspaceComposeChat({
  chat,
  variant = 'default',
  assistantActivity,
  assistantPublication,
  assistantPublishing = false,
  assistantRecords,
  onOpenTurn,
  proposalCard,
  schemaReceipt,
}: WorkspaceComposeChatProps) {
  const [copyError, setCopyError] = useState<string | null>(null);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const messages = chat.messages ?? [];
  const citations = chat.citations ?? [];
  const latestAssistantId = [...messages]
    .reverse()
    .find((message) => message.role === 'assistant')?.id;
  const currentActivity = assistantActivity;
  const currentPublication =
    assistantPublication?.turnId === currentActivity?.turnId ? assistantPublication : null;
  const proposalOwner =
    proposalCard &&
    messages.findLast(
      (message) =>
        message.role === 'assistant' &&
        assistantRecords?.[message.id]?.activity.operations.some(
          (operation) => operation.transitionId === proposalCard.transitionId
        )
    );

  const copyMessage = useCallback(async (messageId: string, content: string) => {
    if (!content.trim()) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopyError(null);
    } catch {
      setCopyError('Could not copy. Select the response text to copy it.');
      return;
    }
    setCopiedMessageId(messageId);
    window.setTimeout(() => {
      setCopiedMessageId((current) => (current === messageId ? null : current));
    }, 1200);
  }, []);

  return (
    <Conversation
      initial="instant"
      className={cn(
        'min-h-0 bg-[var(--surface-panel)] text-[var(--text-primary)]',
        variant === 'discussion' && styles.discussion
      )}
    >
      <ConversationContent
        scrollClassName="chat-scrollbar"
        className={cn(styles.content, variant === 'discussion' && styles.discussionContent)}
      >
        {chat.loadEarlier && (
          <button
            type="button"
            className={styles.inlineLink}
            disabled={chat.loadingEarlier}
            onClick={chat.loadEarlier}
          >
            {chat.loadingEarlier ? 'Loading earlier messages…' : 'Load earlier messages'}
          </button>
        )}
        {messages.length === 0 && !chat.isLoading ? (
          <ConversationEmptyState
            className={cn(
              'my-auto min-h-[260px] items-start gap-5 px-0 py-10 text-left',
              variant === 'discussion' && styles.discussionWelcome
            )}
          >
            <span className="flex size-10 items-center justify-center rounded-xl border border-[var(--stroke-divider)] bg-[var(--surface-app)]">
              {variant === 'discussion' ? (
                <Sparkles aria-hidden="true" className="size-5 text-[var(--accent-conversation)]" />
              ) : (
                <Terminal className="size-5" aria-hidden="true" />
              )}
            </span>
            <div>
              <h2
                className={
                  variant === 'discussion'
                    ? styles.welcomeTitle
                    : 'text-2xl font-semibold tracking-tight'
                }
              >
                {variant === 'discussion'
                  ? 'Work through it together.'
                  : 'What would you like to change?'}
              </h2>
              {variant === 'discussion' ? (
                <p className="mt-2 max-w-[32rem] text-[13px] leading-5 text-[var(--text-secondary)]">
                  Ask about the current Draft, selected sources, or the node you are inspecting.
                  Changes are only published after validation.
                </p>
              ) : null}
            </div>
            {variant !== 'discussion' ? (
              <div className="grid w-full gap-2 sm:grid-cols-3">
                {[
                  [
                    'Explore',
                    'Understand this workspace',
                    'Explain the current workspace and the changes it contains.',
                  ],
                  [
                    'Refine',
                    'Make a focused change',
                    'Help me refine this workspace. Ask me what I want to change first.',
                  ],
                  [
                    'Review',
                    'Find gaps and next steps',
                    'Review the current proposal for missing requirements and open questions.',
                  ],
                ].map(([label, title, prompt]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => {
                      chat.setInput(prompt!);
                      document
                        .querySelector<HTMLTextAreaElement>('[aria-label="Workspace instruction"]')
                        ?.focus();
                    }}
                    className="group rounded-xl border border-[var(--stroke-divider)] p-3 text-left transition-colors hover:bg-[var(--surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                  >
                    <span className="flex items-center justify-between text-xs text-[var(--text-tertiary)]">
                      {label}
                      <ArrowUpRight className="size-3.5" aria-hidden="true" />
                    </span>
                    <span className="mt-2 block text-[13px] font-medium leading-5">{title}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </ConversationEmptyState>
        ) : null}
        {copyError ? (
          <p role="alert" className="text-xs text-[var(--status-error)]">
            {copyError}
          </p>
        ) : null}
        {messages.map((message) => {
          const isStreaming = message.id.endsWith(':streaming');
          const showCurrentStreamMeta = isStreaming && message.id === latestAssistantId;
          const showLiveActivity =
            currentActivity &&
            messages.at(-1)?.role === 'assistant' &&
            message.role === 'assistant' &&
            message.id === latestAssistantId;
          const record = showLiveActivity
            ? {
                activity: currentActivity,
                publication: currentPublication ?? assistantRecords?.[message.id]?.publication,
              }
            : assistantRecords?.[message.id];
          const proposalId =
            record?.publication?.action?.generation?.transitionId ??
            (proposalOwner?.id === message.id ? proposalCard?.transitionId : undefined);
          const operation = record?.activity.operations.findLast(
            (op) =>
              op.name === 'requestProposal' &&
              op.status === 'completed' &&
              op.transitionId &&
              (!proposalId || op.transitionId === proposalId)
          );
          const question = record?.activity.operations.find(
            (op) => op.name === 'askClarification' && op.status === 'completed'
          )?.question;
          const turn: ReplyTarget | undefined = record?.publication?.action
            ? turnTarget(record.publication.action, operation?.id)
            : proposalOwner?.id === message.id && proposalCard?.preview
              ? {
                  kind: 'candidate',
                  transitionId: proposalCard.transitionId,
                  preview: proposalCard.preview,
                }
              : operation?.transitionId && record?.publication?.kind !== 'no_change'
                ? { kind: 'turn', operationId: operation.id, transitionId: operation.transitionId }
                : undefined;
          const hasSchemaReceipt =
            schemaReceipt &&
            record?.activity.operations.some(
              (op) =>
                op.name === 'showSchemaChangeCard' &&
                op.status === 'completed' &&
                schemaReceipt.settingsIds.includes(op.id)
            );
          return (
            <ComposeChatMessage
              onOpen={onOpenTurn}
              turn={turn}
              receipt={
                onOpenTurn && record?.publication?.action ? (
                  <WorkspaceTurnReceipt
                    changes={{ action: record.publication.action, cards: record.publication.cards }}
                    onOpen={onOpenTurn}
                    operationId={operation?.id}
                  />
                ) : proposalOwner?.id === message.id &&
                  !(showLiveActivity && assistantPublishing) ? (
                  proposalCard?.content
                ) : question && message === messages.at(-1) && !chat.isLoading ? (
                  <QuestionOptions question={question} chat={chat} />
                ) : onOpenTurn &&
                  turn &&
                  operation?.transitionId !== proposalCard?.transitionId &&
                  !(showLiveActivity && assistantPublishing) ? (
                  <button
                    className={styles.inlineLink}
                    data-reply-id={operation?.transitionId}
                    type="button"
                    onClick={(event) => onOpenTurn(turn, event.currentTarget)}
                  >
                    Check proposal receipt
                  </button>
                ) : hasSchemaReceipt ? (
                  <button
                    type="button"
                    className={receiptStyles.receipt}
                    onClick={schemaReceipt.open}
                  >
                    <Braces aria-hidden="true" />
                    <span className={receiptStyles.receiptBody}>
                      <strong>View Schema proposal</strong>
                      <small>Review the proposed definition before confirming</small>
                    </span>
                    <ChevronRight aria-hidden="true" />
                  </button>
                ) : undefined
              }
              copied={copiedMessageId === message.id}
              isStreaming={isStreaming}
              key={message.id}
              message={message}
              onCopy={() => void copyMessage(message.id, message.content)}
              variant={variant}
            >
              {record ? (
                <WorkspaceAssistantActivity
                  compact={Boolean(onOpenTurn)}
                  activity={record.activity}
                  publishing={Boolean(showLiveActivity && assistantPublishing)}
                  publication={record.publication}
                />
              ) : null}
              {showCurrentStreamMeta ? (
                <CurrentStreamMeta
                  citations={citations}
                  isThinking={chat.isThinking}
                  searchQuery={chat.searchQuery}
                  thinkingContent={chat.thinkingContent}
                />
              ) : null}
            </ComposeChatMessage>
          );
        })}
        {currentActivity && messages.at(-1)?.role === 'user' ? (
          <div className={styles.activityOnly}>
            <WorkspaceAssistantActivity
              activity={currentActivity}
              publishing={assistantPublishing}
              publication={currentPublication}
            />
            {onOpenTurn && currentPublication?.action ? (
              <WorkspaceTurnReceipt
                changes={{ action: currentPublication.action, cards: currentPublication.cards }}
                onOpen={onOpenTurn}
                operationId={
                  currentActivity.operations.find(
                    (op) =>
                      op.transitionId &&
                      op.transitionId === currentPublication.action?.generation?.transitionId
                  )?.id
                }
                label="Proposal"
              />
            ) : null}
          </div>
        ) : null}
        {!proposalOwner && !(currentActivity && assistantPublishing) && proposalCard?.content}
        {chat.isLoading && !chat.isStreaming ? <PendingAssistantMessage /> : null}
        {!chat.isStreaming && citations.length > 0 && latestAssistantId ? (
          <CitationList citations={citations} />
        ) : null}
      </ConversationContent>
      <ConversationScrollButton aria-label="Scroll to latest message" />
    </Conversation>
  );
}

function QuestionOptions({
  question,
  chat,
}: {
  question: WorkspaceClarification;
  chat: WorkspaceComposeChatState;
}) {
  const [draft, setDraft] = useState<{ original: string; value: string }>();
  const choices = [
    ...new Set([...question.options, ...(question.deferLabel ? [question.deferLabel] : [])]),
  ];
  const active = draft?.value === chat.input ? draft : undefined;
  const focus = (button: HTMLButtonElement) =>
    button
      .closest('main')
      ?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Workspace instruction"]')
      ?.focus();
  return (
    <fieldset className={styles.question}>
      <legend className="sr-only">{question.question}</legend>
      {choices.map((choice) => (
        <button
          type="button"
          key={choice}
          onClick={(event) => {
            const original = active?.original ?? chat.input;
            const value = original ? original + '\n' + choice : choice;
            setDraft({ original, value });
            chat.setInput(value);
            focus(event.currentTarget);
          }}
        >
          {choice}
        </button>
      ))}
      {active ? (
        <button
          type="button"
          onClick={() => {
            chat.setInput(active.original);
            setDraft(undefined);
          }}
        >
          Cancel answer
        </button>
      ) : (
        <button type="button" onClick={(event) => focus(event.currentTarget)}>
          Write an answer
        </button>
      )}
    </fieldset>
  );
}

function MessageImage({ image }: { image: ChatMessageImage }) {
  const src = useMaterialImageSrc(image);
  if (!src) return <span aria-hidden="true" className={styles.messageImage} />;
  return (
    <Image
      alt="Attached image"
      className={styles.messageImage}
      height={120}
      src={src}
      unoptimized
      width={120}
    />
  );
}

function ComposeChatMessage({
  onOpen,
  turn,
  receipt,
  message,
  isStreaming,
  copied,
  onCopy,
  children,
  variant,
}: {
  onOpen?: OpenChatTarget;
  turn?: ReplyTarget;
  message: WorkspaceComposeChatState['messages'][number];
  isStreaming: boolean;
  copied: boolean;
  onCopy: () => void;
  children?: ReactNode;
  receipt?: ReactNode;
  variant: 'default' | 'discussion';
}) {
  const isUser = message.role === 'user';
  const images =
    isUser && (message.images?.length || message.files?.length) ? (
      <div className={styles.messageImages}>
        {message.images?.map((image) => (
          <MessageImage image={image} key={image.id} />
        ))}
        {message.files?.map((file) => (
          <span className={styles.messageFile} key={file.id} title={file.name}>
            <FileText aria-hidden="true" />
            <span>{file.name}</span>
          </span>
        ))}
      </div>
    ) : null;

  if (variant === 'discussion') {
    return (
      <div
        className={styles.discussionMessage}
        data-author={isUser ? 'user' : 'assistant'}
        data-chat-message={message.id}
      >
        <span className="sr-only">{isUser ? 'You' : 'Assistant'}</span>
        {children}
        {images}
        {isUser || message.content.trim() ? (
          <div
            className={styles.discussionBubble}
            onClickCapture={(event) => {
              if (isUser || !onOpen || !(event.target instanceof Element)) return;
              const link = event.target.closest<HTMLButtonElement>(
                'button[data-workspace-reference]'
              );
              if (!link) return;
              const target = chatReference(link.dataset.workspaceReference ?? '', turn);
              if (!target) return;
              event.preventDefault();
              event.stopPropagation();
              onOpen(target, link);
            }}
          >
            {isUser ? (
              <p>{message.content}</p>
            ) : (
              <MessageResponse
                references={Boolean(onOpen)}
                animated={false}
                className={styles.discussionText}
                isAnimating={isStreaming}
                mode={isStreaming ? 'streaming' : 'static'}
                parseIncompleteMarkdown={isStreaming}
                skipHtml
              >
                {message.content}
              </MessageResponse>
            )}
          </div>
        ) : null}
        {receipt}
        {!isUser ? (
          <div className={styles.discussionActions}>
            {isStreaming ? (
              <span>
                <Loader2 aria-hidden="true" className="size-3 animate-spin" />
                Working…
              </span>
            ) : (
              <button
                aria-label={copied ? 'Message copied' : 'Copy message'}
                onClick={onCopy}
                title={copied ? 'Copied' : 'Copy'}
                type="button"
              >
                {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              </button>
            )}
          </div>
        ) : null}
      </div>
    );
  }

  if (isUser) {
    return (
      <div className={styles.message}>
        <span className={styles.avatar}>Y</span>
        <div className={styles.messageBody}>
          <div className={styles.messageHeader}>
            <strong>You</strong>
          </div>
          {images}
          <p className={styles.userText}>{message.content}</p>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.message}>
      <Image
        alt=""
        aria-hidden="true"
        className={styles.assistantAvatar}
        height={38}
        src="/favicon.svg"
        width={38}
      />
      <div className={styles.messageBody}>
        <div className={styles.messageHeader}>
          <strong>T3X Assistant</strong>
          <span>{isStreaming ? 'Working…' : ''}</span>
        </div>
        <div className={styles.assistantContent}>
          {children}
          {message.content.trim() ? (
            <MessageResponse
              animated={isStreaming ? STREAM_ANIMATION : false}
              caret={isStreaming ? 'block' : undefined}
              isAnimating={isStreaming}
              mode={isStreaming ? 'streaming' : 'static'}
              parseIncompleteMarkdown={isStreaming}
              skipHtml
            >
              {message.content}
            </MessageResponse>
          ) : null}
          {!isStreaming ? (
            <MessageActions className={styles.actions}>
              <MessageAction
                aria-label={copied ? 'Message copied' : 'Copy message'}
                label={copied ? 'Copied' : 'Copy'}
                onClick={onCopy}
                tooltip={copied ? 'Copied' : 'Copy response'}
                variant="ghost"
              >
                {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
              </MessageAction>
            </MessageActions>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function PendingAssistantMessage() {
  return (
    <div className={styles.pending}>
      <Image
        alt=""
        aria-hidden="true"
        className={styles.assistantAvatar}
        height={38}
        src="/favicon.svg"
        width={38}
      />
      <output className={styles.pendingText}>
        <Loader2 className="size-3.5 animate-spin text-[var(--accent-commit)]" />
        Working…
      </output>
    </div>
  );
}

function CurrentStreamMeta({
  isThinking,
  thinkingContent,
  searchQuery,
  citations,
}: {
  isThinking?: boolean;
  thinkingContent?: string;
  searchQuery?: string | null;
  citations?: WorkspaceComposeCitation[];
}) {
  if (!isThinking && !thinkingContent && !searchQuery && (!citations || citations.length === 0)) {
    return null;
  }

  return (
    <div className="mb-3 grid max-w-[560px] gap-2 text-[13px] text-[var(--text-secondary)]">
      {searchQuery ? (
        <div className="inline-flex w-fit items-center gap-2 rounded-full border border-[var(--stroke-divider)] bg-[var(--surface-card)] px-3 py-1.5">
          <Search className="size-3.5 text-[var(--accent-commit)]" />
          <span className="min-w-0 truncate">Searching {searchQuery}</span>
        </div>
      ) : null}
      {isThinking || thinkingContent ? (
        <details className="group rounded-[var(--radius-workbench-group)] border border-[var(--stroke-divider)] bg-[var(--surface-card)] px-3 py-2">
          <summary className="cursor-pointer list-none font-medium text-[var(--text-secondary)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-commit)]/30">
            Thinking
          </summary>
          {thinkingContent ? (
            <p className="mt-1 whitespace-pre-wrap text-[12px] leading-5 text-[var(--text-tertiary)]">
              {thinkingContent}
            </p>
          ) : (
            <p className="mt-1 text-[12px] leading-5 text-[var(--text-tertiary)]">
              Thinking through your request…
            </p>
          )}
        </details>
      ) : null}
      {citations && citations.length > 0 ? <CitationList citations={citations} compact /> : null}
    </div>
  );
}

function CitationList({
  citations,
  compact = false,
}: {
  citations: WorkspaceComposeCitation[];
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex max-w-[720px] flex-wrap gap-2 text-[12px] leading-5 text-[var(--text-secondary)]',
        compact ? 'mt-1' : '-mt-5 ml-0'
      )}
    >
      {citations.slice(0, 4).map((citation, index) => (
        <a
          className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-full border border-[var(--stroke-divider)] bg-[var(--surface-card)] px-2.5 py-1 text-[var(--text-secondary)] hover:border-[var(--stroke-strong)] hover:text-[var(--accent-commit)]"
          href={citation.url}
          key={`${citation.url}-${index}`}
          rel="noreferrer"
          target="_blank"
        >
          <span className="font-medium">Source {index + 1}</span>
          <span className="truncate">{citation.title || citation.url}</span>
        </a>
      ))}
    </div>
  );
}
