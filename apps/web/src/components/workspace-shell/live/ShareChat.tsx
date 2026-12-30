import { Check, Copy, Link2 } from 'lucide-react';
import { useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { sharedChatHref } from '@/domain/sourceEvidenceNavigation';
import type { ConversationItem } from '@/domain/workspaces/shellConversations';
import { useClipboard } from '@/hooks/shared/useClipboard';
import type { ShellConversations } from '@/hooks/workspaces/useShellConversations';
import palette from '../palette.module.css';
import styles from './ShareChat.module.css';

/** A chat is private to its owner, who can let the project's members read it from a link. */
export function ShareChat({
  chat,
  history,
  projectId,
}: {
  chat: ConversationItem;
  history: Pick<ShellConversations, 'busy' | 'canEdit' | 'error' | 'share'>;
  projectId: string;
}) {
  const clipboard = useClipboard();
  const [copied, setCopied] = useState(false);
  // A T3X without sign-in has one person, so there is nobody to share with.
  const local = process.env.NEXT_PUBLIC_AUTH_DISABLED?.toLowerCase() === 'true';
  if (local || !chat.visibility || !history.canEdit) return null;
  const shared = chat.visibility === 'project';
  const link = () => window.location.origin + sharedChatHref(projectId, chat.id);
  async function copy() {
    // If the browser refuses, the link stays on screen to copy by hand.
    setCopied(await clipboard.copy(link()));
  }
  async function start() {
    if (await history.share(chat.id, 'project')) await copy();
  }
  return (
    <Popover onOpenChange={() => setCopied(false)}>
      <PopoverTrigger asChild>
        <button type="button" className={styles.trigger}>
          <Link2 size={15} aria-hidden="true" />
          <span>{shared ? 'Shared' : 'Share'}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={12}
        aria-label="Share this chat"
        className={`${palette.scope} ${styles.card}`}
      >
        <strong>{shared ? 'Shared with a link' : 'Only you can see this chat'}</strong>
        <p>
          {shared
            ? 'Members of this project can read it, also what you write later.'
            : 'With a link, members of this project can read it, also what you write later.'}{' '}
          Only you can write in it.
        </p>
        {shared && (
          <input
            readOnly
            aria-label="Link to this chat"
            value={link()}
            onFocus={(event) => event.currentTarget.select()}
          />
        )}
        <div>
          <button
            type="button"
            className={styles.primary}
            disabled={history.busy}
            onClick={() => void (shared ? copy() : start())}
          >
            {copied ? <Check size={15} /> : <Copy size={15} />}
            {copied ? 'Link copied' : shared ? 'Copy link' : 'Share and copy link'}
          </button>
          {shared && (
            <button
              type="button"
              disabled={history.busy}
              onClick={() => {
                setCopied(false);
                void history.share(chat.id, 'private');
              }}
            >
              Stop sharing
            </button>
          )}
        </div>
        {history.error && <p role="alert">{history.error}</p>}
      </PopoverContent>
    </Popover>
  );
}
