'use client';

import Link from 'next/link';
import { useState } from 'react';
import styles from '@/components/layout/AppHeader.module.css';
import { NavigationFeedback } from '@/components/layout/NavigationFeedback';
import { branchOfDraft } from '@/domain/workspaces/navigation';
import { prefetchProjectCheckList } from '@/hooks/projects/useProjectChecks';
import { prefetchProjectReviews, useWaitingReviewCount } from '@/hooks/projects/useProjectReviews';
import { useSettingsStore } from '@/store/settingsStore';
import { beginNavigationTiming } from '@/utils/navigationTiming';
import { tabIcons } from './projectTabIcons';
import {
  PROJECT_SETTINGS,
  PROJECT_TABS,
  type ProjectTabDefinition,
  type ProjectTabId,
  projectTabHref,
} from './projectTabModel';
import { usePrefetchRepositorySchema } from './RepositoryRouteContext';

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

  function renderTab(tab: ProjectTabDefinition) {
    const Icon = tabIcons[tab.id];
    // Schema opens for reading and finds the draft of a branch by itself. Only a named draft is kept.
    const ownBranch = tab.id === 'schemas' ? branchOfDraft(draftId) : undefined;
    const workspaceId = ownBranch ? undefined : draftId;
    const tabBranch = branch ?? ownBranch;
    const selected =
      tab.id === activeTab || (tab.id === 'workspace-shell' && activeTab === 'workspaces');
    const href = projectTabHref(tab.id, {
      repoPath,
      settingsHref,
      projectIdNavigation,
      branch: tabBranch,
      workspaceId,
    });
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
      {renderTab(PROJECT_SETTINGS)}
    </nav>
  );
}
