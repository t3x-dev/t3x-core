import { Check, Copy, FileText, Share2 } from 'lucide-react';
import { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { sharedChatHref } from '@/domain/sourceEvidenceNavigation';
import type { ConversationItem } from '@/domain/workspaces/shellConversations';
import { useClipboard } from '@/hooks/shared/useClipboard';
import { useCopyChat } from '@/hooks/workspaces/useCopyChat';
import type { ShellConversations } from '@/hooks/workspaces/useShellConversations';
import palette from '../palette.module.css';
import styles from './ShareChat.module.css';

interface ShareProps {
  chat: ConversationItem;
  history: Pick<ShellConversations, 'busy' | 'canEdit' | 'error' | 'share'>;
  projectId: string;
}

/** A T3X without sign-in has one person, so there is nobody to share with. */
export function canShareChat(chat: ConversationItem, canEdit: boolean) {
  const local = process.env.NEXT_PUBLIC_AUTH_DISABLED?.toLowerCase() === 'true';
  return !local && !!chat.visibility && canEdit;
}

/** A chat is private to its owner, who can let the project's members read it from a link. */
export function ShareChat(props: ShareProps) {
  if (!canShareChat(props.chat, props.history.canEdit)) return null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={styles.trigger}
          aria-label={props.chat.visibility === 'project' ? 'Shared' : 'Share'}
        >
          <Share2 size={15} aria-hidden="true" />
          <span data-wide-only>{props.chat.visibility === 'project' ? 'Shared' : 'Share'}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={12}
        aria-label="Share this chat"
        className={`${palette.scope} ${styles.card}`}
      >
        <ShareCard {...props} />
      </PopoverContent>
    </Popover>
  );
}

/** The same card for a chat that is not open, from its menu in the list. */
export function ShareChatDialog({ close, ...props }: ShareProps & { close: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className={`${palette.scope} ${styles.dialog}`}>
        <DialogTitle className={styles.name}>{props.chat.name}</DialogTitle>
        <DialogDescription className="sr-only">Share this chat</DialogDescription>
        <div className={styles.card}>
          <ShareCard {...props} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ShareCard({ chat, history, projectId }: ShareProps) {
  const clipboard = useClipboard();
  const [copied, setCopied] = useState(false);
  const whole = useCopyChat(projectId);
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
    <>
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
      <div className={styles.text}>
        <button
          type="button"
          disabled={whole.state === 'copying'}
          onClick={() => void whole.copyChat(chat.id, chat.name)}
        >
          {whole.state === 'copied' ? <Check size={15} /> : <FileText size={15} />}
          {whole.state === 'copied' ? 'Chat copied' : 'Copy the whole chat as text'}
        </button>
      </div>
      {whole.state === 'failed' && <p role="alert">The chat could not be copied. Try again.</p>}
      {history.error && <p role="alert">{history.error}</p>}
    </>
  );
}
