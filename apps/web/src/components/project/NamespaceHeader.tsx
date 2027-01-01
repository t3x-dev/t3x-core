'use client';

import { Building2, CircleUserRound, FolderGit2, Settings, UsersRound } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { AppHeader } from '@/components/layout/AppHeader';
import styles from '@/components/layout/AppHeader.module.css';
import { AppHeaderControls, appHomeHref } from '@/components/layout/AppHeaderControls';
import { NavigationFeedback } from '@/components/layout/NavigationFeedback';
import { prefetchRepositoryDirectoryPage } from '@/hooks/projects/repositoryDirectory';
import { beginNavigationTiming } from '@/utils/navigationTiming';

type NamespaceKind = 'Personal' | 'Organization' | 'Account';

function namespaceHref(owner?: string) {
  return owner ? `/${encodeURIComponent(owner)}` : '/';
}

export function NamespaceLink({
  owner,
  kind,
  withinRepository = false,
  foreign = false,
  href = namespaceHref(owner),
}: {
  owner?: string;
  kind?: NamespaceKind;
  withinRepository?: boolean;
  /** The account of somebody else, whose own list is closed to this person. */
  foreign?: boolean;
  href?: string;
}) {
  const OwnerIcon = !owner
    ? FolderGit2
    : kind === 'Organization'
      ? Building2
      : kind === 'Personal' || kind === 'Account'
        ? CircleUserRound
        : UsersRound;
  const prefetch =
    withinRepository && owner && !foreign
      ? () => prefetchRepositoryDirectoryPage(owner)
      : undefined;
  return (
    <Link
      className={withinRepository ? styles.owner : `${styles.owner} ${styles.currentContext}`}
      href={href}
      draggable={false}
      onPointerEnter={prefetch}
      onFocus={prefetch}
      onNavigate={
        prefetch
          ? () => {
              beginNavigationTiming('repositories');
              prefetch();
            }
          : undefined
      }
    >
      <OwnerIcon aria-hidden="true" />
      <span>{owner || 'Repositories'}</span>
    </Link>
  );
}

export function RepositoriesHeader() {
  return (
    <AppHeader
      homeHref={appHomeHref()}
      context={<NamespaceLink href="/repositories" />}
      end={<AppHeaderControls current="repositories" />}
    />
  );
}

export function NamespaceHeader({
  owner,
  kind,
  activeTab,
  settingsHref,
  action,
}: {
  owner?: string;
  kind?: NamespaceKind;
  activeTab: 'repositories' | 'settings';
  settingsHref: string;
  action?: ReactNode;
}) {
  const prefetch =
    activeTab !== 'repositories' && owner
      ? () => prefetchRepositoryDirectoryPage(owner)
      : undefined;
  return (
    <AppHeader
      homeHref={appHomeHref()}
      context={
        <>
          <NamespaceLink owner={owner} kind={kind} />
          {kind && <span className={styles.contextBadge}>{kind}</span>}
        </>
      }
      end={<AppHeaderControls action={action} />}
      secondaryNavigation={
        <nav className={styles.tabs} aria-label="Namespace navigation">
          <Link
            href={namespaceHref(owner)}
            draggable={false}
            scroll={false}
            className={styles.tab}
            aria-current={activeTab === 'repositories' ? 'page' : undefined}
            onPointerEnter={prefetch}
            onFocus={prefetch}
            onNavigate={
              activeTab !== 'repositories'
                ? () => {
                    beginNavigationTiming('repositories');
                    prefetch?.();
                  }
                : undefined
            }
          >
            <FolderGit2 aria-hidden="true" />
            Repositories
            <NavigationFeedback />
          </Link>
          <Link
            href={settingsHref}
            draggable={false}
            scroll={false}
            className={styles.tab}
            aria-current={activeTab === 'settings' ? 'page' : undefined}
          >
            <Settings aria-hidden="true" />
            Settings
            <NavigationFeedback />
          </Link>
        </nav>
      }
    />
  );
}
