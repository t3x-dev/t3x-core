'use client';

import {
  BookOpen,
  Boxes,
  Braces,
  CheckCircle2,
  Compass,
  Database,
  GitPullRequest,
  History,
  LayoutGrid,
  type LucideIcon,
  Settings,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import styles from '@/components/layout/AppHeader.module.css';
import { NavigationFeedback } from '@/components/layout/NavigationFeedback';
import { repositoryLocation } from '@/domain/project/repositoryLocation';
import { prefetchPullRequestList } from '@/hooks/projects/usePrefetchPullRequestList';
import { prefetchProjectCheckList } from '@/hooks/projects/useProjectChecks';
import { beginNavigationTiming } from '@/utils/navigationTiming';
import { preloadProjectWorkspaces } from './ProjectWorkspacesEntry';
import {
  getProjectTabSegment,
  PROJECT_TABS,
  type ProjectTabId,
  projectTabKeepsWorkspace,
} from './projectTabModel';
import { usePrefetchRepositorySchema } from './RepositoryRouteContext';

const tabIcons: Record<ProjectTabId, LucideIcon> = {
  state: Database,
  schemas: Braces,
  discover: Compass,
  browse: BookOpen,
  workspaces: Boxes,
  reviews: GitPullRequest,
  checks: CheckCircle2,
  history: History,
  community: LayoutGrid,
  settings: Settings,
};

export function RepositoryNavigation({
  repoPath,
  settingsHref,
  onSettingsNavigate,
  projectId,
  projectIdNavigation,
  branch,
  workspaceId,
  activeTab,
}: {
  repoPath: string;
  settingsHref: string;
  onSettingsNavigate: () => void;
  projectId?: string;
  projectIdNavigation: boolean;
  branch?: string | null;
  workspaceId?: string | null;
  activeTab: ProjectTabId;
}) {
  const prefetchSchema = usePrefetchRepositorySchema();
  const [prefetchHref, setPrefetchHref] = useState<string>();

  function tabHref(tab: ProjectTabId) {
    if (tab === 'settings') return settingsHref;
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

  return (
    <nav className={styles.tabs} aria-label="Project views">
      {PROJECT_TABS.map((tab) => {
        const Icon = tabIcons[tab.id];
        const selected = tab.id === activeTab || (tab.id === 'discover' && activeTab === 'browse');
        const href = tabHref(tab.id);
        const canPrefetch = !selected && !projectIdNavigation;
        const prefetchOnIntent =
          canPrefetch && (tab.id === 'workspaces' || tab.id === 'reviews' || tab.id === 'checks');
        const prefetch =
          canPrefetch &&
          (tab.id === 'state' ||
            tab.id === 'schemas' ||
            (prefetchOnIntent && prefetchHref === href));
        const warmRoute = prefetchOnIntent ? () => setPrefetchHref(href) : undefined;
        return (
          <Link
            key={tab.id}
            href={href}
            prefetch={prefetch}
            onMouseEnter={warmRoute}
            onFocus={warmRoute}
            onNavigate={() => {
              if (selected) return;
              beginNavigationTiming(tab.id);
              if (tab.id === 'settings') onSettingsNavigate();
              if (tab.id === 'schemas')
                prefetchSchema?.(
                  branch ?? (workspaceId || projectIdNavigation ? null : 'main'),
                  workspaceId
                );
              if (tab.id === 'reviews' && projectId) prefetchPullRequestList(projectId);
              if (tab.id === 'checks' && projectId) prefetchProjectCheckList(projectId);
              if (tab.id === 'workspaces') preloadProjectWorkspaces();
            }}
            scroll={false}
            className={styles.tab}
            aria-label={tab.label}
            aria-current={selected ? 'page' : undefined}
          >
            <Icon aria-hidden="true" />
            {tab.label}
            <NavigationFeedback />
          </Link>
        );
      })}
    </nav>
  );
}
