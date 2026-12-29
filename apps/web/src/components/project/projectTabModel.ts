import { workspaceShellLocation } from '@/domain/project/repoPath';
import { getSchemaProjectTab, repositoryLocation } from '@/domain/project/repositoryLocation';

export type ProjectTabId =
  | 'state'
  | 'schemas'
  | 'discover'
  | 'browse'
  | 'workspaces'
  | 'workspace-shell'
  | 'reviews'
  | 'checks'
  | 'history'
  | 'community'
  | 'settings';

export interface ProjectTabDefinition {
  id: ProjectTabId;
  label: string;
  segment?: string;
}

export const PROJECT_TABS: ProjectTabDefinition[] = [
  { id: 'state', label: 'State' },
  { id: 'schemas', label: 'Schema' },
  { id: 'workspace-shell', label: 'Workspace' },
  { id: 'reviews', label: 'Reviews' },
  { id: 'checks', label: 'Run' },
  { id: 'community', label: 'Community' },
];

/** Settings is a button beside the tabs, not a tab. It keeps its own page and address. */
export const PROJECT_SETTINGS: ProjectTabDefinition = { id: 'settings', label: 'Settings' };

// Discover and Browse remain routable for migration to global Explore; historical routes stay valid.
const ROUTABLE_PROJECT_TABS: ProjectTabDefinition[] = [
  ...PROJECT_TABS,
  PROJECT_SETTINGS,
  { id: 'workspaces', label: 'Classic workspace' },
  { id: 'history', label: 'History' },
  { id: 'discover', label: 'Discover' },
  { id: 'browse', label: 'Browse' },
];
const PROJECT_TAB_BY_ID = new Map(ROUTABLE_PROJECT_TABS.map((tab) => [tab.id, tab]));
const PROJECT_TAB_ID_BY_SEGMENT = new Map<string, ProjectTabId>(
  ROUTABLE_PROJECT_TABS.map((tab) => [tab.segment ?? tab.id, tab.id])
);
// Pull requests are one kind of review and keep their own address.
PROJECT_TAB_ID_BY_SEGMENT.set('pull-requests', 'reviews');

export function getProjectTabSegment(tabId: ProjectTabId): string {
  return PROJECT_TAB_BY_ID.get(tabId)?.segment ?? tabId;
}

export function getProjectTabLabel(tabId: ProjectTabId): string {
  return PROJECT_TAB_BY_ID.get(tabId)?.label ?? tabId;
}

export function isProjectTabSegment(value: string | null): boolean {
  return Boolean(value && PROJECT_TAB_ID_BY_SEGMENT.has(value));
}

export function parseProjectTab(value: string | null): ProjectTabId {
  if (value) return PROJECT_TAB_ID_BY_SEGMENT.get(value) ?? 'state';
  return 'state';
}

/** Keep historical Schema catalog links on their promoted project view. */
export function resolveProjectTab(tab: ProjectTabId, schemaView: string | null): ProjectTabId {
  return tab === 'schemas' ? getSchemaProjectTab(schemaView) : tab;
}

export function projectTabKeepsWorkspace(tab: ProjectTabId): boolean {
  return tab === 'schemas' || tab === 'discover' || tab === 'browse' || tab === 'workspaces';
}

/** Resolve the page within a repository, including detail routes owned by a tab. */
export function resolveProjectRouteTab(
  view: string | null,
  searchParams: URLSearchParams
): ProjectTabId {
  if (view === 'history' || view === 'diff') return 'history';
  if (view === 'changes') return 'workspaces';
  return resolveProjectTab(
    parseProjectTab(view || searchParams.get('tab')),
    searchParams.get('schemaView')
  );
}

export function projectTabHref(
  tab: ProjectTabId,
  {
    repoPath,
    settingsHref,
    projectIdNavigation,
    branch,
    workspaceId,
  }: {
    repoPath: string;
    settingsHref: string;
    projectIdNavigation: boolean;
    branch?: string | null;
    workspaceId?: string | null;
  }
) {
  if (tab === 'settings') return settingsHref;
  if (tab === 'workspace-shell') return workspaceShellLocation(repoPath, branch);
  const params = new URLSearchParams();
  if (projectIdNavigation && tab !== 'state') params.set('tab', getProjectTabSegment(tab));
  if (branch) params.set('branch', branch);
  if (workspaceId && projectTabKeepsWorkspace(tab)) params.set('workspace', workspaceId);
  if (projectIdNavigation) {
    if (tab === 'checks' || tab === 'reviews' || tab === 'community') params.delete('branch');
    return `${repoPath}${params.size ? `?${params}` : ''}`;
  }
  return repositoryLocation(
    repoPath,
    tab === 'state' ? '' : `/${getProjectTabSegment(tab)}`,
    params.toString()
  );
}
