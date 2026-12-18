import { ArrowUp, Square } from 'lucide-react';
import { GenerationModelSelector } from '@/components/generation/GenerationModelSelector';
import { providerSupports } from '@/domain/providerCapabilities';
import { savedAction } from '@/domain/workspaces/richMessages';
import {
  useSourceThreadSessionRef,
  useSourceThreadSessionState,
} from '@/hooks/sourceThreads/sourceThreadSession';
import type { LiveContext, LiveSession } from '@/hooks/workspaces/useLiveWorkspaceChat';
import shell from '../Shell.module.css';
import { useReadingPosition } from '../useReadingPosition';
import type { ConversationSurface } from '../WorkspaceShell';
import {
  AttachFiles,
  AttachmentTray,
  SentAttachments,
  useChatAttachments,
} from './ChatAttachments';
import type { LiveTools } from './liveTools';
import { ProposalMode } from './ProposalMode';
import { ReplyProgress } from './ReplyProgress';
import { RichMessage } from './RichMessage';
import styles from './RichMessage.module.css';
import { SourcePicker } from './SourcePicker';

export function LiveConversation({
  session,
  context,
  name,
  catalog,
  inputRef,
  open,
}: ConversationSurface & {
  session: LiveSession;
  context: LiveContext;
  name: string;
  catalog: LiveTools;
}) {
  const { chat, proposal, replies, model, setInput, active } = session;
  const { activity, view } = context;
  const uploads = useChatAttachments(session, context.canEdit);
  const sendable = session.ready && !uploads.reading && (!!chat.input.trim() || uploads.hasFiles);
  const last = chat.messages.at(-1);
  const [answer, setAnswer] = useSourceThreadSessionState<
    | {
        turn: string;
        value: string;
        undo?: { before: string; after: string };
      }
    | undefined
  >(session.thread, 'shell.answer', undefined);
  const turn = last?.id ?? '';
  const pending = answer?.turn === turn ? answer : undefined;
  const value = pending?.value ?? '';
  const original = pending?.undo?.after === chat.input ? pending.undo.before : undefined;
  const bookmark = useSourceThreadSessionRef<number | undefined>(
    session.thread,
    'shell.scroll',
    undefined
  );
  const history = useReadingPosition(true, bookmark);
  function choose(option: string) {
    const before = original ?? chat.input;
    const after = before ? before + '\n' + option : option;
    setAnswer({ turn, value, undo: { before, after } });
    setInput(after);
    inputRef.current?.focus();
  }
  function send() {
    if (!sendable) return;
    setAnswer(undefined);
    chat.sendMessage(undefined, uploads.hasFiles ? uploads.options : undefined);
    uploads.clear();
    if (history.current) history.current.scrollTop = history.current.scrollHeight;
  }
  return (
    <div className={shell.conversation}>
      <div ref={history} className={shell.history} role="log" aria-label={name}>
        <div className={shell.messages}>
          {chat.hasMore && (
            <button
              type="button"
              className={styles.link}
              disabled={chat.isLoadingMore}
              onClick={chat.loadMore}
            >
              Earlier messages
            </button>
          )}
          {!chat.messages.length && (
            <p className={shell.welcome}>
              {chat.isLoading ? 'Loading chat…' : 'What would you like to change?'}
            </p>
          )}
          {chat.messages.map((message) => {
            if (message.role === 'user')
              return (
                <div key={message.id} className={shell.question}>
                  <SentAttachments message={message} />
                  {message.content}
                </div>
              );
            const reply = replies.get(message.id) ?? {};
            const block = reply.block;
            const recorded =
              block?.kind === 'proposal'
                ? (savedAction(block, activity.actions) ??
                  (proposal.write?.id === block.transitionId ? proposal.write.action : undefined))
                : undefined;
            return (
              <RichMessage
                key={message.id}
                text={message.content}
                progress={!reply.unavailable && <ReplyProgress rings={message.rings} />}
                reply={reply}
                tools={catalog}
                active={active && last === message && (block?.kind !== 'input' || context.canEdit)}
                proposal={proposal}
                saved={recorded}
                open={open}
                answer={{
                  value,
                  setValue: (text) => setAnswer({ ...pending, turn, value: text }),
                  choose,
                }}
              />
            );
          })}
          {(chat.isStreaming ||
            (last?.role === 'user' &&
              !chat.pendingMessage &&
              chat.workspaceActivity?.turnId === last.id &&
              chat.workspaceActivity.phase === 'error')) && (
            <RichMessage
              text={chat.streamingContent}
              progress={
                <ReplyProgress
                  activity={chat.workspaceActivity}
                  uploading={
                    chat.workspaceActivity?.phase === 'saving' &&
                    !!chat.pendingMessage?.attachments.length
                  }
                />
              }
              reply={{}}
              tools={catalog}
              active={false}
              proposal={proposal}
              open={open}
              streaming
            />
          )}
        </div>
      </div>
      {session.sources.error && (
        <div className={styles.feedback} role="alert">
          {session.sources.error}
          <button type="button" onClick={() => session.sources.report('')}>
            Dismiss
          </button>
        </div>
      )}
      {context.canEdit && (session.sources.loadError || session.sources.inventoryError) && (
        <div className={styles.feedback} role="alert">
          Some sources are unavailable.
          <button type="button" onClick={session.sources.retry}>
            Retry sources
          </button>
        </div>
      )}
      {session.historyError && (
        <div className={styles.feedback} role="alert">
          Chat list unavailable.{' '}
          <button type="button" onClick={session.refreshHistory}>
            Retry
          </button>
        </div>
      )}
      {session.blocked && (
        <output className={styles.feedback}>
          {activity.awaitingPublishRefresh
            ? 'Draft saved. Refresh to see the result.'
            : session.newer
              ? 'A newer draft is available.'
              : activity.error}
          <button
            type="button"
            disabled={activity.loading || proposal.busy}
            onClick={() => activity.refresh()}
          >
            Load latest
          </button>
        </output>
      )}
      {chat.error && (
        <div className={styles.feedback} role="alert">
          {chat.error}
        </div>
      )}
      {chat.warning && <output className={styles.feedback}>{chat.warning}</output>}
      {chat.pendingMessage && !chat.isStreaming && (
        <div className={styles.feedback}>
          <span>
            Message pending
            {chat.pendingMessage.attachments.length
              ? ' · ' + chat.pendingMessage.attachments.join(', ')
              : ''}
          </span>
          <button type="button" onClick={chat.retryPendingMessage} disabled={!context.canEdit}>
            Retry message
          </button>
          {chat.pendingMessage.canWithdraw && (
            <button
              type="button"
              onClick={() => {
                const pending = chat.withdrawPendingMessage();
                if (pending) {
                  uploads.restore(pending.options);
                  setInput([pending.text, chat.input].filter(Boolean).join('\n'));
                  inputRef.current?.focus();
                }
              }}
            >
              Return to input
            </button>
          )}
        </div>
      )}
      {original !== undefined && (
        <div className={styles.feedback}>
          <span>Answer added. Edit before sending.</span>
          <button
            type="button"
            onClick={() => {
              setInput(original);
              setAnswer({ turn, value });
              inputRef.current?.focus();
            }}
          >
            Undo answer
          </button>
        </div>
      )}
      {context.canEdit && !model.loading && !model.isSelectionReady && (
        <output className={styles.feedback}>
          {model.availabilityError || 'No chat model available.'}{' '}
          <button type="button" onClick={model.refresh}>
            Retry models
          </button>
        </output>
      )}
      <form
        className={shell.composer + ' ' + styles.liveComposer}
        {...uploads.dropZone}
        data-drag={uploads.drag || undefined}
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <AttachmentTray uploads={uploads} />
        <textarea
          ref={inputRef}
          rows={2}
          aria-label="Message"
          value={chat.input}
          readOnly={!context.canEdit}
          placeholder={
            context.canEdit ? 'Message T3X…' : 'Edit access is required to send messages.'
          }
          onChange={(event) => {
            if (pending?.undo) setAnswer({ turn, value });
            setInput(event.currentTarget.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              if (!event.repeat) send();
            }
          }}
        />
        <div>
          {context.canEdit && (
            <>
              <AttachFiles uploads={uploads} />
              <SourcePicker
                sources={session.sources}
                disabled={
                  chat.isLoading ||
                  chat.isStreaming ||
                  !!chat.pendingMessage ||
                  session.blocked ||
                  proposal.busy
                }
              />
            </>
          )}
          <span>
            {!context.canEdit
              ? 'Read only'
              : view.synchronization?.required
                ? 'Sync required'
                : null}
          </span>
          {context.canEdit && (
            <ProposalMode
              value={session.posture}
              change={session.setPosture}
              disabled={chat.isLoading || chat.isStreaming || !!chat.pendingMessage}
            />
          )}
          <GenerationModelSelector
            compact
            availability={model}
            selectedProvider={model.selectedProvider ?? ''}
            selectedModel={model.selectedModel ?? ''}
            onModelChange={model.handleModelChange}
            supportsThinking={providerSupports(model.selectedProvider ?? '', 'thinking')}
          />
          {chat.isStreaming ? (
            <button type="button" aria-label="Stop reply" onClick={chat.stopGenerating}>
              <Square size={14} />
            </button>
          ) : (
            <button type="submit" disabled={!sendable} aria-label="Send message">
              <ArrowUp size={18} />
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
