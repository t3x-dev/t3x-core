import * as Tabs from '@radix-ui/react-tabs';
import {
  Columns2,
  Eye,
  FileCode2,
  GitBranch,
  GitCompareArrows,
  ListTree,
  Maximize2,
  MessageSquare,
  PanelRightClose,
  PanelTop,
  PanelTopClose,
  PanelTopOpen,
  Pencil,
  Plus,
  RotateCcw,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import { type ReactElement, type ReactNode, useEffect, useRef, useState } from 'react';
import { tabIcons } from '@/components/project/projectTabIcons';
import { getProjectTabLabel } from '@/components/project/projectTabModel';
import type { WorkspaceCandidate } from '@/types/workspaces';
import { type DraftCardSearch, WorkspaceCardSearch } from './WorkspaceCardSearch';
import styles from './WorkspaceComposeSurface.module.css';
import { WorkspaceRepositoryBrowser } from './WorkspaceRepositoryBrowser';

const draftTools = {
  changes: { label: 'Changes', icon: Sparkles },
  reply: { label: 'Reply details', icon: GitCompareArrows },
  structure: { label: 'Structure', icon: ListTree },
  history: { label: 'History', icon: GitBranch },
  preview: { label: 'Draft preview', icon: Eye },
  review: { label: 'Review', icon: GitCompareArrows },
  share: { label: 'Share card', icon: PanelTop },
  source: { label: 'Source configuration', icon: FileCode2 },
  delivery: { label: 'Delivery', icon: Share2 },
} as const;

const repositoryTools = ['state', 'schemas', 'checks', 'reviews', 'community', 'settings'] as const;
export type RepositoryTool = (typeof repositoryTools)[number];
export type DraftTool = keyof typeof draftTools | RepositoryTool;
export type DraftPage = DraftTool | 'new';

export function isRepositoryTool(page: DraftPage): page is RepositoryTool {
  return repositoryTools.some((tool) => tool === page);
}

function toolInfo(tool: DraftTool) {
  return isRepositoryTool(tool)
    ? { label: getProjectTabLabel(tool), icon: tabIcons[tool] }
    : draftTools[tool];
}

const toolGroups = [
  {
    title: 'Open',
    label: 'Workspace tools',
    tools: Object.keys(draftTools).filter((tool) => tool !== 'reply') as DraftTool[],
  },
  { title: 'Repository', label: 'Repository views', tools: repositoryTools },
];

export function WorkspaceDraftToolPanel({
  candidate,
  draftSearch,
  chat,
  mergedChat,
  details,
  active,
  opened,
  visible,
  onSelect,
  onEditDraft,
  onResetContent,
  hasYamlSource,
  onCloseTab,
  onClose,
  expanded,
  onToggleExpand,
  children,
}: {
  candidate: WorkspaceCandidate;
  draftSearch: DraftCardSearch;
  chat: ReactElement;
  mergedChat?: { title: string; selected: boolean; onSelect: () => void };
  details: boolean;
  active: DraftPage;
  opened: DraftTool[];
  visible: boolean;
  onSelect: (page: DraftPage) => void;
  onEditDraft: () => void;
  onResetContent?: () => void;
  hasYamlSource: boolean;
  onCloseTab: (tool: DraftTool) => void;
  onClose: () => void;
  expanded: boolean;
  onToggleExpand?: () => void;
  children: ReactNode;
}) {
  const selected = mergedChat?.selected ? 'chat' : active;
  const [toolsFor, setToolsFor] = useState<RepositoryTool>();
  const toolsVisible = toolsFor === selected;
  const toolsLabel = toolsVisible ? 'Hide page controls' : 'Show page controls';
  const expandLabel = expanded ? 'Show chat alongside Draft' : 'Expand Draft to page';
  const selectedTab = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!visible) return;
    const tab = selectedTab.current;
    tab?.focus({ preventScroll: true });
    if (!tab || selected === 'new') return;
    const reveal = () =>
      tab.parentElement?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    reveal();
    const strip = tab.closest('[role="tablist"]');
    if (!strip) return;
    const observer = new ResizeObserver(reveal);
    observer.observe(strip);
    return () => observer.disconnect();
  }, [selected, visible, Boolean(mergedChat)]);

  const toolbar = (
    <div className={styles.workspaceToolTabs}>
      <Tabs.List className={styles.draftTabList} aria-label="Draft tabs">
        <div className={styles.openDraftTabs}>
          {mergedChat && (
            <div className={styles.draftTab} data-active={mergedChat.selected || undefined}>
              <Tabs.Trigger
                value="chat"
                ref={mergedChat.selected ? selectedTab : undefined}
                title={mergedChat.title}
              >
                <MessageSquare aria-hidden="true" />
                <span>{mergedChat.title}</span>
              </Tabs.Trigger>
            </div>
          )}
          {opened.map((tool) => {
            const { label, icon: Icon } = toolInfo(tool);
            return (
              <div
                key={tool}
                className={styles.draftTab}
                data-active={selected === tool || undefined}
              >
                <Tabs.Trigger
                  value={tool}
                  ref={selected === tool ? selectedTab : undefined}
                  title={label}
                >
                  <Icon aria-hidden="true" />
                  <span>{label}</span>
                </Tabs.Trigger>
                {selected === tool && (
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
        </div>
        <div className={styles.draftTab} data-active={selected === 'new' || undefined}>
          <Tabs.Trigger
            value="new"
            ref={selected === 'new' ? selectedTab : undefined}
            aria-label="New tab"
            title="New tab"
          >
            <Plus aria-hidden="true" />
            {selected === 'new' && <span>New tab</span>}
          </Tabs.Trigger>
          {selected === 'new' && (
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
      {selected !== 'chat' && isRepositoryTool(selected) && (
        <button
          type="button"
          aria-label={toolsLabel}
          title={toolsLabel}
          aria-expanded={toolsVisible}
          onClick={() => setToolsFor(toolsVisible ? undefined : selected)}
        >
          {toolsVisible ? (
            <PanelTopClose aria-hidden="true" />
          ) : (
            <PanelTopOpen aria-hidden="true" />
          )}
        </button>
      )}
      {onToggleExpand && (
        <button type="button" aria-label={expandLabel} title={expandLabel} onClick={onToggleExpand}>
          {expanded ? <Columns2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
        </button>
      )}
      <button type="button" aria-label="Close Draft" title="Close Draft" onClick={onClose}>
        <PanelRightClose aria-hidden="true" />
      </button>
    </div>
  );
  return (
    <Tabs.Root
      value={selected}
      onValueChange={(value) =>
        value === 'chat' ? mergedChat?.onSelect() : onSelect(value as DraftPage)
      }
      className={mergedChat ? styles.discussionSidebar : styles.separatePanes}
      hidden={mergedChat && !visible}
    >
      {mergedChat && toolbar}
      <Tabs.Content
        value="chat"
        forceMount
        asChild
        {...(!mergedChat && { role: undefined, 'aria-labelledby': undefined, tabIndex: undefined })}
      >
        {chat}
      </Tabs.Content>
      <aside
        aria-label="Generated changes"
        className={mergedChat ? styles.mergedTools : styles.discussionSidebar}
        hidden={!visible || mergedChat?.selected}
        inert={!visible || mergedChat?.selected}
        data-compose-rail
        data-panel={details ? 'details' : 'changes'}
      >
        <section className={styles.generatedChangesPanel} aria-label="Generated card list">
          {!mergedChat && toolbar}
          <Tabs.Content value={active} forceMount className={styles.draftTabPanel}>
            {selected === 'new' && visible && (
              <div className={styles.draftLauncher}>
                <WorkspaceCardSearch
                  key={JSON.stringify([
                    candidate.projectId,
                    candidate.id,
                    candidate.baseCommitHash,
                  ])}
                  projectId={candidate.projectId}
                  draft={draftSearch}
                >
                  <fieldset className={styles.draftActions} aria-label="Draft actions">
                    <button type="button" aria-haspopup="dialog" onClick={onEditDraft}>
                      <Pencil aria-hidden="true" /> Edit Draft
                    </button>
                    {onResetContent && (
                      <button type="button" aria-haspopup="dialog" onClick={onResetContent}>
                        <RotateCcw aria-hidden="true" /> Reset Draft Content…
                      </button>
                    )}
                  </fieldset>
                  {toolGroups.map((group) => (
                    <nav key={group.title} aria-label={group.label}>
                      <h2>{group.title}</h2>
                      <div className={styles.draftTiles}>
                        {group.tools.map((tool) => {
                          if (tool === 'source' && !hasYamlSource) return null;
                          const { label, icon: Icon } = toolInfo(tool);
                          return (
                            <button key={tool} type="button" onClick={() => onSelect(tool)}>
                              <Icon aria-hidden="true" />
                              <span>{label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </nav>
                  ))}
                </WorkspaceCardSearch>
              </div>
            )}
            {opened.filter(isRepositoryTool).map((tool) => (
              <WorkspaceRepositoryBrowser
                key={tool}
                tool={tool}
                candidate={candidate}
                active={active === tool}
                showTools={toolsFor === tool}
              />
            ))}
            {children}
          </Tabs.Content>
        </section>
      </aside>
    </Tabs.Root>
  );
}
