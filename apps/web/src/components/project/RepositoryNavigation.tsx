'use client';

import Link from 'next/link';
import { useState } from 'react';
import styles from '@/components/layout/AppHeader.module.css';
import { NavigationFeedback } from '@/components/layout/NavigationFeedback';
import { accountWorkspaceHref } from '@/domain/project/repoPath';
import { prefetchPullRequestList } from '@/hooks/projects/usePrefetchPullRequestList';
import { prefetchProjectCheckList } from '@/hooks/projects/useProjectChecks';
import { useSettingsStore } from '@/store/settingsStore';
import { beginNavigationTiming } from '@/utils/navigationTiming';
import { preloadProjectWorkspaces } from './ProjectWorkspacesEntry';
import { tabIcons } from './projectTabIcons';
import { PROJECT_TABS, type ProjectTabId, projectTabHref } from './projectTabModel';
import { usePrefetchRepositorySchema } from './RepositoryRouteContext';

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
  const design = useSettingsStore((state) => state.designVariant);
  const prefetchSchema = usePrefetchRepositorySchema();
  const [prefetchHref, setPrefetchHref] = useState<string>();

  function renderTab(tab: (typeof PROJECT_TABS)[number]) {
    const Icon = tabIcons[tab.id];
    const selected = tab.id === activeTab || (tab.id === 'discover' && activeTab === 'browse');
    const href =
      tab.id === 'workspaces' && projectId
        ? accountWorkspaceHref(
            projectId,
            branch,
            workspaceId ? new URLSearchParams({ workspace: workspaceId }) : undefined
          )
        : projectTabHref(tab.id, {
            repoPath,
            settingsHref,
            projectIdNavigation,
            branch,
            workspaceId,
          });
    const canPrefetch = !selected && !projectIdNavigation;
    const prefetchOnIntent =
      canPrefetch && (tab.id === 'workspaces' || tab.id === 'reviews' || tab.id === 'checks');
    const prefetch =
      canPrefetch &&
      (tab.id === 'state' || tab.id === 'schemas' || (prefetchOnIntent && prefetchHref === href));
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
  }

  const phases = [
    { label: 'Explore', tabs: ['state'] },
    { label: 'Edit', tabs: ['workspaces', 'schemas'] },
    { label: 'Review', tabs: ['checks', 'reviews'] },
  ];
  return (
    <nav className={styles.tabs} aria-label="Project views">
      {design === 'design3' ? (
        <>
          {phases.map(({ label, tabs }) => (
            <fieldset className={styles.phase} key={label} aria-label={label}>
              <span aria-hidden="true">{label}</span>
              {PROJECT_TABS.filter((tab) => tabs.includes(tab.id)).map(renderTab)}
            </fieldset>
          ))}
          <fieldset className={styles.phase} aria-label="Repository tools">
            <span aria-hidden="true">Manage</span>
            {PROJECT_TABS.filter((tab) => !phases.some((phase) => phase.tabs.includes(tab.id))).map(
              renderTab
            )}
          </fieldset>
        </>
      ) : (
        PROJECT_TABS.map(renderTab)
      )}
    </nav>
  );
}
