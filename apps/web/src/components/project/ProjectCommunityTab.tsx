'use client';

import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { PageTitle } from '@/components/page/PageLayout';
import { collaborators } from '@/domain/project/community';
import { getCanonicalRepositoryPath, getProjectIdRepoPath } from '@/domain/project/repoPath';
import { useProjectCollaboration } from '@/hooks/accounts/useProjectCollaboration';
import { useProjectNamespaceMembers } from '@/hooks/accounts/useProjectNamespaceMembers';
import { rememberRepositorySettingsReturn } from '@/utils/repositorySettingsReturn';
import { CollaboratorList } from './CollaboratorList';
import styles from './ProjectCommunityTab.module.css';

interface ProjectCommunityTabProps {
  projectId: string;
  namespaceId?: string | null;
}

export function ProjectCommunityTab({
  projectId,
  namespaceId: resolvedNamespaceId,
}: ProjectCommunityTabProps) {
  const pathname = usePathname();
  const { guestsQuery, canManageGuests } = useProjectCollaboration(projectId, {
    includeInvitations: false,
    guestsStaleTime: 0,
  });
  const guests =
    !guestsQuery.error && guestsQuery.data?.project_id === projectId ? guestsQuery.data : null;
  const confirmedNamespaceId = guests?.namespace_id;
  const namespaceId =
    confirmedNamespaceId ?? (guestsQuery.error ? null : (resolvedNamespaceId ?? null));
  const { members, loading: membersLoading } = useProjectNamespaceMembers(namespaceId);
  const membersFailed = Boolean(confirmedNamespaceId && !membersLoading && !members);
  const people = collaborators(
    confirmedNamespaceId ? (members ?? []) : [],
    guests?.guests.filter((guest) => guest.project_id === projectId) ?? []
  );
  const projectPath = getCanonicalRepositoryPath(pathname) ?? getProjectIdRepoPath(projectId);
  const settingsPath = `${projectPath}/settings`;
  return (
    <section className={styles.page}>
      <PageTitle title="Community" />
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
    </section>
  );
}
