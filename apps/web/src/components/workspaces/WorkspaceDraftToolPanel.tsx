import * as Tabs from '@radix-ui/react-tabs';
import { GitBranch, ListTree, MessageSquare, Plus, Sparkles, X } from 'lucide-react';
import { type ReactNode, type RefObject, useEffect, useRef } from 'react';
import styles from './WorkspaceComposeSurface.module.css';

const tools = {
  changes: { label: 'Changes', icon: Sparkles },
  structure: { label: 'Structure', icon: ListTree },
  history: { label: 'History', icon: GitBranch },
} as const;

export type DraftTool = keyof typeof tools;
export type DraftPage = DraftTool | 'new';

export type WorkspacePage = DraftPage | 'chat';

export function WorkspacePageTabs({
  active,
  opened,
  visible,
  chatTitle,
  chatTabRef,
  onSelect,
  onCloseTab,
  onClose,
  leading,
  children,
}: {
  active: WorkspacePage;
  opened: DraftTool[];
  visible: boolean;
  chatTitle: string;
  chatTabRef: RefObject<HTMLButtonElement | null>;
  onSelect: (page: DraftPage) => void;
  onCloseTab: (tool: DraftTool) => void;
  onClose: () => void;
  leading: ReactNode;
  children: ReactNode;
}) {
  const selectedTab = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (visible && active !== 'chat') selectedTab.current?.focus({ preventScroll: true });
  }, [active, visible]);
  return (
    <div className={styles.workspaceToolTabs}>
      {leading}
      <Tabs.List className={styles.draftTabList} aria-label="Workspace pages">
        <div className={styles.draftTab} data-active={active === 'chat' || undefined}>
          <Tabs.Trigger value="chat" title={chatTitle} ref={chatTabRef}>
            <MessageSquare aria-hidden="true" />
            <span>{chatTitle}</span>
          </Tabs.Trigger>
        </div>
        {opened.map((tool) => {
          const { label, icon: Icon } = tools[tool];
          return (
            <div key={tool} className={styles.draftTab} data-active={active === tool || undefined}>
              <Tabs.Trigger
                value={tool}
                ref={active === tool ? selectedTab : undefined}
                title={label}
              >
                <Icon aria-hidden="true" />
                <span>{label}</span>
              </Tabs.Trigger>
              {active === tool && (
                <button
                  type="button"
                  aria-label={`Close ${label} tab`}
                  onClick={() => onCloseTab(tool)}
                >
                  <X aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}
        <div className={styles.draftTab} data-active={active === 'new' || undefined}>
          <Tabs.Trigger
            value="new"
            ref={active === 'new' ? selectedTab : undefined}
            aria-label="New tab"
            title="New tab"
          >
            <Plus aria-hidden="true" />
            {active === 'new' && <span>New tab</span>}
          </Tabs.Trigger>
          {active === 'new' && (
            <button
              type="button"
              aria-label="Close new tab"
              onClick={() => {
                const previous = opened.at(-1);
                if (previous) onSelect(previous);
                else onClose();
              }}
            >
              <X aria-hidden="true" />
            </button>
          )}
        </div>
      </Tabs.List>
      {children}
    </div>
  );
}

export function WorkspaceDraftToolPanel({
  active,
  onSelect,
  children,
}: {
  active: DraftPage;
  onSelect: (page: DraftPage) => void;
  children: ReactNode;
}) {
  return (
    <section className={styles.generatedChangesPanel} aria-label="Generated card list">
      <Tabs.Content forceMount value={active} className={styles.draftTabPanel}>
        {active === 'new' && (
          <nav className={styles.draftLauncher} aria-label="Workspace tools">
            <h2>Open</h2>
            <div className={styles.draftTiles}>
              {(Object.keys(tools) as DraftTool[]).map((tool) => {
                const { label, icon: Icon } = tools[tool];
                return (
                  <button key={tool} type="button" onClick={() => onSelect(tool)}>
                    <Icon aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </nav>
        )}
        {children}
      </Tabs.Content>
    </section>
  );
}
