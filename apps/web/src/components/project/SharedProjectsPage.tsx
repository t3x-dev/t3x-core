'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { AppHeader } from '@/components/layout/AppHeader';
import { AppHeaderControls, appHomeHref } from '@/components/layout/AppHeaderControls';
import { ItemList, PageTitle } from '@/components/page/PageLayout';
import { Button } from '@/components/ui/button';
import { useProjects } from '@/hooks/projects/useProjects';
import { useDocumentTitle } from '@/hooks/shared/useDocumentTitle';
import { useSessionUserId } from '@/hooks/shared/useSession';
import { apiProjectToSummary } from '@/store/projectStore';
import palette from '@/styles/management-palette.module.css';
import { cn } from '@/utils/cn';
import { recordRecentProjectOpen } from '@/utils/recentProjects';
import { NamespaceLink } from './NamespaceHeader';
import styles from './ProjectDirectoryPage.module.css';
import management from './RepositoryManagement.module.css';
import { RepositoryRow } from './RepositoryRow';

/** The page of another person or team: their projects that the reader can open. */
export function SharedProjectsPage({ owner }: { owner: string }) {
  const { projects, loading, error, hasMore, loadMore, refresh } = useProjects(
    100,
    undefined,
    'on-demand',
    { directoryUserId: useSessionUserId() ?? undefined, sort: 'updated' }
  );
  useDocumentTitle(`${owner} · T3X`);
  // The list holds the projects of everybody, so read on until all of this owner's are found.
  useEffect(() => {
    if (hasMore && !loading && !error) void loadMore();
  }, [hasMore, loading, error, loadMore]);
  const shared = projects.filter((project) => project.namespace === owner);
  return (
    <div className={cn(palette.scope, management.shell)}>
      <AppHeader
        homeHref={appHomeHref()}
        context={<NamespaceLink owner={owner} />}
        end={<AppHeaderControls />}
      />
      <div data-page-scroll className={management.content}>
        <main data-page-frame="directory" className={cn(management.scope, styles.page)}>
          <PageTitle title={owner} />
          {shared.length > 0 ? (
            <ItemList
              label={`Projects of ${owner}`}
              columns={['Repository', 'Last change', 'Visibility', 'Status', 'Updated']}
            >
              {shared.map((project) => {
                const summary = apiProjectToSummary(project);
                return (
                  <RepositoryRow
                    key={summary.id}
                    project={summary}
                    query=""
                    onOpen={() => recordRecentProjectOpen(summary.id)}
                  />
                );
              })}
            </ItemList>
          ) : (
            <div className={styles.empty} role={error ? 'alert' : undefined}>
              {error ? (
                <>
                  <h2>Couldn&apos;t load the projects</h2>
                  <Button variant="outline" onClick={() => void refresh()}>
                    Retry
                  </Button>
                </>
              ) : loading || hasMore ? (
                'Loading projects…'
              ) : (
                <>
                  <h2>Nothing here is shared with you</h2>
                  <Button asChild variant="outline">
                    <Link href="/">Back to your repositories</Link>
                  </Button>
                </>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
