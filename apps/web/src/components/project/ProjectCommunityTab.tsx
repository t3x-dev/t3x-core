'use client';

import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { IssueList } from '@/components/issues/IssueList';
import { NewIssue } from '@/components/issues/NewIssue';
import { PageTitle } from '@/components/page/PageLayout';
import { Button } from '@/components/ui/button';
import { collaborators } from '@/domain/project/community';
import { newIssueHref } from '@/domain/project/issues';
import { getCanonicalRepositoryPath, getProjectIdRepoPath } from '@/domain/project/repoPath';
import { useProjectCollaboration } from '@/hooks/accounts/useProjectCollaboration';
import { useProjectNamespaceMembers } from '@/hooks/accounts/useProjectNamespaceMembers';
import { rememberRepositorySettingsReturn } from '@/utils/repositorySettingsReturn';
import { CollaboratorList } from './CollaboratorList';
import { Contributors } from './Contributors';
import styles from './ProjectCommunityTab.module.css';

interface ProjectCommunityTabProps {
  projectId: string;
  namespaceId?: string | null;
  /** Only these people may read who was invited. The others see who worked on the project. */
  canManagePeople?: boolean;
}

export function ProjectCommunityTab({
  projectId,
  namespaceId: resolvedNamespaceId,
  canManagePeople = true,
}: ProjectCommunityTabProps) {
  const pathname = usePathname();
  const repositoryPath = getCanonicalRepositoryPath(pathname);
  const raising = useSearchParams().has('new');
  const { guestsQuery, canManageGuests } = useProjectCollaboration(projectId, {
    includeInvitations: false,
    guestsStaleTime: 0,
    enabled: canManagePeople,
  });
  const guests =
    !guestsQuery.error && guestsQuery.data?.project_id === projectId ? guestsQuery.data : null;
  const confirmedNamespaceId = guests?.namespace_id;
  const namespaceId =
    confirmedNamespaceId ??
    (guestsQuery.error || !canManagePeople ? null : (resolvedNamespaceId ?? null));
  const { members, loading: membersLoading } = useProjectNamespaceMembers(namespaceId);
  const membersFailed = Boolean(confirmedNamespaceId && !membersLoading && !members);
  const people = collaborators(
    confirmedNamespaceId ? (members ?? []) : [],
    guests?.guests.filter((guest) => guest.project_id === projectId) ?? []
  );
  const projectPath = repositoryPath ?? getProjectIdRepoPath(projectId);
  const settingsPath = `${projectPath}/settings`;
  if (repositoryPath && raising)
    return (
      <section className={styles.page}>
        <PageTitle title="New issue" />
        <NewIssue projectId={projectId} repositoryPath={repositoryPath} />
      </section>
    );
  return (
    <section className={styles.page}>
      <PageTitle
        title="Community"
        action={
          repositoryPath && (
            <Button asChild size="sm">
              <Link href={newIssueHref(repositoryPath)}>New issue</Link>
            </Button>
          )
        }
      />
      {repositoryPath && <IssueList projectId={projectId} repositoryPath={repositoryPath} />}
      {!canManagePeople ? (
        <Contributors projectId={projectId} pathname={pathname} />
      ) : (
        <section aria-labelledby="community-collaborators-title" className={styles.collaborators}>
          <div className={styles.headingRow}>
            <h3 id="community-collaborators-title">Collaborators</h3>
            {canManageGuests && guests ? (
              <Link
                className={styles.openObject}
                href={`${settingsPath}#access`}
                onNavigate={() => rememberRepositorySettingsReturn(projectId, settingsPath)}
              >
                {people.size > 0 ? 'Manage project access' : 'Invite someone'}{' '}
                <ArrowRight aria-hidden="true" />
              </Link>
            ) : null}
          </div>
          {guestsQuery.error ? (
            <p className={styles.message} role="alert">
              The people in this project did not load. You may not have access.
            </p>
          ) : null}
          {membersFailed ? (
            <p className={styles.message} role="alert">
              The organization's people did not load. Only project guests are shown.
            </p>
          ) : null}
          {guestsQuery.isLoading || membersLoading ? (
            <output className={styles.message}>
              {guestsQuery.isLoading ? 'Loading collaborators…' : 'Loading namespace members…'}
            </output>
          ) : null}
          {!guestsQuery.isLoading &&
          !membersLoading &&
          people.size === 0 &&
          !guestsQuery.error &&
          !membersFailed ? (
            <p className={styles.message}>
              {canManageGuests ? 'Only you are here. Invite someone.' : 'No one else is here yet.'}
            </p>
          ) : null}
          {people.size > 0 && (
            <CollaboratorList
              people={people}
              projectId={projectId}
              pathname={pathname}
              membersPending={membersLoading}
              membersFailed={membersFailed}
            />
          )}
        </section>
      )}
    </section>
  );
}
