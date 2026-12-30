'use client';

import { UsersRound } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { type ReactNode, useEffect } from 'react';
import { ErrorMessage, LoadingSpinner } from '@/components/layout/ApiStatus';
import { AppHeader } from '@/components/layout/AppHeader';
import headerStyles from '@/components/layout/AppHeader.module.css';
import {
  AppHeaderControls,
  appHomeHref,
  GuestHeaderControls,
} from '@/components/layout/AppHeaderControls';
import { NavigationFeedback } from '@/components/layout/NavigationFeedback';
import { accountAccessHref } from '@/domain/authCallback';
import type { ExploreViewer } from '@/domain/exploreViewer';
import { publicRepositoryRoute } from '@/domain/project/publicRepository';
import { usePublicReading } from '@/hooks/explore/useExploreData';
import { useExploreSession } from '@/hooks/explore/useExploreSession';
import styles from './PublicRepositoryPage.module.css';
import { PublicRepositoryViews, TABS } from './PublicRepositoryViews';
import { tabIcons } from './projectTabIcons';
import { RepositoryMark } from './RepositoryIdentity';
import { UseThis } from './UseThis';

const GUEST = { viewer: 'guest' } as const;

/** Someone who signs in elsewhere gets their own access on this page, without leaving it. */
function useSignedInElsewhere(viewer: ExploreViewer) {
  const router = useRouter();
  const session = useExploreSession(GUEST);
  const signedIn = viewer === 'guest' && session.viewer === 'member';
  useEffect(() => {
    if (signedIn) router.refresh();
  }, [signedIn, router]);
}

/** One public project, for people who do not have access to all of it. */
export function PublicRepositoryPage({
  viewer,
  unavailable,
}: {
  viewer: ExploreViewer;
  /** Shown when the project is not public, exactly as when it does not exist. */
  unavailable: ReactNode;
}) {
  const pathname = usePathname();
  const route = publicRepositoryRoute(pathname, useSearchParams().toString());
  return route ? (
    <PublicRepositoryContent {...route} viewer={viewer} unavailable={unavailable} />
  ) : (
    unavailable
  );
}

function PublicRepositoryContent({
  owner,
  name,
  view,
  viewer,
  unavailable,
}: NonNullable<ReturnType<typeof publicRepositoryRoute>> & {
  viewer: ExploreViewer;
  unavailable: ReactNode;
}) {
  const router = useRouter();
  useSignedInElsewhere(viewer);
  const { data, error, notFound, loading, retry } = usePublicReading(
    owner,
    name,
    viewer + '/' + view
  );
  const suffix = TABS.find((tab) => tab.view === view)?.suffix ?? '';
  const path = data?.project.path;
  // A renamed project keeps answering at its old address, and moves on to its own.
  const moved = path && path.toLowerCase() !== `/${owner}/${name}`.toLowerCase();
  useEffect(() => {
    if (moved) router.replace(`${path}${suffix}`);
  }, [moved, path, suffix, router]);
  useEffect(() => {
    if (!data) return;
    const previous = document.title;
    const title = `${data.project.namespace}/${data.project.name} · T3X`;
    document.title = title;
    return () => {
      if (document.title === title) document.title = previous;
    };
  }, [data]);
  if (notFound) return unavailable;
  const base = path ?? `/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  return (
    <div className={styles.shell}>
      <AppHeader
        homeHref={viewer === 'guest' ? '/explore' : appHomeHref()}
        context={
          <>
            <span className={headerStyles.owner}>
              <UsersRound aria-hidden="true" />
              <span>{data?.project.namespace ?? owner}</span>
            </span>
            <span className={headerStyles.separator} aria-hidden="true">
              /
            </span>
            <Link href={base} draggable={false} className={headerStyles.repository}>
              <RepositoryMark
                icon={data?.project.icon}
                name={data?.project.name ?? name}
                className={headerStyles.repositoryMark}
              />
              <h1>{data?.project.name ?? name}</h1>
            </Link>
            <span className={headerStyles.contextBadge}>Public</span>
          </>
        }
        end={
          <>
            {data?.values && data.use && (
              <UseThis
                key={data.project.projectId}
                source={data.use}
                title={data.use.kind === 'template' ? data.use.title : data.project.name}
                signInHref={
                  viewer === 'guest' ? accountAccessHref('login', `${base}${suffix}`) : undefined
                }
              />
            )}
            {viewer === 'guest' ? (
              <GuestHeaderControls callbackUrl={`${base}${suffix}`} />
            ) : (
              <AppHeaderControls />
            )}
          </>
        }
        secondaryNavigation={
          data?.values && (
            <nav className={headerStyles.tabs} aria-label="Project views">
              {TABS.map((tab) => {
                const Icon = tabIcons[tab.view];
                return (
                  <Link
                    key={tab.view}
                    href={`${base}${tab.suffix}`}
                    draggable={false}
                    prefetch={false}
                    scroll={false}
                    className={headerStyles.tab}
                    aria-current={tab.view === view ? 'page' : undefined}
                  >
                    <Icon aria-hidden="true" />
                    {tab.label}
                    <NavigationFeedback />
                  </Link>
                );
              })}
            </nav>
          )
        }
      />
      {error ? (
        <ErrorMessage error={new Error(error)} onRetry={retry} />
      ) : loading || !data || moved ? (
        <LoadingSpinner message="Loading project…" />
      ) : (
        <PublicRepositoryViews data={data} view={view} />
      )}
    </div>
  );
}
