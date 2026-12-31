'use client';

import { FileDiff, FileQuestion, PanelLeftOpen } from 'lucide-react';
import {
  type ReactNode,
  type Ref,
  type RefObject,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { readPanel, rememberPanel } from '@/hooks/workspaces/workspacePanel';
import { english as copy } from './copy';
import { usePanelLayout } from './PaneDivider';
import styles from './Shell.module.css';
import { closedPanel, type Layout, openIn, resolveTool, type Side, type Tool } from './shell';
import { focusPanelTitle, PanelChrome } from './ToolCard';
import { ToolPanel } from './ToolPanel';

export interface WorkspaceShellHandle {
  openTool: (id: string | Tool) => void;
  /** A link into the Workspace. It never opens an editor that was not already open here. */
  openEntry: (tool: Tool, resumeEditor?: string) => void;
  showConversation: () => void;
  /** Show a result beside the chat without taking focus. A closed or busy panel stays as it is. */
  offerTool: (tool: Tool) => void;
}

export interface ConversationSurface {
  /** What the person opened from the chat, so its card can say that it is showing. */
  visibleTool?: string | null;
  /** What the panel shows now. Back leads from here to `visibleTool`. */
  showing?: string | null;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  open: (tool: Tool, source: HTMLButtonElement) => void;
}

interface ShellProps {
  ref?: Ref<WorkspaceShellHandle>;
  status?: ReactNode;
  /** Pages that hold the rest of this repository. */
  links?: ReactNode;
  /** The conversation that is showing. */
  name: string;
  /** Lets its owner give others a link to read it. */
  share?: ReactNode;
  tools: Tool[];
  draft?: { id: string; count: number; open: () => void };
  session?: { key: string; restoreRead: (id: string) => Tool | undefined; initial?: Layout };
  onLayoutChange?: (layout: Layout) => void;
  navigation?: {
    open: boolean;
    sidebar: ReactNode;
    toggle: () => void;
    trigger: Ref<HTMLButtonElement>;
  };
  renderConversation: (surface: ConversationSurface) => ReactNode;
}

const missing = (id: string): Tool => ({
  id,
  label: copy.unavailable,
  icon: FileQuestion,
  tone: 'orange',
  render: () => <output>{copy.missingObject}</output>,
});

/**
 * The chat, and beside it the one thing the person opened. The chat is the navigation:
 * there is no list of tools. Pressing something inside the panel goes deeper, with Back.
 */
export function WorkspaceShell({
  ref,
  status,
  links,
  name,
  share,
  tools,
  draft,
  session,
  onLayoutChange,
  navigation,
  renderConversation,
}: ShellProps) {
  // The live shell remounts on a change of user, branch or workspace.
  const [restored] = useState(() =>
    session && !session.initial ? readPanel(session.key) : undefined
  );
  const [layout, setLayout] = useState<Layout>(
    () => session?.initial ?? (restored ? { stack: restored, side: 'chat' } : closedPanel)
  );
  const { stack, side } = layout;
  const root = stack.at(0);
  const active = stack.at(-1);
  const isOpen = active !== undefined;
  const panels = usePanelLayout(isOpen, !!navigation?.open);
  useLayoutEffect(() => {
    onLayoutChange?.(layout);
  }, [layout, onLayoutChange]);
  const sessionKey = session?.key;
  useLayoutEffect(() => {
    if (sessionKey) rememberPanel(sessionKey, stack);
  }, [sessionKey, stack]);

  const [reads, setReads] = useState<Tool[]>([]);
  const find = (id: string) =>
    tools.find((tool) => tool.id === id) ?? reads.find((tool) => tool.id === id);
  // Keep a versioned read while it is open. A restored address resolves through the live
  // catalog, never from data in storage.
  const kept = stack.flatMap((id) => {
    const tool = find(id) ?? session?.restoreRead(id);
    return tool?.pinnedRead ? [tool] : [];
  });
  useLayoutEffect(() => {
    if (kept.length !== reads.length || kept.some(({ id }, index) => reads[index].id !== id))
      setReads(kept);
  });

  const composer = useRef<HTMLTextAreaElement>(null);
  const draftButton = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const source = useRef<HTMLElement>(undefined);
  const focus = useRef<'panel' | 'source' | 'composer' | null>(
    session?.initial?.side === 'panel' && isOpen ? 'panel' : null
  );
  useLayoutEffect(() => {
    if (focus.current === 'panel') focusPanelTitle(panel.current);
    if (focus.current === 'composer') composer.current?.focus({ preventScroll: true });
    if (focus.current === 'source') {
      const from = source.current;
      (from?.isConnected && !from.closest('[hidden]') ? from : draftButton.current)?.focus({
        preventScroll: true,
      });
    }
    focus.current = null;
  });

  function open(reference: string | Tool, from?: HTMLElement, deeper = false) {
    const tool = typeof reference === 'string' ? resolveTool(tools, reference) : reference;
    if (!tool) return;
    if (tool.pinnedRead)
      setReads((current) => [...current.filter(({ id }) => id !== tool.id), tool]);
    if (!deeper) source.current = from;
    focus.current = 'panel';
    setLayout((current) => openIn(current, tool.id, deeper));
  }
  const deeper = (id: string | Tool) => open(id, undefined, true);

  function close() {
    focus.current = 'source';
    setLayout(closedPanel);
  }

  function back() {
    focus.current = 'panel';
    setLayout((current) => ({ ...current, stack: current.stack.slice(0, -1) }));
  }

  useImperativeHandle(ref, () => ({
    openTool: (id) => open(id, undefined, isOpen && side === 'panel'),
    openEntry(tool, resumeEditor) {
      if (
        resumeEditor &&
        active === resumeEditor &&
        restored?.at(-1) === resumeEditor &&
        tools.some(({ id }) => id === resumeEditor)
      ) {
        focus.current = 'panel';
        return setLayout((current) => ({ ...current, side: 'panel' }));
      }
      open(tool);
    },
    offerTool(tool) {
      if (
        !active ||
        panels.narrow ||
        find(active)?.hold ||
        panel.current?.contains(document.activeElement)
      )
        return;
      if (tool.pinnedRead) setReads((current) => [...current, tool]);
      source.current = undefined;
      setLayout({ stack: [tool.id], side: 'chat' });
    },
    showConversation() {
      focus.current = 'composer';
      setLayout((current) => ({ ...current, side: 'chat' }));
    },
  }));

  function markSide(value: Side) {
    if (side !== value) setLayout((current) => ({ ...current, side: value }));
  }

  // Work in progress stays loaded behind whatever is showing.
  const loaded = [
    ...new Set([...stack, ...tools.filter((tool) => tool.keep).map(({ id }) => id)]),
  ].map((id) => find(id) ?? session?.restoreRead(id) ?? missing(id));
  const parent = stack.at(-2);
  const count = draft?.count;

  return (
    <section
      ref={panels.ref}
      style={panels.style}
      className={styles.shell}
      data-resizing={panels.divider ? true : undefined}
      data-panel={isOpen ? 'open' : 'closed'}
      data-side={side}
      data-navigation={navigation?.open || undefined}
      aria-label={copy.workspace}
    >
      <div className={styles.bar}>
        <h1 className="sr-only">{copy.workspace}</h1>
        {navigation && !navigation.open ? (
          <button
            type="button"
            ref={navigation.trigger}
            className={styles.threadPicker}
            onClick={navigation.toggle}
            aria-label={copy.openSidebar}
            title={copy.openSidebar}
          >
            <PanelLeftOpen size={18} aria-hidden="true" />
            <span>{name}</span>
          </button>
        ) : (
          <span className={styles.threadTitle} title={name}>
            {name}
          </span>
        )}
        {status}
        <div className={styles.barActions}>
          {links && <nav aria-label="Other pages">{links}</nav>}
          {share}
          {draft && (
            <button
              type="button"
              ref={draftButton}
              className={styles.open}
              aria-label={`${copy.draft}${count ? ` · ${count} ${count === 1 ? 'change' : 'changes'}` : ''}`}
              aria-current={root === draft.id || undefined}
              onClick={draft.open}
            >
              <FileDiff size={16} aria-hidden="true" />
              <span>
                {copy.draft}
                {!!count && ` · ${count}`}
                {!!count && <span data-wide-only>{count === 1 ? ' change' : ' changes'}</span>}
              </span>
            </button>
          )}
        </div>
      </div>
      {navigation?.sidebar}
      {panels.sidebar}
      <div className={styles.panes}>
        <section
          className={styles.chat}
          aria-label={copy.chat}
          onFocusCapture={() => markSide('chat')}
          onPointerDownCapture={() => markSide('chat')}
        >
          {renderConversation({
            inputRef: composer,
            open: (tool, from) => open(tool, from),
            visibleTool: panels.narrow && side === 'chat' ? null : root,
            showing: panels.narrow && side === 'chat' ? null : active,
          })}
        </section>
        {panels.divider}
        <section
          ref={panel}
          className={styles.panel}
          aria-label={copy.panel}
          hidden={!isOpen}
          onFocusCapture={() => markSide('panel')}
          onPointerDownCapture={() => markSide('panel')}
        >
          {loaded.map((tool) => (
            <div key={tool.id} hidden={tool.id !== active} className={styles.sheet}>
              <PanelChrome.Provider
                value={{
                  close,
                  back:
                    parent !== undefined
                      ? {
                          label: copy.backTo((find(parent) ?? missing(parent)).label),
                          run: back,
                        }
                      : undefined,
                }}
              >
                <ToolPanel
                  visible={tool.id === active}
                  tool={tool}
                  actions={{ openTool: deeper }}
                />
              </PanelChrome.Provider>
            </div>
          ))}
        </section>
      </div>
    </section>
  );
}
