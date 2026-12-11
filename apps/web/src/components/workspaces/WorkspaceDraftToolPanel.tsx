import * as Tabs from '@radix-ui/react-tabs';
import {
  Columns2,
  GitBranch,
  ListTree,
  Maximize2,
  PanelRightClose,
  Plus,
  Sparkles,
  X,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';
import styles from './WorkspaceComposeSurface.module.css';

const tools = {
  changes: { label: 'Changes', icon: Sparkles },
  structure: { label: 'Structure', icon: ListTree },
  history: { label: 'History', icon: GitBranch },
} as const;

export type DraftTool = keyof typeof tools;
export type DraftPage = DraftTool | 'new';

export function WorkspaceDraftToolPanel({
  active,
  opened,
  visible,
  onSelect,
  onCloseTab,
  onClose,
  expanded,
  onToggleExpand,
  children,
}: {
  active: DraftPage;
  opened: DraftTool[];
  visible: boolean;
  onSelect: (page: DraftPage) => void;
  onCloseTab: (tool: DraftTool) => void;
  onClose: () => void;
  expanded: boolean;
  onToggleExpand?: () => void;
  children: ReactNode;
}) {
  const expandLabel = expanded ? 'Show chat alongside Draft' : 'Expand Draft to page';
  const selectedTab = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (visible) selectedTab.current?.focus({ preventScroll: true });
  }, [active, visible]);

  return (
    <Tabs.Root value={active} onValueChange={(value) => onSelect(value as DraftPage)} asChild>
      <section className={styles.generatedChangesPanel} aria-label="Generated card list">
        <div className={styles.workspaceToolTabs}>
          <Tabs.List className={styles.draftTabList} aria-label="Draft tabs">
            {opened.map((tool) => {
              const { label, icon: Icon } = tools[tool];
              return (
                <div
                  key={tool}
                  className={styles.draftTab}
                  data-active={active === tool || undefined}
                >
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
          {onToggleExpand && (
            <button
              type="button"
              aria-label={expandLabel}
              title={expandLabel}
              onClick={onToggleExpand}
            >
              {expanded ? <Columns2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
            </button>
          )}
          <button type="button" aria-label="Close Draft" title="Close Draft" onClick={onClose}>
            <PanelRightClose aria-hidden="true" />
          </button>
        </div>
        <Tabs.Content value={active} className={styles.draftTabPanel}>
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
    </Tabs.Root>
  );
}
