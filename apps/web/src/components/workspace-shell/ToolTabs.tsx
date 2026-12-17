import * as Tabs from '@radix-ui/react-tabs';
import { FileQuestion, Plus, X } from 'lucide-react';
import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from 'react';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import palette from './palette.module.css';
import styles from './Shell.module.css';
import type { ClosePrompt, Tool } from './shell';

interface ToolTabsProps {
  tools: Tool[];
  tabs: string[];
  active: string | null;
  activeTab: RefObject<HTMLButtonElement | null>;
  addButton: RefObject<HTMLButtonElement | null>;
  onAdd: () => void;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  children: ReactNode;
}

export function ToolTabs({
  tools,
  tabs,
  active,
  activeTab,
  addButton,
  onAdd,
  onSelect,
  onClose,
  children,
}: ToolTabsProps) {
  const [closing, setClosing] = useState<{ tool: Tool; prompt: ClosePrompt } | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const finishing = useRef<string | null>(null);
  const dirty = useRef(new Set<string>());
  const opened = tabs.map(
    (id): Tool =>
      tools.find((tool) => tool.id === id) ?? {
        id,
        label: '内容不可用',
        icon: FileQuestion,
        tone: 'orange',
        render: () => <output>无法找到原对象或版本。</output>,
      }
  );

  useLayoutEffect(() => {
    const item = activeTab.current?.parentElement;
    const list = item?.parentElement;
    if (!item || !list) return;
    function reveal() {
      item?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(list);
    for (const tab of list.children) observer.observe(tab);
    return () => observer.disconnect();
  }, [active, activeTab, tabs]);

  function requestClose(tool: Tool, button: HTMLButtonElement) {
    const prompt = tool.closePrompt?.(dirty.current.has(tool.id));
    if (!prompt) {
      dirty.current.delete(tool.id);
      onClose(tool.id);
      return;
    }
    trigger.current = button;
    setClosing({ tool, prompt });
  }

  function finish(action?: () => void) {
    if (!closing) return;
    finishing.current = closing.tool.id;
    action?.();
    setClosing(null);
  }

  return (
    <>
      <Tabs.Root value={active ?? ''} onValueChange={onSelect} className={styles.tabRoot}>
        <div className={styles.toolbar}>
          <Tabs.List className={styles.tabList} aria-label="已打开的工具">
            {opened.map((tool) => (
              <div key={tool.id} className={styles.tab} data-selected={tool.id === active}>
                <Tabs.Trigger
                  value={tool.id}
                  title={tool.label}
                  ref={tool.id === active ? activeTab : undefined}
                  onKeyDown={(event) => {
                    if (event.key === 'Delete') requestClose(tool, event.currentTarget);
                  }}
                >
                  <tool.icon size={16} data-tone={tool.tone} />
                  <span className={styles.tabLabel}>
                    <bdi>{tool.label}</bdi>
                  </span>
                </Tabs.Trigger>
                <button
                  type="button"
                  className={styles.closeTab}
                  aria-label={`关闭${tool.label}`}
                  onClick={(event) => requestClose(tool, event.currentTarget)}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </Tabs.List>
          <button
            type="button"
            className={styles.iconButton}
            ref={addButton}
            title="添加工具"
            aria-label="添加工具"
            onClick={onAdd}
          >
            <Plus size={18} />
          </button>
          <div className={styles.spaceActions}>{children}</div>
        </div>
        {opened.map((tool) => (
          <Tabs.Content
            key={tool.id}
            value={tool.id}
            forceMount
            hidden={tool.id !== active}
            className={styles.sheet}
            tabIndex={-1}
          >
            {tool.render({
              openTool: onSelect,
              onDirtyChange: (changed) => {
                if (changed) dirty.current.add(tool.id);
                else dirty.current.delete(tool.id);
              },
            })}
          </Tabs.Content>
        ))}
      </Tabs.Root>
      <Dialog
        open={closing !== null}
        onOpenChange={(open) => {
          if (!open) setClosing(null);
        }}
      >
        <DialogContent
          className={`${palette.scope} ${styles.confirm}`}
          showCloseButton={false}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            // Wait for the focus trap to be removed before focusing the next tab or Chat.
            if (finishing.current !== null) {
              const id = finishing.current;
              finishing.current = null;
              dirty.current.delete(id);
              onClose(id);
            } else {
              trigger.current?.focus();
            }
          }}
        >
          <DialogTitle>关闭「{closing?.tool.label}」？</DialogTitle>
          <DialogDescription>{closing?.prompt.description}</DialogDescription>
          <div>
            <DialogClose asChild>
              <button type="button">{closing?.prompt.keepLabel}</button>
            </DialogClose>
            <button type="button" data-discard="" onClick={() => finish(closing?.prompt.onDiscard)}>
              {closing?.prompt.discardLabel}
            </button>
            {closing?.prompt.confirm && (
              <button
                type="button"
                data-confirm=""
                disabled={closing.prompt.confirm.disabled}
                onClick={() => finish(closing.prompt.confirm?.onConfirm)}
              >
                {closing.prompt.confirm.label}
              </button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
