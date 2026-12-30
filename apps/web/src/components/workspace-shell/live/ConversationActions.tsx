import {
  Archive,
  ArchiveRestore,
  Check,
  Ellipsis,
  FileText,
  Folder,
  FolderInput,
  FolderMinus,
  Link2,
  Pencil,
  Pin,
  PinOff,
  Share2,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { ChatFolder, ConversationItem } from '@/domain/workspaces/shellConversations';
import { useWorkspaceChatDraftSummary } from '@/hooks/sourceThreads/sourceThreadSession';
import { useCopyChat } from '@/hooks/workspaces/useCopyChat';
import type { ShellConversations } from '@/hooks/workspaces/useShellConversations';
import sidebar from '../ConversationSidebar.module.css';
import palette from '../palette.module.css';
import styles from './ConversationList.module.css';
import { canShareChat, ShareChatDialog } from './ShareChat';

type Edit = 'rename' | 'delete' | undefined;
const menuStyle = palette.scope + ' ' + sidebar.menu;
export function Actions({
  label,
  disabled,
  children,
}: {
  label: string;
  disabled: boolean;
  children: ReactNode;
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={sidebar.icon}
          aria-label={label}
          title={label}
          disabled={disabled}
        >
          <Ellipsis size={16} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className={menuStyle} align="end">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Rename({
  label,
  initial,
  busy,
  onSave,
  cancel,
}: {
  label: string;
  initial: string;
  busy: boolean;
  onSave: (value: string) => Promise<boolean>;
  cancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.select();
  }, []);
  return (
    <form
      className={sidebar.rename + ' ' + styles.edit}
      onSubmit={async (event) => {
        event.preventDefault();
        const name = value.trim();
        if (!name || busy) return;
        if (name === initial || (await onSave(name))) cancel();
      }}
    >
      <input
        aria-label={label}
        placeholder={label}
        value={value}
        maxLength={80}
        ref={input}
        disabled={busy}
        onChange={(event) => setValue(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape') {
            event.stopPropagation();
            cancel();
          }
        }}
      />
      <button type="submit" aria-label="Save name" disabled={!value.trim() || busy}>
        <Check size={16} />
      </button>
      <button type="button" aria-label="Cancel" onClick={cancel} disabled={busy}>
        <X size={16} />
      </button>
    </form>
  );
}

export function ConfirmRemoval({
  verb,
  name,
  note,
  busy,
  confirm,
  cancel,
}: {
  verb: string;
  name: string;
  note: string;
  busy: boolean;
  confirm: () => Promise<boolean>;
  cancel: () => void;
}) {
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    back.current?.focus();
  }, []);
  return (
    <fieldset
      className={styles.confirm}
      aria-label={`${verb} ${name}?`}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          cancel();
        }
        if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
      }}
    >
      <strong title={name}>{name}</strong>
      <p>{note}</p>
      <div>
        <button
          type="button"
          disabled={busy}
          className={styles.danger}
          onClick={async () => {
            if (await confirm()) cancel();
          }}
        >
          {verb}
        </button>
        <button type="button" ref={back} disabled={busy} onClick={cancel}>
          Cancel
        </button>
      </div>
    </fieldset>
  );
}

export function FolderActions({
  history,
  folder,
  edit,
}: {
  history: ShellConversations;
  folder: ChatFolder;
  edit: (value: Edit) => void;
}) {
  return (
    <Actions label={`Actions for folder ${folder.name}`} disabled={history.busy}>
      <DropdownMenuItem onSelect={() => void history.pin(folder)}>
        {folder.pinned ? <PinOff size={15} /> : <Pin size={15} />}
        {folder.pinned ? 'Unpin' : 'Pin'}
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => edit('rename')}>
        <Pencil size={15} />
        Rename
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem className={styles.destructive} onSelect={() => edit('delete')}>
        <FolderMinus size={15} />
        Remove folder
      </DropdownMenuItem>
    </Actions>
  );
}

export interface RowProps {
  history: ShellConversations;
  item: ConversationItem;
  active: boolean;
  select: () => void;
  query: string;
}

export function DraftRow(props: RowProps & { draftKey: string }) {
  const { projectId, workspaceId } = props.history;
  const summary = useWorkspaceChatDraftSummary(projectId, workspaceId, props.draftKey);
  if (!summary.title) return null;
  return (
    <ChatRow {...props} item={{ ...props.item, name: summary.title }} sending={summary.sending} />
  );
}

export function ChatRow({
  history: h,
  item,
  active,
  select,
  sending,
  query,
}: RowProps & { sending?: boolean }) {
  const [edit, setEdit] = useState<Edit>();
  const [sharing, setSharing] = useState(false);
  const whole = useCopyChat(h.projectId);
  const { id, name, archived, draftKey, folder, pinned } = item;
  const cancel = () => setEdit(undefined);
  const busy = h.busy || !!sending;
  if (query && !name.normalize('NFKC').toLowerCase().includes(query)) return null;
  if (h.canEdit && edit === 'rename')
    return (
      <li>
        <Rename
          label="Conversation name"
          initial={name}
          busy={busy}
          onSave={(value) => h.rename(id, value)}
          cancel={cancel}
        />
      </li>
    );
  if (h.canEdit && edit === 'delete')
    return (
      <li>
        <ConfirmRemoval
          name={name}
          verb={draftKey ? 'Discard' : 'Delete'}
          note={draftKey ? 'Discard this unsent chat?' : 'Permanently delete this chat?'}
          busy={busy}
          confirm={() => h.discard(item)}
          cancel={cancel}
        />
      </li>
    );
  const title = (
    <span>
      <bdi>{name}</bdi>
    </span>
  );
  return (
    <li className={sidebar.row + ' ' + styles.row} data-active={active}>
      {archived ? (
        <div className={styles.archived} title={name}>
          {title}
        </div>
      ) : (
        <button
          type="button"
          aria-current={active ? 'page' : undefined}
          className={sidebar.thread}
          title={draftKey ? 'Unsent · ' + name : name}
          aria-label={name}
          onClick={select}
        >
          {draftKey && <SquarePen size={14} />}
          {title}
          {item.visibility === 'project' && <Share2 size={14} aria-label="Shared" />}
        </button>
      )}
      {h.canEdit && (
        <Actions label={`Actions for ${name}`} disabled={busy}>
          {!draftKey && (
            <>
              {!archived && (
                <>
                  {canShareChat(item, h.canEdit) && (
                    <DropdownMenuItem onSelect={() => setSharing(true)}>
                      <Link2 size={15} />
                      Share
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onSelect={() => void whole.copyChat(id, name)}>
                    <FileText size={15} />
                    Copy as text
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => void h.pinChat(id, !pinned)}>
                    {pinned ? <PinOff size={15} /> : <Pin size={15} />}
                    {pinned ? 'Unpin' : 'Pin'}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setEdit('rename')}>
                    <Pencil size={15} />
                    Rename
                  </DropdownMenuItem>
                  {h.folders.length > 0 && (
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger className={styles.move}>
                        <FolderInput size={15} />
                        Move to
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent className={menuStyle}>
                        {folder && (
                          <DropdownMenuItem onSelect={() => void h.move(id)}>
                            <FolderMinus size={15} />
                            No folder
                          </DropdownMenuItem>
                        )}
                        {h.folders.map((target) => (
                          <DropdownMenuItem
                            key={target.id}
                            disabled={folder?.id === target.id}
                            onSelect={() => void h.move(id, target)}
                          >
                            {folder?.id === target.id ? <Check size={15} /> : <Folder size={15} />}
                            {target.name}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                  )}
                </>
              )}
              <DropdownMenuItem onSelect={() => void h.archive(id, !archived)}>
                {archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
                {archived ? 'Restore' : 'Archive'}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem className={styles.destructive} onSelect={() => setEdit('delete')}>
            <Trash2 size={15} />
            {draftKey ? 'Discard unsent chat' : 'Delete'}
          </DropdownMenuItem>
        </Actions>
      )}
      {sharing && (
        <ShareChatDialog
          chat={item}
          history={h}
          projectId={h.projectId}
          close={() => setSharing(false)}
        />
      )}
      {whole.state && (
        <output className={styles.copied} data-failed={whole.state === 'failed' || undefined}>
          {whole.state === 'copying'
            ? 'Copying…'
            : whole.state === 'copied'
              ? 'Copied'
              : 'Could not copy'}
        </output>
      )}
    </li>
  );
}
