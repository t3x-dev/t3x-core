'use client';

import { Box, Maximize2, MessageSquare, Minimize2, PanelRightClose } from 'lucide-react';
import { type Ref, useImperativeHandle, useLayoutEffect, useReducer, useRef } from 'react';
import { Conversation, ThreadPicker } from './Conversation';
import styles from './Shell.module.css';
import {
  type Appearance,
  initialLayout,
  layoutReducer,
  resolveTool,
  type Side,
  type Thread,
  type Tool,
} from './shell';
import { ToolPicker } from './ToolPicker';
import { ToolTabs } from './ToolTabs';

export interface WorkspaceShellHandle {
  openTool: (id: string) => void;
}

interface ShellProps {
  ref?: Ref<WorkspaceShellHandle>;
  title: string;
  appearance: Appearance;
  threads: Thread[];
  current: string;
  tools: Tool[];
  onSwitch: (id: string) => void;
  onMessage: (text: string) => void;
}

export function WorkspaceShell({
  ref,
  title,
  appearance,
  threads,
  current,
  tools,
  onSwitch,
  onMessage,
}: ShellProps) {
  const [layout, dispatch] = useReducer(layoutReducer, initialLayout);
  const { active, tabs, side, space } = layout;
  const openButton = useRef<HTMLButtonElement>(null);
  const origin = useRef<HTMLButtonElement | null>(null);
  const activeTab = useRef<HTMLButtonElement>(null);
  const focus = useRef<Side | null>(null);

  function returnToChat() {
    const link = origin.current;
    const history = link?.closest('[role="log"]');
    if (link && history && !link.closest('[hidden]')) {
      const bounds = history.getBoundingClientRect();
      const item = link.getBoundingClientRect();
      if (item.top >= bounds.top && item.bottom <= bounds.bottom) {
        link.focus({ preventScroll: true });
        return;
      }
    }
    openButton.current?.focus({ preventScroll: true });
  }

  useLayoutEffect(() => {
    if (focus.current === 'chat') returnToChat();
    if (focus.current === 'tools') activeTab.current?.focus({ preventScroll: true });
    focus.current = null;
  });

  function open(reference: string, link?: HTMLButtonElement) {
    const id = tabs.includes(reference) ? reference : resolveTool(tools, reference)?.id;
    if (!id) return;
    if (link || space === 'chat') origin.current = link ?? null;
    focus.current = 'tools';
    dispatch({ type: 'open', id });
  }

  useImperativeHandle(ref, () => ({ openTool: open }));

  function close(id: string) {
    focus.current = tabs.length === 1 ? 'chat' : 'tools';
    dispatch({ type: 'close', id });
  }

  function markSide(value: Side) {
    if (side !== value) dispatch({ type: 'side', side: value });
  }

  const focused = space === 'focus';
  const collapse = focused ? '返回对话' : '收起工具';
  const expand = focused ? '恢复并排' : '专注工具';

  return (
    <section
      className={styles.shell}
      data-appearance={appearance}
      data-space={space}
      data-side={side}
      aria-label="工作区"
    >
      <h1 className={styles.status}>
        <Box size={17} />
        {title}
      </h1>
      {space === 'split' && (
        <fieldset className={styles.switcher} aria-label="显示区域">
          <button type="button" aria-pressed={side === 'chat'} onClick={() => markSide('chat')}>
            对话
          </button>
          <button type="button" aria-pressed={side === 'tools'} onClick={() => markSide('tools')}>
            工具
          </button>
        </fieldset>
      )}
      <div className={styles.panes}>
        <section
          className={styles.chat}
          aria-label="对话"
          hidden={focused}
          onFocusCapture={() => markSide('chat')}
          onPointerDownCapture={() => markSide('chat')}
        >
          <div className={styles.chatBar}>
            <ThreadPicker
              threads={threads}
              current={current}
              onSwitch={(id) => {
                if (id !== current) origin.current = null;
                onSwitch(id);
              }}
            />
            {space === 'chat' && (
              <ToolPicker
                tools={tools}
                tabs={tabs}
                onSelect={open}
                triggerRef={openButton}
                resume={active ? () => open(active) : undefined}
              />
            )}
          </div>
          {threads.map((thread) => (
            <Conversation
              key={thread.id}
              thread={thread}
              visible={current === thread.id}
              tools={tools}
              onOpen={open}
              onMessage={onMessage}
            />
          ))}
        </section>
        <section
          className={styles.tools}
          aria-label="工具区"
          hidden={space === 'chat'}
          onFocusCapture={() => markSide('tools')}
          onPointerDownCapture={() => markSide('tools')}
        >
          <ToolTabs
            tools={tools}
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
