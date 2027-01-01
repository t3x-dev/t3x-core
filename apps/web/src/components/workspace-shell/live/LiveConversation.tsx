import { useContext, useRef } from 'react';
import { savedAction } from '@/domain/workspaces/richMessages';
import {
  useSourceThreadSessionRef,
  useSourceThreadSessionState,
} from '@/hooks/sourceThreads/sourceThreadSession';
import type { LiveContext, LiveSession } from '@/hooks/workspaces/useLiveWorkspaceChat';
import { ChatHistory } from '../ChatHistory';
import shell from '../Shell.module.css';
import type { ConversationSurface } from '../WorkspaceShell';
import { SentAttachments, type Uploads } from './ChatAttachments';
import { ChatComposer, ChatWelcome } from './ChatComposer';
import { syncTool } from './Continuation';
import { draftId } from './DraftCard';
import { LiveEditing } from './FieldEditor';
import { LiveDraft } from './LiveDraft';
import type { LiveTools } from './liveTools';
import { manageTool } from './ManageChanges';
import { MessageActions } from './MessageActions';
import { proposalWrite } from './ProposalControls';
import { ReplyProgress } from './ReplyProgress';
import { RichMessage } from './RichMessage';
import styles from './RichMessage.module.css';

export function LiveConversation({
  session,
  uploads,
  notice,
  context,
  name,
  catalog,
  inputRef,
  visibleTool,
  showing,
  open,
}: ConversationSurface & {
  session: LiveSession;
  uploads: Uploads;
  notice?: string;
  context: LiveContext;
  name: string;
  catalog: LiveTools;
}) {
  const { chat, proposal, replies, setInput, active } = session;
  const { activity, view } = context;
  const { reconciliation, follow } = useContext(LiveDraft)!;
  const pendingReset = reconciliation.pending?.action === 'reset_content';
  const { saving, dirty } = useContext(LiveEditing)!;
  // A failed refresh belongs to the visible action. Keep a way back from chat
  // when that card is hidden, or when its footer is resolving another choice.
  const cardHasRefresh =
    (showing === draftId && saving.refreshPending) ||
    ((showing === 'sync' || showing === 'manage') &&
      !!activity.error &&
      !dirty &&
      !saving.frozen &&
      !reconciliation.blocked &&
      !(showing === 'manage' && (activity.newActivity ?? view).synchronization?.required));
  const blank =
    context.canEdit &&
    !chat.messages.length &&
    !chat.isStreaming &&
    !chat.pendingMessage &&
    !session.history.restoring &&
    !chat.isLoading &&
    !chat.error;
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
  const step = replies.get(turn)?.block?.kind;
  // The one card that waits for a press: an open proposal, or a commit or pull request to confirm.
  const asking =
    session.openId ??
    (active && context.canEdit && (step === 'draft_commit' || step === 'pull_request')
      ? turn
      : undefined);
  const pending = answer?.turn === turn ? answer : undefined;
  const value = pending?.value ?? '';
  const original = pending?.undo?.after === chat.input ? pending.undo.before : undefined;
  const bookmark = useSourceThreadSessionRef<number | undefined>(
    session.thread,
    'shell.scroll',
    undefined
  );
  const jumpToLatest = useRef<(() => void) | null>(null);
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
    jumpToLatest.current?.();
  }
  return (
    <div className={shell.conversation} data-blank={blank || undefined}>
      <ChatHistory name={name} bookmark={bookmark} jumpToLatest={jumpToLatest}>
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
        {blank ? (
          <ChatWelcome branch={view.basis.refName} />
        ) : (
          !chat.messages.length && (
            <p className={shell.welcome}>
              {session.history.restoring || chat.isLoading ? 'Loading chat…' : 'No messages yet'}
            </p>
          )
        )}
        {chat.messages.map((message) => {
          if (message.role === 'user')
            return (
              <div key={message.id} className={shell.asked}>
                <div className={shell.question}>
                  <SentAttachments message={message} />
                  {message.content}
                </div>
                {message.content && <MessageActions own text={message.content} />}
              </div>
            );
          const reply = replies.get(message.id) ?? {};
          const block = reply.block;
          const recorded =
            block?.kind === 'proposal'
              ? (savedAction(block, activity.actions) ?? proposalWrite(proposal, block)?.action)
              : undefined;
          return (
            <RichMessage
              key={message.id}
              messageId={message.id}
              visibleTool={visibleTool}
              showing={showing}
              text={message.content}
              progress={!reply.unavailable && <ReplyProgress rings={message.rings} />}
              reply={reply}
              last={last === message}
              tools={catalog}
              answered={!!asking && asking !== message.id}
              active={
                message.id === session.openId ||
                (active &&
                  last === message &&
                  block?.kind !== 'proposal' &&
                  ((block?.kind !== 'input' &&
                    block?.kind !== 'pull_request' &&
                    block?.kind !== 'draft_commit') ||
                    context.canEdit))
              }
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
      </ChatHistory>
      {notice && <output className={styles.feedback}>{notice}</output>}
      {follow.followed ? (
        <output className={styles.feedback}>
          Your draft now has the newest commits on {view.basis.refName}. Your edits stayed.
        </output>
      ) : (
        (activity.newActivity ?? view).synchronization?.required && (
          <output className={styles.feedback}>
            {follow.asks
              ? `${view.basis.refName} and your draft changed the same value.`
              : `${view.basis.refName} has newer commits.${follow.following && context.canEdit ? ' Your draft will be updated.' : ''}`}
            <button type="button" onClick={(event) => open(syncTool(), event.currentTarget)}>
              {follow.asks ? 'Choose which one to keep' : 'View branch changes'}
            </button>
          </output>
        )
      )}
      {context.unavailable && (
        <div className={styles.feedback} role="alert">
          {context.unavailable.message}{' '}
          <button type="button" onClick={context.unavailable.retry}>
            Retry
          </button>
        </div>
      )}
      {reconciliation.restoreError ? (
        <div className={styles.feedback} role="alert">
          {reconciliation.error}
          <button
            type="button"
            disabled={reconciliation.busy}
            onClick={reconciliation.retryRestore}
          >
            Retry session check
          </button>
        </div>
      ) : (
        reconciliation.pending && (
          <output className={styles.feedback}>
            {pendingReset
              ? 'The previous draft reset is unconfirmed.'
              : 'The previous branch sync is unconfirmed.'}
            <button
              type="button"
              onClick={(event) =>
                open(pendingReset ? manageTool() : syncTool(), event.currentTarget)
              }
            >
              {pendingReset ? 'Review reset' : 'Review sync'}
            </button>
          </output>
        )
      )}
      {!cardHasRefresh && (session.newer || activity.awaitingPublishRefresh || activity.error) && (
        <output className={styles.feedback}>
          {activity.awaitingPublishRefresh
            ? activity.loading
              ? 'Refreshing the draft…'
              : !activity.error && activity.newActivity
                ? 'A newer draft is available. Your receipt still shows the original save.'
                : activity.savedOutcome === 'no_change'
                  ? 'No change needed. The draft couldn’t refresh.'
                  : 'Saved to draft. The draft couldn’t refresh.'
            : session.newer
              ? 'A newer draft is available.'
              : activity.error}
          <button
            type="button"
            disabled={activity.loading || proposal.busy}
            onClick={() => activity.refresh()}
          >
            Refresh draft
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
      <ChatComposer
        session={session}
        uploads={uploads}
        inputRef={inputRef}
        canEdit={context.canEdit}
        blank={blank}
        syncRequired={view.synchronization?.required}
        send={send}
        sendable={sendable}
        onType={() => {
          if (pending?.undo) setAnswer({ turn, value });
        }}
      />
    </div>
  );
}
