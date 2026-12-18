import {
  Check,
  ChevronRight,
  Ellipsis,
  Folder,
  FolderOpen,
  MessagesSquare,
  PanelLeftClose,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  SquarePen,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { useCompactViewport } from '@/hooks/shared/useChatCompactViewport';
import styles from './ConversationSidebar.module.css';
import { useShellCopy } from './copy';
import palette from './palette.module.css';
import type { Thread, ThreadProject } from './shell';

export interface SidebarProps {
  projects: ThreadProject[];
  allowCreate?: boolean;
  renderList?: (query: string, visit: (action: () => void) => void) => ReactNode;
  active: { project: string; thread: string };
  open: boolean;
  onClose: () => void;
  restoreFocus: () => void;
  onSelect: (project: string, thread?: string) => void;
  onChange?: (
    project: string,
    thread: string,
    patch: Partial<Pick<Thread, 'pinned' | 'name'>>
  ) => void;
}

function ThreadRow({
  thread,
  active,
  match,
  select,
  update,
}: {
  thread: Thread;
  active: boolean;
  match?: string;
  select: () => void;
  update?: (patch: Partial<Pick<Thread, 'pinned' | 'name'>>) => void;
}) {
  const copy = useShellCopy();
  const [name, setName] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const editing = name !== null;
  useEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);

  function save() {
    if (name?.trim() && name.trim() !== thread.name) update?.({ name: name.trim() });
    setName(null);
  }

  if (name !== null) {
    return (
      <li>
        <form
          className={styles.rename}
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <input
            ref={input}
            value={name}
            aria-label={copy.conversationName}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Escape') {
                event.stopPropagation();
                setName(null);
              }
            }}
            onBlur={save}
          />
          <button
            type="submit"
            aria-label={copy.confirmRename}
            disabled={!name.trim()}
            onMouseDown={(event) => event.preventDefault()}
          >
            <Check size={16} />
          </button>
        </form>
      </li>
    );
  }

  return (
    <li className={styles.row} data-active={active}>
      <button
        type="button"
        className={styles.thread}
        onClick={select}
        title={thread.name}
        aria-label={thread.name}
        aria-current={active ? 'page' : undefined}
      >
        {thread.pinned && <Pin size={13} aria-label={copy.pinned} />}
        <span>
          <bdi>{thread.name}</bdi>
          {match && <small>{match}</small>}
        </span>
      </button>
      {update && (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className={styles.icon}
              title={copy.actions}
              aria-label={copy.actionsFor(thread.name)}
            >
              <Ellipsis size={16} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className={`${palette.scope} ${styles.menu}`} align="end">
            <DropdownMenuItem onSelect={() => update({ pinned: !thread.pinned })}>
              {thread.pinned ? <PinOff size={15} /> : <Pin size={15} />}
              {thread.pinned ? copy.unpin : copy.pin}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setName(thread.name)}>
              <Pencil size={15} />
              {copy.rename}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  );
}

const normalize = (text: string) => text.normalize('NFKC').trim().toLowerCase();

function findThreads(project: ThreadProject, query: string) {
  const all =
    !query || normalize(project.name).includes(query) || normalize(project.id).includes(query);
  return project.threads
    .flatMap<{ thread: Thread; match?: string }>((thread) => {
      if (all || normalize(thread.name).includes(query)) return [{ thread }];
      const message = thread.messages.find((item) => normalize(item.text).includes(query));
      if (!message) return [];
      const start = Math.max(0, normalize(message.text).indexOf(query) - 5);
      return [{ thread, match: (start ? '…' : '') + message.text.slice(start) }];
    })
    .sort((a, b) => Number(!!b.thread.pinned) - Number(!!a.thread.pinned));
}

// Keep browsing state above the per-project shells when the active project changes.
export function useConversationSidebar({
  active,
  projects,
  open,
  onClose,
  restoreFocus,
  onSelect,
  onChange,
  allowCreate = true,
  renderList,
}: SidebarProps) {
  const drawer = useCompactViewport('(max-width: 999px)');
  const copy = useShellCopy();
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const query = normalize(search);
  const pending = useRef<(() => void) | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  // Restoring a docked sidebar on page entry should not take keyboard focus.
  const wasOpen = useRef(open);
  useEffect(() => {
    if (open && !wasOpen.current && !drawer) searchInput.current?.focus();
    wasOpen.current = open;
  }, [open, drawer]);

  function visit(action: () => void) {
    setSearch('');
    if (drawer) {
      // Move focus to the chosen conversation after the drawer releases it.
      pending.current = action;
      onClose();
    } else action();
  }
  function go(project: string, thread?: string) {
    setCollapsed((ids) => ids.filter((id) => id !== project));
    visit(() => onSelect(project, thread));
  }

  const groups = renderList
    ? []
    : projects.map((project) => ({ project, rows: findThreads(project, query) }));
  const content = (
    <nav className={styles.sidebar} aria-label={copy.sidebar}>
      <div className={styles.title}>
        {drawer ? (
          <SheetTitle>{copy.conversations}</SheetTitle>
        ) : (
          <>
            <h2>
              <MessagesSquare size={16} data-tone="purple" aria-hidden="true" />
              {copy.conversations}
            </h2>
            <button
              type="button"
              className={styles.icon}
              aria-label={copy.closeSidebar}
              title={copy.closeSidebar}
              onClick={() => {
                onClose();
                requestAnimationFrame(restoreFocus);
              }}
            >
              <PanelLeftClose size={18} />
            </button>
          </>
        )}
      </div>
      <div className={styles.body}>
        {allowCreate && (
          <button type="button" className={styles.create} onClick={() => go(active.project)}>
            <SquarePen size={17} />
            {copy.newChat}
          </button>
        )}
        <div className={styles.search}>
          <Search size={16} />
          <input
            type="search"
            ref={searchInput}
            aria-label={copy.searchChats}
            placeholder={copy.searchChats}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Escape' && search) {
                event.preventDefault();
                setSearch('');
              }
            }}
          />
        </div>
        <div className={styles.scroll}>
          {renderList ? (
            open && renderList(query, visit)
          ) : (
            <>
              <h3>{query ? copy.results : copy.projects}</h3>
              {groups.map(({ project, rows }) => {
                if (query && rows.length === 0) return null;
                const expanded = !!query || !collapsed.includes(project.id);
                const FolderIcon = expanded ? FolderOpen : Folder;
                return (
                  <section key={project.id} aria-label={project.name}>
                    <div className={styles.project}>
                      <button
                        type="button"
                        title={project.name}
                        disabled={!!query}
                        aria-expanded={expanded}
                        onClick={() =>
                          setCollapsed((ids) =>
                            expanded ? [...ids, project.id] : ids.filter((id) => id !== project.id)
                          )
                        }
                      >
                        {!query && <ChevronRight size={14} />}
                        <FolderIcon
                          size={16}
                          data-tone={active.project === project.id ? 'blue' : undefined}
                        />
                        <span>{project.name}</span>
                      </button>
                      {!query && (
                        <button
                          type="button"
                          className={styles.icon}
                          title={copy.newIn(project.name)}
                          aria-label={copy.newIn(project.name)}
                          onClick={() => go(project.id)}
                        >
                          <Plus size={16} />
                        </button>
                      )}
                    </div>
                    {expanded && (
                      <ul>
                        {rows.map(({ thread, match }) => (
                          <ThreadRow
                            key={thread.id}
                            thread={thread}
                            match={match}
                            active={active.project === project.id && active.thread === thread.id}
                            select={() => go(project.id, thread.id)}
                            update={onChange && ((patch) => onChange(project.id, thread.id, patch))}
                          />
                        ))}
                      </ul>
                    )}
                  </section>
                );
              })}
              {query && groups.every(({ rows }) => !rows.length) && <output>{copy.noChats}</output>}
            </>
          )}
        </div>
      </div>
    </nav>
  );
  if (!drawer) {
    return (
      <div className={styles.dock} inert={!open} aria-hidden={!open}>
        {content}
      </div>
    );
  }
  return (
    <Sheet
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
    >
      <SheetContent
        side="left"
        className={`${palette.scope} ${styles.drawer}`}
        aria-describedby={undefined}
        onEscapeKeyDown={(e) => {
          if (search) {
            e.preventDefault();
            setSearch('');
          }
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const select = pending.current;
          pending.current = null;
          if (select) select();
          else restoreFocus();
        }}
      >
        {content}
      </SheetContent>
    </Sheet>
  );
}
