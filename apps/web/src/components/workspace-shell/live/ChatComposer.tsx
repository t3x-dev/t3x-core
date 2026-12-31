import { ArrowUp, GitBranch, ListChecks, NotebookPen, Square } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { GenerationModelSelector } from '@/components/generation/GenerationModelSelector';
import { T3XMark } from '@/components/layout/T3XMark';
import { providerSupports } from '@/domain/providerCapabilities';
import type { ChatSession, LiveContext } from '@/hooks/workspaces/useLiveWorkspaceChat';
import type { useWorkspaceAuthoringBootstrap } from '@/hooks/workspaces/useWorkspaceAuthoringBootstrap';
import shell from '../Shell.module.css';
import type { ConversationSurface } from '../WorkspaceShell';
import { AttachmentTray, type Uploads } from './ChatAttachments';
import composer from './ChatComposer.module.css';
import { draftId } from './DraftCard';
import { ProposalMode } from './ProposalMode';
import styles from './RichMessage.module.css';
import { ComposerFiles, IncludedSources } from './SourcePicker';
import { useComposerLayout } from './useComposerLayout';
import type { useFirstMessage } from './useFirstMessage';

const taskListExample =
  'Turn this sample plan into a task table here in chat.\n' +
  'Mia sends invites by May 8, Leo books the hall by May 2, and Jo designs the invite by May 5.\n' +
  'Include owners and sort by due date.';
const meetingNotesExample =
  'Summarize these sample meeting notes here in chat.\n' +
  'We moved the demo from May 10 to May 17. Sam will email guests by May 8. The venue is still undecided.\n' +
  'List decisions, next steps and open questions.';

export function ChatWelcome({ branch, children }: { branch: string; children?: ReactNode }) {
  return (
    <div className={styles.greeting}>
      <T3XMark size={30} />
      <h2>What would you like to change?</h2>
      <div>
        <GitBranch size={14} aria-hidden="true" />
        <span title={branch}>{branch}</span> · {children ?? 'Private draft'}
      </div>
    </div>
  );
}

type ComposerProps = Pick<ConversationSurface, 'inputRef'> & {
  session: ChatSession;
  uploads: Uploads;
  canEdit: boolean;
  blank: boolean;
  send: () => void;
  sendable: boolean;
  busy?: boolean;
  syncRequired?: boolean;
  onType?: () => void;
};

export function ChatComposer({
  session,
  uploads,
  inputRef,
  canEdit,
  blank,
  send,
  sendable,
  syncRequired,
  onType,
  busy = false,
}: ComposerProps) {
  const { chat, model, setInput } = session;
  const [composing, setComposing] = useState(false);
  const layout = useComposerLayout(inputRef, session.thread, chat.input, composing);
  const focused = useRef(false);
  useEffect(() => {
    if (!blank || focused.current || busy) return;
    focused.current = true;
    const active = document.activeElement;
    if (active === document.body || active?.matches('nav a[aria-current="page"]'))
      inputRef.current?.focus({ preventScroll: true });
  }, [blank, busy, inputRef]);
  function suggest(value: string) {
    if (chat.input || busy) return;
    setInput(value);
    inputRef.current?.focus();
  }
  return (
    <>
      {session.sources.error && (
        <div className={styles.feedback} role="alert">
          {session.sources.error}
          <button type="button" onClick={() => session.sources.report('')}>
            Dismiss
          </button>
        </div>
      )}
      {canEdit && (session.sources.loadError || session.sources.inventoryError) && (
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
      {canEdit && !model.loading && !model.isSelectionReady && (
        <output className={styles.feedback}>
          {model.availabilityError || 'No chat model available.'}{' '}
          {!model.availabilityError && <Link href="/settings/providers">Set up a model</Link>}{' '}
          <button type="button" onClick={model.refresh}>
            Retry models
          </button>
        </output>
      )}
      <form
        aria-busy={busy}
        className={composer.form}
        {...uploads.dropZone}
        data-drag={uploads.drag || undefined}
        onSubmit={(event) => {
          event.preventDefault();
          if (sendable && !composing) send();
        }}
      >
        <div className={composer.extras} ref={layout.extras}>
          {canEdit && <IncludedSources sources={session.sources} />}
          <AttachmentTray uploads={uploads} />
          {(!canEdit || syncRequired) && (
            <div className={composer.status}>
              {canEdit ? 'The draft needs the newest commits first' : 'Read only'}
            </div>
          )}
        </div>
        <div className={composer.dock} ref={layout.dock}>
          <div className={composer.port}>
            <textarea
              ref={inputRef}
              className={composer.input}
              rows={1}
              aria-label="Message"
              value={chat.input}
              readOnly={!canEdit || busy}
              placeholder={canEdit ? 'Message T3X…' : 'Edit access is required to send messages.'}
              onCompositionStart={() => setComposing(true)}
              onCompositionEnd={() => setComposing(false)}
              onChange={(event) => {
                onType?.();
                setInput(event.currentTarget.value);
              }}
              onKeyDown={(event) => {
                if (
                  event.key !== 'Enter' ||
                  event.shiftKey ||
                  composing ||
                  event.nativeEvent.isComposing ||
                  event.nativeEvent.keyCode === 229
                )
                  return;
                event.preventDefault();
                if (!event.repeat && sendable) send();
              }}
            />
          </div>
          <textarea
            ref={layout.probe}
            className={composer.probe}
            rows={1}
            inert
            readOnly
            aria-hidden="true"
            tabIndex={-1}
          />
          <div className={composer.files}>
            {canEdit && (
              <ComposerFiles
                uploads={uploads}
                sources={session.sources}
                sourcesDisabled={
                  chat.isLoading ||
                  chat.isStreaming ||
                  !!chat.pendingMessage ||
                  session.blocked ||
                  session.history.busy ||
                  session.proposal.busy ||
                  busy
                }
              />
            )}
          </div>
          <div className={composer.slot} ref={layout.slot} aria-hidden="true" />
          <div className={composer.tools}>
            {canEdit && (
              <ProposalMode
                value={session.posture}
                change={session.setPosture}
                disabled={busy || chat.isLoading || chat.isStreaming || !!chat.pendingMessage}
              />
            )}
            <GenerationModelSelector
              compact
              availability={model}
              selectedProvider={model.selectedProvider ?? ''}
              selectedModel={model.selectedModel ?? ''}
              onModelChange={model.handleModelChange}
              onModelReset={model.handleModelReset}
              supportsThinking={providerSupports(model.selectedProvider ?? '', 'thinking')}
            />
            {chat.isStreaming ? (
              <button
                type="button"
                className={composer.send}
                aria-label="Stop reply"
                onClick={chat.stopGenerating}
              >
                <Square size={14} />
              </button>
            ) : (
              <button
                type="submit"
                className={composer.send}
                disabled={!sendable || composing}
                aria-label="Send message"
              >
                <ArrowUp size={18} />
              </button>
            )}
          </div>
        </div>
      </form>
      {blank && (
        <div
          className={styles.examples}
          data-hidden={!!chat.input || uploads.hasFiles || busy || undefined}
        >
          <button type="button" onClick={() => suggest(taskListExample)}>
            <ListChecks size={16} aria-hidden="true" /> Task list
          </button>
          <button type="button" onClick={() => suggest(meetingNotesExample)}>
            <NotebookPen size={16} aria-hidden="true" /> Meeting notes
          </button>
        </div>
      )}
    </>
  );
}

export function OpeningConversation({
  session,
  uploads,
  inputRef,
  draft,
  activity,
  branch,
  first,
  showing,
}: Pick<ComposerProps, 'session' | 'uploads' | 'inputRef'> &
  Pick<ConversationSurface, 'showing'> & {
    draft: ReturnType<typeof useWorkspaceAuthoringBootstrap>;
    activity: LiveContext['activity'];
    first: ReturnType<typeof useFirstMessage>;
    branch: string;
  }) {
  const { chat, history } = session;
  const importing = draft.importSnapshot !== undefined;
  const feedbackInTool =
    showing === 'edit' ||
    (activity.error && (showing?.startsWith('opening:') || showing === draftId));
  return (
    <div className={shell.conversation} data-blank>
      {chat.messages.length > 0 ? (
        <div role="log" className={shell.history} aria-label="Workspace chat">
          <div className={shell.messages}>
            {chat.messages.map((message) => (
              <div
                key={message.id}
                className={message.role === 'user' ? shell.question : undefined}
              >
                {message.content}
              </div>
            ))}
          </div>
        </div>
      ) : activity.error ? null : history.restoring || chat.isLoading ? (
        <output className={styles.feedback}>Loading chat…</output>
      ) : (
        <ChatWelcome branch={branch}>
          {first.preparing ? (
            <output>Preparing private draft…</output>
          ) : (
            'Send prepares a private draft'
          )}
        </ChatWelcome>
      )}
      {!feedbackInTool && <DraftFeedback draft={draft} activity={activity} />}
      {chat.error && (
        <p role="alert" className={styles.feedback}>
          {chat.error}
        </p>
      )}
      <ChatComposer
        session={session}
        uploads={uploads}
        inputRef={inputRef}
        canEdit
        blank={
          !activity.error &&
          !chat.messages.length &&
          !importing &&
          !history.restoring &&
          !chat.isLoading
        }
        busy={first.preparing}
        sendable={first.sendable}
        send={first.send}
      />
    </div>
  );
}

export function DraftFeedback({
  draft,
  activity,
}: {
  draft: ReturnType<typeof useWorkspaceAuthoringBootstrap>;
  activity: LiveContext['activity'];
}) {
  if (activity.error)
    return (
      <div role="alert" className={styles.feedback}>
        {activity.error}
        <button type="button" onClick={() => activity.refresh()}>
          Retry
        </button>
      </div>
    );
  return (
    <>
      {draft.importSnapshot !== undefined && (
        <div className={styles.feedback}>
          Import this branch’s existing edits into the draft?
          <button type="button" disabled={draft.busy} onClick={() => void draft.start()}>
            Confirm import
          </button>
          <button type="button" disabled={draft.busy} onClick={draft.cancel}>
            Cancel
          </button>
        </div>
      )}
      {draft.error && (
        <p role="alert" className={styles.feedback}>
          {draft.error}
        </p>
      )}
    </>
  );
}
