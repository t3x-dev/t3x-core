'use client';

import { Search } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import styles from '@/components/layout/AppHeader.module.css';
import { NavigationFeedback } from '@/components/layout/NavigationFeedback';
import { getProjectIdHistoryPath } from '@/domain/project/repoPath';
import { branchOfDraft } from '@/domain/workspaces/navigation';
import { prefetchProjectCheckList } from '@/hooks/projects/useProjectChecks';
import { prefetchProjectReviews, useWaitingReviewCount } from '@/hooks/projects/useProjectReviews';
import { useSettingsStore } from '@/store/settingsStore';
import { beginNavigationTiming } from '@/utils/navigationTiming';
import { isPlainKey } from '@/utils/plainKey';
import { tabIcons } from './projectTabIcons';
import {
  getProjectTabLabel,
  PROJECT_SETTINGS,
  PROJECT_TABS,
  type ProjectTabDefinition,
  type ProjectTabId,
  projectTabHref,
} from './projectTabModel';
import { usePrefetchRepositorySchema } from './RepositoryRouteContext';

const ProjectSearch = dynamic(
  () => import('@/components/search/ProjectSearch').then((module) => module.ProjectSearch),
  // Keep the page in place while the dialog loads.
  { loading: () => null }
);

export function RepositoryNavigation({
  repoPath,
  settingsHref,
  onSettingsNavigate,
  projectId,
  canDecide = false,
  projectIdNavigation,
  branch,
  workspaceId: draftId,
  activeTab,
}: {
  repoPath: string;
  settingsHref: string;
  onSettingsNavigate: () => void;
  projectId?: string;
  /** Only people who can decide see how much waits. */
  canDecide?: boolean;
  projectIdNavigation: boolean;
  branch?: string | null;
  workspaceId?: string | null;
  activeTab: ProjectTabId;
}) {
  const design = useSettingsStore((state) => state.designVariant);
  const prefetchSchema = usePrefetchRepositorySchema();
  const waiting = useWaitingReviewCount(canDecide ? projectId : undefined);
  const [prefetchHref, setPrefetchHref] = useState<string>();
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    if (!projectId) return;
    function openSearch(event: KeyboardEvent) {
      const command = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k';
      if (!(command && !event.defaultPrevented) && !(event.key === '/' && isPlainKey(event)))
        return;
      event.preventDefault();
      setSearching(true);
    }
    document.addEventListener('keydown', openSearch);
    return () => document.removeEventListener('keydown', openSearch);
  }, [projectId]);

  function tabHref(tab: ProjectTabId) {
    // Schema opens for reading and finds the draft of a branch by itself. Only a named draft is kept.
    const ownBranch = tab === 'schemas' ? branchOfDraft(draftId) : undefined;
    return projectTabHref(tab, {
      repoPath,
      settingsHref,
      projectIdNavigation,
      branch: branch ?? ownBranch,
      workspaceId: ownBranch ? undefined : draftId,
    });
  }

  function renderTab(tab: ProjectTabDefinition) {
    const Icon = tabIcons[tab.id];
    // Schema opens for reading and finds the draft of a branch by itself. Only a named draft is kept.
    const ownBranch = tab.id === 'schemas' ? branchOfDraft(draftId) : undefined;
    const workspaceId = ownBranch ? undefined : draftId;
    const tabBranch = branch ?? ownBranch;
    const selected =
      tab.id === activeTab || (tab.id === 'workspace-shell' && activeTab === 'workspaces');
    const href = tabHref(tab.id);
    const canPrefetch = !selected && !projectIdNavigation;
    const prefetchOnIntent =
      canPrefetch && (tab.id === 'workspace-shell' || tab.id === 'reviews' || tab.id === 'checks');
    const prefetch =
      canPrefetch &&
      (tab.id === 'state' || tab.id === 'schemas' || (prefetchOnIntent && prefetchHref === href));
    const warmRoute = prefetchOnIntent ? () => setPrefetchHref(href) : undefined;
    return (
      <Link
        key={tab.id}
        href={href}
        draggable={false}
        prefetch={prefetch}
        onMouseEnter={warmRoute}
        onFocus={warmRoute}
        onNavigate={() => {
          if (selected) return;
          beginNavigationTiming(tab.id);
          if (tab.id === 'settings') onSettingsNavigate();
          if (tab.id === 'schemas')
            prefetchSchema?.(
              tabBranch ?? (workspaceId || projectIdNavigation ? null : 'main'),
              workspaceId
            );
          if (tab.id === 'reviews' && projectId) prefetchProjectReviews(projectId);
          if (tab.id === 'checks' && projectId) prefetchProjectCheckList(projectId);
        }}
        scroll={false}
        className={tab.id === 'settings' ? `${styles.tab} ${styles.settings}` : styles.tab}
        aria-label={
          tab.id === 'reviews' && waiting ? `${tab.label}, ${waiting} waiting` : tab.label
        }
        aria-current={selected ? 'page' : undefined}
      >
        <Icon aria-hidden="true" />
        <span>{tab.label}</span>
        {tab.id === 'reviews' && !!waiting && (
          <span className={styles.count} aria-hidden="true">
            {waiting}
          </span>
        )}
        <NavigationFeedback />
      </Link>
    );
  }

  const phases = [
    { label: 'Explore', tabs: ['state'] },
    { label: 'Edit', tabs: ['workspace-shell', 'schemas'] },
    { label: 'Review', tabs: ['checks', 'reviews'] },
  ];
  return (
    <nav className={styles.projectNav} aria-label="Project views">
      <div className={styles.tabs}>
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
              {PROJECT_TABS.filter(
                (tab) => !phases.some((phase) => phase.tabs.includes(tab.id))
              ).map(renderTab)}
            </fieldset>
          </>
        ) : (
          PROJECT_TABS.map(renderTab)
        )}
      </div>
      {projectId && (
        <button
          type="button"
          className={`${styles.tab} ${styles.search}`}
          aria-label="Search this project"
          aria-keyshortcuts="/"
          title="Search this project ( / )"
          onClick={() => setSearching(true)}
        >
          <Search aria-hidden="true" />
          <span>Search</span>
        </button>
      )}
      {renderTab(PROJECT_SETTINGS)}
      {searching && projectId && (
        <ProjectSearch
          projectId={projectId}
          repositoryPath={repoPath}
          branch={branch ?? 'main'}
          pages={[
            ...PROJECT_TABS.map(({ id, label }) => ({ id, label, href: tabHref(id) })),
            {
              id: 'history' as const,
              label: getProjectTabLabel('history'),
              href: getProjectIdHistoryPath(projectId, { repositoryPath: repoPath, branch }),
            },
            { ...PROJECT_SETTINGS, href: settingsHref },
          ]}
          onClose={() => setSearching(false)}
        />
      )}
    </nav>
  );
}
