import * as Tabs from '@radix-ui/react-tabs';
import { Check, ChevronDown, FileQuestion, Plus, Undo2, X } from 'lucide-react';
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { ErrorBoundary } from '@/components/layout/ErrorBoundary';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { CardDecision, preventRepeatedActivation } from './CardDecision';
import { useShellCopy } from './copy';
import palette from './palette.module.css';
import styles from './Shell.module.css';
import type { TabCaption, Tool } from './shell';
import { CardCloseAction, ToolCard } from './ToolCard';
import { revealTab, watchTabStrip } from './tabStrip';

interface ToolPanelProps {
  tool: Tool;
  actions: Parameters<Tool['render']>[0];
  updateCaption: (id: string, caption?: TabCaption) => void;
}

// Invoke the renderer inside the boundary, including synchronous failures in the adapter.
function ToolContent({ tool, actions, updateCaption }: ToolPanelProps) {
  const showCaption = useCallback(
    (caption?: TabCaption) => updateCaption(tool.id, caption),
    [tool.id, updateCaption]
  );
  return tool.render({ ...actions, showCaption });
}

function ToolPanel({ visible, ...props }: ToolPanelProps & { visible: boolean }) {
  const copy = useShellCopy();
  const [attempt, setAttempt] = useState(0);
  // Restoring a tab strip shouldn't fetch every old receipt or snapshot.
  // After the first visit, keep the card mounted with its input and scroll position.
  const [visited, setVisited] = useState(visible);
  useLayoutEffect(() => {
    if (visible) setVisited(true);
  }, [visible]);
  if (!visible && !visited) return null;
  return (
    <ErrorBoundary
      key={attempt}
      fallback={
        <ToolCard
          action={
            <button type="button" className={styles.retry} onClick={() => setAttempt(attempt + 1)}>
              {copy.retry}
            </button>
          }
        >
          <div className={styles.failure} role="alert">
            <h2>{props.tool.label}</h2>
            <p>
              {copy.failedTool} {copy.retryNotice}
            </p>
          </div>
        </ToolCard>
      }
    >
      <ToolContent {...props} />
    </ErrorBoundary>
  );
}

interface ToolTabsProps {
  back?: ReactNode;
  onDetail?: (id: string) => void;
  visible: boolean;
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

function pendingInput(tool: Tool) {
  return tool.fieldTab?.mode === 'edit' && tool.fieldTab.pending ? 'Editing' : undefined;
}

function TabLabel({ tool, opened }: { tool: Tool; opened: Tool[] }) {
  const field = tool.fieldTab;
  if (!field) {
    return (
      <span className={styles.tabLabel}>
        <bdi>{tool.tabLabel ?? tool.label}</bdi>
      </span>
    );
  }
  // Show the closest parent that distinguishes otherwise identical field names.
  const parts = field.path.split('/');
  const name = parts.pop() || field.path;
  let suffix = name;
  let parent = parts.pop();
  while (parts.length && parent) {
    suffix = parent + '/' + suffix;
    if (
      !opened.some(
        ({ fieldTab: other }) =>
          other &&
          other.path !== field.path &&
          (other.path === suffix || other.path.endsWith('/' + suffix))
      )
    )
      break;
    parent = parts.pop();
  }
  return (
    <span className={styles.fieldTab}>
      <bdi>
        {field.mode === 'edit' && 'Edit '}
        {name}
      </bdi>
      {parent && <bdi className={styles.context}>{parent}</bdi>}
      {field.mode === 'read' && field.version && <small>{field.version}</small>}
      {pendingInput(tool) && <span className={styles.pending} aria-hidden="true" />}
    </span>
  );
}

function AllTabs({
  tools,
  active,
  onSelect,
}: Pick<ToolTabsProps, 'tools' | 'active' | 'onSelect'>) {
  const copy = useShellCopy();
  const selecting = useRef(false);
  const currentItem = useRef<HTMLDivElement>(null);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={styles.iconButton}
          aria-label={copy.allTabs}
          title={copy.allTabs}
        >
          <ChevronDown size={17} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        collisionPadding={12}
        className={`${palette.scope} ${styles.tabMenu}`}
        onFocus={(event) => {
          if (
            event.target !== event.currentTarget ||
            event.currentTarget.contains(event.relatedTarget)
          )
            return;
          event.preventDefault();
          currentItem.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          // Keep focus on the selected tab. Escape returns to the menu trigger.
          if (selecting.current) event.preventDefault();
          selecting.current = false;
        }}
      >
        <DropdownMenuRadioGroup
          value={active ?? ''}
          onValueChange={(id) => {
            selecting.current = true;
            onSelect(id);
          }}
        >
          {tools.map((tool) => (
            <DropdownMenuRadioItem
              key={tool.id}
              indicator={<Check size={15} aria-hidden="true" />}
              value={tool.id}
              aria-label={tool.tabLabel ?? tool.label}
              aria-description={pendingInput(tool)}
              ref={tool.id === active ? currentItem : undefined}
            >
              <tool.icon size={16} data-tone={tool.tone} />
              <bdi>{tool.tabLabel ?? tool.label}</bdi>
              {pendingInput(tool) && (
                <small className={styles.pendingText}>{pendingInput(tool)}</small>
              )}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ToolTabs({
  back,
  onDetail,
  visible,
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
  const copy = useShellCopy();
  const [closing, setClosing] = useState<{
    id: string;
    previous: string | null;
    trigger: HTMLButtonElement;
    hasInput: boolean;
  } | null>(null);
  const dirty = useRef(new Set<string>());
  const [captions, setCaptions] = useState(new Map<string, TabCaption>());
  const updateCaption = useCallback((id: string, caption?: TabCaption) => {
    setCaptions((previous) => {
      const next = new Map(previous);
      if (caption) next.set(id, caption);
      else next.delete(id);
      return next;
    });
  }, []);
  const opened = tabs.map(
    (id): Tool =>
      tools.find((tool) => tool.id === id) ?? {
        id,
        label: copy.unavailable,
        icon: FileQuestion,
        tone: 'orange',
        render: () => <output>{copy.missingObject}</output>,
      }
  );

  function captioned(tool: Tool, detail = false) {
    const caption = captions.get(tool.id);
    if (!caption) return tool;
    const key = detail ? 'detail' : 'label';
    const duplicate = opened.some(
      (other) => other.id !== tool.id && captions.get(other.id)?.[key] === caption[key]
    );
    return duplicate ? tool : { ...tool, tabLabel: caption[key] };
  }

  const strip = opened.map((tool) => captioned(tool));
  const menu = opened.map((tool) => captioned(tool, true));

  useLayoutEffect(() => {
    if (visible && activeTab.current) return watchTabStrip(activeTab.current);
  }, [active, activeTab, tabs, visible]);

  // Resolve against the current card so a stale input or disabled action can't be applied.
  const target =
    closing && closing.id === active ? opened.find((tool) => tool.id === closing.id) : undefined;
  const prompt = target?.closePrompt?.(closing?.hasInput ?? false);
  useLayoutEffect(() => {
    if (closing && !prompt) setClosing(null);
  }, [closing, prompt]);

  function cancelClose() {
    setClosing(null);
    closing?.trigger.focus({ preventScroll: true });
  }

  function requestClose(tool: Tool, trigger: HTMLButtonElement) {
    if (tool.id === closing?.id) return cancelClose();
    const hasInput = dirty.current.has(tool.id);
    if (!tool.closePrompt?.(hasInput)) {
      setClosing(null);
      dirty.current.delete(tool.id);
      onClose(tool.id);
      return;
    }
    setClosing({ id: tool.id, previous: active, trigger, hasInput });
    if (active !== tool.id) onSelect(tool.id);
  }

  function finish(action?: () => void | boolean) {
    if (!closing || !prompt || closing.id !== active) return;
    if (action?.() === false) return;
    dirty.current.delete(closing.id);
    setClosing(null);
    onClose(closing.id);
    if (closing.previous && closing.previous !== closing.id && tabs.includes(closing.previous)) {
      onSelect(closing.previous);
    }
  }

  const decision = target && prompt && (
    <CardDecision
      title={copy.confirmClose(target.label)}
      description={prompt.description}
      back={{ label: prompt.keepLabel, run: cancelClose }}
      discard={{ label: prompt.discardLabel, run: () => finish(prompt.onDiscard) }}
      confirm={
        prompt.confirm && {
          label: prompt.confirm.label,
          disabled: prompt.confirm.disabled,
          run: () => finish(prompt.confirm?.onConfirm),
        }
      }
    />
  );

  return (
    <Tabs.Root
      value={active ?? ''}
      onValueChange={onSelect}
      className={styles.tabRoot}
      onKeyDown={(event) => {
        if (
          prompt &&
          event.key === 'Escape' &&
          !event.nativeEvent.isComposing &&
          !event.defaultPrevented
        ) {
          event.preventDefault();
          cancelClose();
        }
      }}
    >
      <div className={styles.toolbar}>
        {back}
        <Tabs.List className={styles.tabList} aria-label={copy.openTabs}>
          {strip.map((tool) => (
            <div key={tool.id} className={styles.tab} data-selected={tool.id === active}>
              <Tabs.Trigger
                value={tool.id}
                title={[
                  captions.get(tool.id)?.detail ?? tool.tabLabel ?? tool.label,
                  pendingInput(tool),
                ]
                  .filter(Boolean)
                  .join(' · ')}
                aria-label={tool.tabLabel ?? tool.label}
                aria-description={pendingInput(tool)}
                ref={tool.id === active ? activeTab : undefined}
                onFocus={(event) => revealTab(event.currentTarget)}
                onKeyDown={(event) => {
                  if (event.key === 'Delete' && !event.repeat && !event.nativeEvent.isComposing)
                    requestClose(tool, event.currentTarget);
                }}
              >
                <tool.icon size={16} data-tone={tool.tone} />
                <TabLabel tool={tool} opened={opened} />
              </Tabs.Trigger>
              <button
                type="button"
                className={styles.closeTab}
                aria-label={`${tool.id === target?.id ? copy.cancelClose : copy.close}${tool.tabLabel ?? tool.label}`}
                onKeyDown={preventRepeatedActivation}
                onClick={(event) => requestClose(tool, event.currentTarget)}
              >
                {tool.id === target?.id ? <Undo2 size={14} /> : <X size={14} />}
              </button>
            </div>
          ))}
        </Tabs.List>
        <div className={styles.spaceActions}>
          <AllTabs tools={menu} active={active} onSelect={onSelect} />
          <button
            type="button"
            className={styles.iconButton}
            ref={addButton}
            title={copy.addTool}
            aria-label={copy.addTool}
            onClick={onAdd}
          >
            <Plus size={18} />
          </button>
          {children}
        </div>
      </div>
      {opened.map((tool) => (
        <Tabs.Content
          key={tool.id}
          value={tool.id}
          forceMount
          hidden={tool.id !== active}
          className={styles.sheet}
          tabIndex={-1}
          onChangeCapture={() => {
            if (tool.id === target?.id) setClosing(null);
          }}
        >
          <CardCloseAction.Provider value={tool.id === target?.id ? decision : null}>
            <ToolPanel
              updateCaption={updateCaption}
              visible={visible && tool.id === active}
              tool={tool}
              actions={{
                openTool: onDetail ?? onSelect,
                onDirtyChange: (changed) => {
                  if (changed) dirty.current.add(tool.id);
                  else dirty.current.delete(tool.id);
                },
              }}
            />
          </CardCloseAction.Provider>
        </Tabs.Content>
      ))}
    </Tabs.Root>
  );
}
