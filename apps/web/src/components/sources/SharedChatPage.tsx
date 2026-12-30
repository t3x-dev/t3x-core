'use client';

import { useCallback, useEffect, useState } from 'react';
import { LoadingSpinner } from '@/components/layout/ApiStatus';
import { T3XMark } from '@/components/layout/T3XMark';
import { SentAttachments } from '@/components/workspace-shell/live/ChatAttachments';
import { MessageActions } from '@/components/workspace-shell/live/MessageActions';
import palette from '@/components/workspace-shell/palette.module.css';
import shell from '@/components/workspace-shell/Shell.module.css';
import { WorkspaceMessageResponse } from '@/components/workspaces/WorkspaceMessageResponse';
import { copyableReply } from '@/domain/workspaces/chatCopy';
import { attachmentMessageParts } from '@/hooks/conversations/useChatHistory';
import { useSourceEvidenceReader } from '@/hooks/sources/useSourceEvidenceReader';
import type { ConversationSourceEvidence } from '@/types/sourceEvidence';
import styles from './SharedChatPage.module.css';

const PAGE_SIZE = 100;
type Turn = ConversationSourceEvidence['turns']['items'][number];

/** What a chat looks like to somebody its owner gave the link: the same messages, to read only. */
export function SharedChatPage({
  projectId,
  conversationId,
}: {
  projectId: string;
  conversationId: string;
}) {
  const read = useSourceEvidenceReader();
  const [chat, setChat] = useState<{ name: string; turns: Turn[]; total: number }>();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<'hidden' | 'error'>();
  const load = useCallback(
    async (offset: number, signal?: AbortSignal) => {
      setLoading(true);
      setFailed(undefined);
      try {
        const page = await read(projectId, conversationId, { limit: PAGE_SIZE, offset, signal });
        setChat((shown) => ({
          name: page.source?.title || 'Chat',
          turns: [...(offset ? (shown?.turns ?? []) : []), ...page.turns.items],
          total: page.turns.total,
        }));
      } catch (error) {
        if (signal?.aborted) return;
        setFailed((error as { code?: string }).code === 'NOT_FOUND' ? 'hidden' : 'error');
      }
      if (!signal?.aborted) setLoading(false);
    },
    [read, projectId, conversationId]
  );
  useEffect(() => {
    const controller = new AbortController();
    void load(0, controller.signal);
    return () => controller.abort();
  }, [load]);

  if (!chat && loading)
    return <LoadingSpinner className="min-h-[60vh]" message="Loading chat..." />;
  return (
    <div className={`${palette.scope} ${styles.page}`} data-page-scroll>
      {chat && (
        <section className={styles.chat} aria-label={chat.name}>
          <header>
            <h1>{chat.name}</h1>
            <p>Only the person who started this chat can write in it.</p>
          </header>
          <div className={shell.messages}>
            {chat.turns.map((turn) =>
              turn.role === 'user' ? (
                <div key={turn.turn_hash} className={shell.asked}>
                  <div className={shell.question}>
                    <SentAttachments
                      message={{
                        id: turn.turn_hash,
                        role: 'user',
                        content: turn.content,
                        ...attachmentMessageParts(projectId, turn.content_blocks),
                      }}
                    />
                    {turn.content}
                  </div>
                  {turn.content && <MessageActions own text={turn.content} />}
                </div>
              ) : turn.role === 'assistant' ? (
                <div key={turn.turn_hash} className={shell.answer}>
                  <strong>
                    <T3XMark size={16} />
                    <span className="sr-only">T3X</span>
                  </strong>
                  <div className={styles.reply}>
                    {/* References open tools of the owner's own draft, so here they are plain words. */}
                    <WorkspaceMessageResponse references live skipHtml>
                      {turn.content}
                    </WorkspaceMessageResponse>
                  </div>
                  <MessageActions text={copyableReply(turn.content)} />
                </div>
              ) : null
            )}
            {chat.turns.length < chat.total && !failed && (
              <button
                type="button"
                className={shell.open}
                disabled={loading}
                onClick={() => void load(chat.turns.length)}
              >
                Show later messages
              </button>
            )}
          </div>
        </section>
      )}
      {failed && (
        <div role="alert" className={styles.failed}>
          {failed === 'hidden' ? (
            <>
              <h1>This chat isn't shared with you</h1>
              <p>Ask the person who sent you the link to share it.</p>
            </>
          ) : (
            <>
              <p>The chat could not be loaded.</p>
              <button
                type="button"
                className={shell.open}
                onClick={() => void load(chat?.turns.length ?? 0)}
              >
                Try again
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
