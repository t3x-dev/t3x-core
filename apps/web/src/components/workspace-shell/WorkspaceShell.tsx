'use client';

import {
  ArrowLeft,
  Box,
  Grid2X2,
  Maximize2,
  MessageSquare,
  Minimize2,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
} from 'lucide-react';
import {
  type ReactNode,
  type Ref,
  type RefObject,
  useImperativeHandle,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from 'react';
import { readTabSession, rememberTabs } from '@/hooks/workspaces/workspaceToolTabs';
import { Conversation } from './Conversation';
import { useShellCopy } from './copy';
import { usePanelLayout } from './PaneDivider';
import type { PaneSizing } from './paneSizing';
import styles from './Shell.module.css';
import {
  type Appearance,
  initialLayout,
  type Layout,
  layoutReducer,
  resolveTool,
  type Side,
  type Thread,
  type Tool,
} from './shell';
import { type PickerLink, type SearchChanges, ToolPicker } from './ToolPicker';
import { ToolTabs } from './ToolTabs';
import { revealTab } from './tabStrip';
import { focusSource, useResultTrail } from './useResultTrail';

const pickerId = 'shell:tool-picker';

export interface WorkspaceShellHandle {
  openTool: (id: string | Tool) => void;
  openEntry: (tool: Tool, resumeEditor?: string) => void;
  showConversation: () => void;
  /** Show a result beside the chat without taking focus. A closed or busy panel stays as it is. */
  offerTool: (tool: Tool) => void;
}

export interface ConversationSurface {
  visibleTool?: string | null;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  open: (tool: Tool, source: HTMLButtonElement) => void;
}

interface ShellProps {
  ref?: Ref<WorkspaceShellHandle>;
  title: string;
  status?: ReactNode;
  appearance: Appearance;
  sizing?: PaneSizing;
  tabSession?: { key: string; restoreRead: (id: string) => Tool | undefined; initial?: Layout };
  onLayoutChange?: (layout: Layout) => void;
  toolsPreference?: { open: boolean; setOpen: (open: boolean) => void };
  threads: Thread[];
  current: string;
  tools: Tool[];
  navigation?: {
    open: boolean;
    sidebar: ReactNode;
    toggle: () => void;
    trigger: Ref<HTMLButtonElement>;
  };
  onMessage?: (text: string) => void;
  searchChanges?: SearchChanges;
  links?: PickerLink[];
  renderConversation?: (surface: ConversationSurface) => ReactNode;
}

export function WorkspaceShell({
  ref,
  title,
  status,
  appearance,
  sizing,
  tabSession,
  onLayoutChange,
  toolsPreference,
  threads,
  current,
  tools,
  navigation,
  onMessage,
  renderConversation,
  searchChanges,
  links,
}: ShellProps) {
  const copy = useShellCopy();
  // The live shell remounts on a change of user, branch or workspace.
  const [restored] = useState(() =>
    tabSession?.initial
      ? { ...tabSession.initial, previous: null }
      : tabSession && readTabSession(tabSession.key)
  );
  const [layout, dispatch] = useReducer(
    layoutReducer,
    toolsPreference?.open,
    (open): typeof initialLayout => {
      if (tabSession?.initial) return tabSession.initial;
      if (restored)
        return {
          tabs: restored.tabs,
          active: restored.active,
          space: open ? 'split' : 'chat',
          side: open ? 'tools' : 'chat',
        };
      return open ? layoutReducer(initialLayout, { type: 'open', id: pickerId }) : initialLayout;
    }
  );
  useLayoutEffect(() => {
    onLayoutChange?.(layout);
  }, [layout, onLayoutChange]);
  const { active, tabs, side, space } = layout;
  const panels = usePanelLayout(sizing, appearance, space, !!navigation?.open);
  const toolsOpen = space !== 'chat';
  useLayoutEffect(() => {
    if (toolsPreference && toolsPreference.open !== toolsOpen) toolsPreference.setOpen(toolsOpen);
  }, [toolsOpen, toolsPreference]);

  const [reads, setReads] = useState<Tool[]>(() => {
    if (!restored || !tabSession) return [];
    return restored.tabs.flatMap((id) => {
      const tool = tools.find((item) => item.id === id) ?? tabSession.restoreRead(id);
      return tool?.pinnedRead ? [tool] : [];
    });
  });
  // A restored address may resolve after its conversation has loaded. Pin only
  // a matching tool supplied by the live catalog, never data from storage.
  useLayoutEffect(() => {
    if (!restored) return;
    const resolved = tabs.flatMap((id) => {
      if (!restored.tabs.includes(id) || reads.some((read) => read.id === id)) return [];
      const tool = tools.find((item) => item.id === id);
      return tool?.pinnedRead ? [tool] : [];
    });
    if (resolved.length) setReads([...reads, ...resolved]);
  }, [restored, tabs, reads, tools]);
  const retained = reads
    .filter((read) => !tools.some((tool) => tool.id === read.id))
    .map((read) => {
      // The catalog now offers a newer version under the same name.
      const name = read.tabLabel ?? read.label;
      if (!tools.some((tool) => tool.pinnedRead && (tool.tabLabel ?? tool.label) === name))
        return read;
      const { fieldTab } = read;
      return {
        ...read,
        tabLabel: name + ' · ' + copy.earlier,
        fieldTab: fieldTab?.mode === 'read' ? { ...fieldTab, version: copy.earlier } : fieldTab,
      };
    });
  const composer = useRef<HTMLTextAreaElement>(null);
  const threadName = threads.find((thread) => thread.id === current)?.name;
  const openButton = useRef<HTMLButtonElement>(null);
  const chat = useRef<HTMLElement>(null);
  const toolsPane = useRef<HTMLElement>(null);
  const trail = useResultTrail(current, active);
  const [missing, setMissing] = useState<string>();
  const returning = useRef<typeof trail.source>(undefined);
  const parent =
    trail.parent && tabs.includes(trail.parent)
      ? [...tools, ...retained].find((item) => item.id === trail.parent)
      : undefined;
  const backLabel = parent
    ? copy.backToResult(parent.tabLabel ?? parent.label)
    : trail.source
      ? copy.backToMessage
      : undefined;
  const activeTab = useRef<HTMLButtonElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const previousTab = useRef<string | null>(restored?.previous ?? null);
  const sessionKey = tabSession?.key;
  useLayoutEffect(() => {
    if (sessionKey)
      rememberTabs(sessionKey, tabs, active, tabs.includes(pickerId) ? previousTab.current : null);
  }, [sessionKey, tabs, active]);
  const focus = useRef<Side | 'message' | 'add' | 'search' | 'composer' | null>(
    tabSession?.initial?.side === 'tools' && toolsOpen ? 'tools' : null
  );

  function returnToChat() {
    if (!focusSource(chat.current, returning.current ?? trail.source))
      openButton.current?.focus({ preventScroll: true });
    returning.current = undefined;
  }

  useLayoutEffect(() => {
    if (focus.current === 'chat') returnToChat();
    if (focus.current === 'message' && !focusSource(chat.current, trail.source, true)) {
      setMissing(current);
      composer.current?.focus({ preventScroll: true });
    }
    if (focus.current === 'tools') activeTab.current?.focus({ preventScroll: true });
    if (focus.current === 'search') search.current?.focus();
    if (focus.current === 'add') addButton.current?.focus();
    if (focus.current === 'composer') composer.current?.focus({ preventScroll: true });
    focus.current = null;
  });

  function open(
    reference: string | Tool,
    link?: HTMLButtonElement,
    replace?: string,
    detail = false
  ) {
    const tool = typeof reference === 'string' ? resolveTool(tools, reference) : reference;
    const id = typeof reference === 'string' && tabs.includes(reference) ? reference : tool?.id;
    if (!id) return;
    if (tool?.pinnedRead) {
      setReads((current) =>
        current.some((entry) => entry.id === id) ? current : [...current, tool]
      );
    }
    if (id === pickerId && active !== pickerId) previousTab.current = active;
    setMissing(undefined);
    trail.visit(
      id,
      link ??
        (detail && active !== pickerId && space !== 'chat'
          ? 'detail'
          : replace && tool?.suggestedBy
            ? { message: tool.suggestedBy }
            : undefined)
    );
    focus.current = 'tools';
    dispatch({ type: 'open', id, replace });
  }

  useImperativeHandle(ref, () => ({
    openTool: detail,
    openEntry(tool, resumeEditor) {
      // The link identifies a field, never a private tab. Only resume an editor
      // that is still available in this user's restored workspace.
      if (
        resumeEditor &&
        active === restored?.active &&
        active === resumeEditor &&
        tools.some((item) => item.id === active && item.fieldTab?.mode === 'edit')
      ) {
        return open(active);
      }
      open(tool, undefined, active === pickerId ? pickerId : undefined);
    },
    offerTool(tool) {
      const current = tools.find((item) => item.id === active);
      if (
        space !== 'split' ||
        panels.narrow ||
        current?.fieldTab?.mode === 'edit' ||
        toolsPane.current?.contains(document.activeElement)
      )
        return;
      if (tool.pinnedRead)
        setReads((reads) => (reads.some(({ id }) => id === tool.id) ? reads : [...reads, tool]));
      trail.visit(tool.id, tool.suggestedBy ? { message: tool.suggestedBy } : undefined);
      dispatch({ type: 'open', id: tool.id, replace: pickerId });
      dispatch({ type: 'side', side: 'chat' });
    },
    showConversation() {
      setMissing(undefined);
      focus.current = 'composer';
      dispatch({ type: 'conversation', recent: trail.recent });
    },
  }));

  function detail(id: string | Tool) {
    open(id, undefined, undefined, true);
  }
  function goBack() {
    if (parent) return open(parent.id);
    setMissing(undefined);
    focus.current = 'message';
    dispatch({ type: 'conversation' });
  }

  function showPicker() {
    if (active !== pickerId) previousTab.current = active;
    else if (activeTab.current) revealTab(activeTab.current);
    setMissing(undefined);
    focus.current = 'search';
    dispatch({ type: 'open', id: pickerId });
  }

  function close(id: string, cancelled = false) {
    if (tabs.length === 1) returning.current = trail.source;
    trail.close(id);
    setReads((current) => current.filter((entry) => entry.id !== id));
    focus.current = tabs.length === 1 ? 'chat' : cancelled ? 'add' : 'tools';
    dispatch({
      type: 'close',
      id,
      returnTo: id === pickerId ? previousTab.current : id === active ? parent?.id : null,
    });
  }

  const picker: Tool = {
    id: pickerId,
    label: copy.chooseTool,
    icon: Grid2X2,
    tone: 'blue',
    render: () => (
      <ToolPicker
        tools={tools}
        tabs={tabs}
        search={search}
        links={links}
        searchChanges={active === pickerId && toolsOpen ? searchChanges : undefined}
        select={(id) => open(id, undefined, pickerId)}
        cancel={() => close(pickerId, true)}
        leave={() => {
          if (sessionKey && previousTab.current && tabs.includes(previousTab.current))
            rememberTabs(
              sessionKey,
              tabs.filter((id) => id !== pickerId),
              previousTab.current,
              null
            );
        }}
      />
    ),
  };

  function markSide(value: Side) {
    if (side !== value) dispatch({ type: 'side', side: value });
  }

  const focused = space === 'focus';
  const places = tools.flatMap((tool) => (tool.nav ? [{ ...tool, nav: tool.nav }] : []));
  const collapse = focused ? copy.returnToChat : copy.collapseTools;
  const expand = focused ? copy.restorePanels : copy.focusTools;

  return (
    <section
      ref={panels.ref}
      style={panels.style}
      className={styles.shell}
      data-appearance={appearance}
      data-resizing={panels.divider ? true : undefined}
      data-space={space}
      data-side={side}
      data-navigation={navigation?.open || undefined}
      aria-label={copy.workspace}
    >
      <div className={styles.status}>
        <Box size={17} />
        <h1>{title}</h1>
        {status}
      </div>
      {space === 'split' && (
        <fieldset className={styles.switcher} aria-label={copy.area}>
          <button type="button" aria-pressed={side === 'chat'} onClick={() => markSide('chat')}>
            {copy.chat}
          </button>
          <button type="button" aria-pressed={side === 'tools'} onClick={() => markSide('tools')}>
            {copy.tools}
          </button>
        </fieldset>
      )}
      {navigation?.sidebar}
      {panels.sidebar}
      <div className={styles.panes}>
        <section
          ref={chat}
          className={styles.chat}
          aria-label={copy.chat}
          hidden={focused}
          onFocusCapture={() => markSide('chat')}
          onPointerDownCapture={() => markSide('chat')}
        >
          <div className={styles.chatBar}>
            {navigation && !navigation.open ? (
              <button
                type="button"
                ref={navigation.trigger}
                className={styles.threadPicker}
                onClick={navigation.toggle}
                aria-label={copy.openSidebar}
                title={copy.openSidebar}
              >
                <PanelLeftOpen size={18} />
                <span>{threadName}</span>
              </button>
            ) : (
              <span className={styles.threadTitle} title={threadName}>
                {threadName}
              </span>
            )}
            {space === 'chat' && (
              <button
                type="button"
                ref={openButton}
                className={styles.open}
                onClick={() => (active && active !== pickerId ? open(active) : showPicker())}
              >
                <PanelRightOpen size={16} />
                {copy.openTools}
              </button>
            )}
          </div>
          {missing === current && (
            <output className={styles.missing}>{copy.sourceUnavailable}</output>
          )}
          {renderConversation
            ? renderConversation({
                inputRef: composer,
                open,
                visibleTool: toolsOpen && (!panels.narrow || side === 'tools') ? active : null,
              })
            : onMessage &&
              threads.map((thread) => (
                <Conversation
                  key={thread.id}
                  thread={thread}
                  visible={current === thread.id}
                  inputRef={current === thread.id ? composer : undefined}
                  tools={tools}
                  onOpen={open}
                  onMessage={onMessage}
                />
              ))}
        </section>
        {panels.divider}
        <section
          ref={toolsPane}
          className={styles.tools}
          aria-label={copy.toolsArea}
          hidden={space === 'chat'}
          onFocusCapture={() => markSide('tools')}
          onPointerDownCapture={() => markSide('tools')}
        >
          {places.length > 0 && (
            <nav className={styles.places} aria-label={copy.places}>
              {places.map(({ id, icon: Icon, nav }) => (
                <button
                  key={id}
                  type="button"
                  aria-label={copy.goTo(nav.label, nav.count)}
                  aria-current={id === active ? 'page' : undefined}
                  onClick={() => open(id, undefined, active === pickerId ? pickerId : undefined)}
                >
                  <Icon size={18} aria-hidden="true" />
                  <span>{nav.label}</span>
                  {!!nav.count && <small>{nav.count}</small>}
                </button>
              ))}
            </nav>
          )}
          <ToolTabs
            onDetail={detail}
            back={
              backLabel && (
                <button
                  type="button"
                  className={styles.iconButton}
                  aria-label={backLabel}
                  title={backLabel}
                  onClick={goBack}
                >
                  <ArrowLeft size={16} />
                </button>
              )
            }
            visible={toolsOpen}
            tools={[...tools, ...retained, picker]}
            addButton={addButton}
            onAdd={showPicker}
            tabs={tabs}
            active={active}
            activeTab={activeTab}
            onSelect={open}
            onClose={close}
          >
            <button
              type="button"
              className={styles.iconButton}
              aria-label={expand}
              title={expand}
              onClick={() => dispatch({ type: focused ? 'restore' : 'expand' })}
            >
              {focused ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
            </button>
            <button
              type="button"
              className={styles.iconButton}
              aria-label={collapse}
              title={collapse}
              onClick={() => {
                focus.current = 'chat';
                dispatch({ type: 'collapse' });
              }}
            >
              {focused ? <MessageSquare size={17} /> : <PanelRightClose size={17} />}
            </button>
          </ToolTabs>
        </section>
      </div>
    </section>
  );
}
