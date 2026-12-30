import {
  Archive,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderPlus,
  LoaderCircle,
  Pin,
  Plus,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  type ChatFolder,
  type ConversationItem,
  chatsByDay,
} from '@/domain/workspaces/shellConversations';
import type { ShellConversations } from '@/hooks/workspaces/useShellConversations';
import sidebar from '../ConversationSidebar.module.css';
import { ChatRow, ConfirmRemoval, DraftRow, FolderActions, Rename } from './ConversationActions';
import styles from './ConversationList.module.css';

interface Props {
  history: ShellConversations;
  query: string;
  current: string;
  onStart: (folder: ChatFolder) => void;
  onSelect: (id: string) => void;
}

function FolderGroup({
  folder,
  history: h,
  onStart,
  children,
}: Pick<Props, 'onStart' | 'history'> & {
  folder: ChatFolder;
  children: React.ReactNode;
}) {
  const [expanded, setExpanded] = useState(true);
  const [edit, setEdit] = useState<'rename' | 'delete'>();
  const cancel = () => setEdit(undefined);
  const FolderIcon = expanded ? FolderOpen : Folder;
  return (
    <section aria-label={folder.name} className={styles.folder}>
      {edit === 'rename' && h.canEdit ? (
        <Rename
          label="Folder name"
          initial={folder.name}
          busy={h.busy}
          onSave={(value) => h.changeFolder(folder, value)}
          cancel={cancel}
        />
      ) : edit === 'delete' && h.canEdit ? (
        <ConfirmRemoval
          verb="Remove"
          name={folder.name}
          note="Keep chats and remove this folder?"
          busy={h.busy}
          confirm={() => h.changeFolder(folder)}
          cancel={cancel}
        />
      ) : (
        <div className={sidebar.project + ' ' + styles.group}>
          <button
            type="button"
            aria-expanded={expanded}
            title={folder.name}
            onClick={() => setExpanded(!expanded)}
          >
            <ChevronRight size={14} />
            <FolderIcon size={16} data-tone="blue" />
            <span>{folder.name}</span>
            {folder.pinned && <Pin size={12} aria-label="Pinned" />}
          </button>
          {h.canEdit && (
            <>
              <button
                type="button"
                className={sidebar.icon}
                aria-label={`New chat in ${folder.name}`}
                title="New chat"
                disabled={h.busy}
                onClick={() => {
                  setExpanded(true);
                  onStart(folder);
                }}
              >
                <Plus size={15} />
              </button>
              <FolderActions history={h} folder={folder} edit={setEdit} />
            </>
          )}
        </div>
      )}
      {expanded && children}
    </section>
  );
}

export function ConversationList({ history: h, current, onSelect, onStart, query }: Props) {
  const [creating, setCreating] = useState(false);
  // The project list may have changed while this sidebar was closed.
  const onOpen = useRef(h.loading ? undefined : h.refresh);
  useEffect(() => {
    void onOpen.current?.();
  }, []);
  const active = h.threads.filter((item) => !item.archived);
  const archived = h.threads.filter((item) => item.archived);
  // A pinned chat shows once, at the top, and says its folder in its menu.
  const pinned = active.filter((item) => item.pinned);
  const rest = active.filter((item) => !item.pinned);
  function rows(items: ConversationItem[], filter = '') {
    return (
      <ul className={styles.rows}>
        {items.map((item) => {
          const props = {
            item,
            history: h,
            active: current === item.id,
            select: () => onSelect(item.id),
            query: filter,
          };
          return item.draftKey ? (
            <DraftRow key={item.id} {...props} draftKey={item.draftKey} />
          ) : (
            <ChatRow key={item.id} {...props} />
          );
        })}
      </ul>
    );
  }
  return (
    <div className={styles.list}>
      {h.error && (
        <div role="alert" className={styles.error}>
          {h.error}
          <button
            className={sidebar.icon}
            type="button"
            aria-label="Dismiss conversation error"
            onClick={h.dismiss}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {query ? (
        <section className={styles.results}>
          <h3>Results</h3>
          {rows(active, query)}
          <output>No recent matches</output>
        </section>
      ) : (
        <>
          {pinned.length > 0 && (
            <section aria-label="Pinned conversations">
              <h3>Pinned</h3>
              {rows(pinned)}
            </section>
          )}
          <section>
            <div className={styles.heading}>
              <h3>Folders</h3>
              {h.canEdit && (
                <button
                  type="button"
                  className={sidebar.icon}
                  title="New folder"
                  aria-label="New folder"
                  disabled={h.busy}
                  onClick={() => setCreating(true)}
                >
                  <FolderPlus size={16} />
                </button>
              )}
            </div>
            {creating && h.canEdit && (
              <Rename
                label="Folder name"
                initial=""
                busy={h.busy}
                onSave={h.createFolder}
                cancel={() => setCreating(false)}
              />
            )}
            {h.folders.map((folder) => (
              <FolderGroup key={folder.id} folder={folder} history={h} onStart={onStart}>
                {rows(rest.filter((item) => item.folder?.id === folder.id))}
              </FolderGroup>
            ))}
          </section>
          <section className={styles.unsent} aria-label="Unsent messages">
            <h3>Unsent</h3>
            {rows(active.filter((item) => item.draftKey && !item.folder))}
          </section>
          <section aria-label="Recent conversations">
            {chatsByDay(rest.filter((item) => !item.draftKey && !item.folder)).map((day) => (
              <div key={day.label} className={styles.day}>
                <h3>{day.label}</h3>
                {rows(day.items)}
              </div>
            ))}
            {!active.some((item) => !item.draftKey) && !h.loading && (
              <output>No conversations yet</output>
            )}
          </section>
        </>
      )}
      {archived.length > 0 && (
        <section aria-label="Archived conversations">
          <div className={sidebar.project}>
            <button
              type="button"
              aria-expanded={h.showArchived || !!query}
              onClick={() => h.setShowArchived(!h.showArchived)}
              disabled={!!query}
            >
              <ChevronRight size={14} />
              <Archive size={15} />
              Archived <small>{archived.length}</small>
            </button>
          </div>
          {(h.showArchived || !!query) && rows(archived, query)}
        </section>
      )}
      {h.hasMore && (
        <button type="button" className={styles.more} disabled={h.loading} onClick={h.loadMore}>
          Load more conversations
        </button>
      )}
      {(h.busy || h.loading) && (
        <output aria-label={h.busy ? 'Updating conversations' : 'Loading conversations'}>
          <LoaderCircle size={16} className={styles.spinner} />
        </output>
      )}
    </div>
  );
}
