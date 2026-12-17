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
import { useEffect, useRef, useState } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { useCompactViewport } from '@/hooks/shared/useChatCompactViewport';
import styles from './ConversationSidebar.module.css';
import palette from './palette.module.css';
import type { Thread, ThreadProject } from './shell';

interface SidebarProps {
  projects: ThreadProject[];
  active: { project: string; thread: string };
  open: boolean;
  onClose: () => void;
  restoreFocus: () => void;
  onSelect: (project: string, thread?: string) => void;
  onChange: (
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
  update: (patch: Partial<Pick<Thread, 'pinned' | 'name'>>) => void;
}) {
  const [name, setName] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const editing = name !== null;
  useEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);

  function save() {
    if (name?.trim() && name.trim() !== thread.name) update({ name: name.trim() });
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
            aria-label="会话名称"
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
            aria-label="确认重命名"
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
        {thread.pinned && <Pin size={13} aria-label="已置顶" />}
        <span>
          <bdi>{thread.name}</bdi>
          {match && <small>{match}</small>}
        </span>
      </button>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={styles.icon}
            title="会话操作"
            aria-label={`${thread.name}的操作`}
          >
            <Ellipsis size={16} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className={`${palette.scope} ${styles.menu}`} align="end">
          <DropdownMenuItem onSelect={() => update({ pinned: !thread.pinned })}>
            {thread.pinned ? <PinOff size={15} /> : <Pin size={15} />}
            {thread.pinned ? '取消置顶' : '置顶'}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setName(thread.name)}>
            <Pencil size={15} />
            重命名
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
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
}: SidebarProps) {
  const drawer = useCompactViewport('(max-width: 999px)');
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const query = normalize(search);
  const pending = useRef<(() => void) | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open && !drawer) searchInput.current?.focus();
  }, [open, drawer]);

  function go(project: string, thread?: string) {
    setSearch('');
    setCollapsed((ids) => ids.filter((id) => id !== project));
    if (drawer) {
      // Move focus to the chosen conversation after the drawer releases it.
      pending.current = () => onSelect(project, thread);
      onClose();
    } else onSelect(project, thread);
  }

  const groups = projects.map((project) => ({ project, rows: findThreads(project, query) }));
  const content = (
    <nav className={styles.sidebar} aria-label="项目与会话">
      <div className={styles.title}>
        {drawer ? (
          <SheetTitle>会话</SheetTitle>
        ) : (
          <>
            <h2>
              <MessagesSquare size={16} data-tone="purple" aria-hidden="true" />
              会话
            </h2>
            <button
              type="button"
              className={styles.icon}
              aria-label="收起会话侧栏"
              title="收起会话侧栏"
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
        <button type="button" className={styles.create} onClick={() => go(active.project)}>
          <SquarePen size={17} />
          新对话
        </button>
        <div className={styles.search}>
          <Search size={16} />
          <input
            type="search"
            ref={searchInput}
            aria-label="搜索会话"
            placeholder="搜索会话"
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
          <h3>{query ? '搜索结果' : '项目'}</h3>
          {groups.map(({ project, rows }) => {
            if (query && rows.length === 0) return null;
            const expanded = !!query || !collapsed.includes(project.id);
            const FolderIcon = expanded ? FolderOpen : Folder;
            return (
              <section key={project.id} aria-label={project.name}>
                <div className={styles.project}>
                  <button
                    type="button"
                    title={project.id}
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
                      title={`在${project.name}中新建对话`}
                      aria-label={`在${project.name}中新建对话`}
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
                        update={(patch) => onChange(project.id, thread.id, patch)}
                      />
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
          {query && groups.every(({ rows }) => !rows.length) && <output>没有找到匹配的会话</output>}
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
