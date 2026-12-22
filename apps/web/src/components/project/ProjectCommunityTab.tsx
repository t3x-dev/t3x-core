'use client';

import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { collaborators } from '@/domain/project/community';
import { getCanonicalRepositoryPath, getProjectIdRepoPath } from '@/domain/project/repoPath';
import { useNamespaceCollaboration } from '@/hooks/accounts/useNamespaceCollaboration';
import { useProjectCollaboration } from '@/hooks/accounts/useProjectCollaboration';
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
  const { membersQuery } = useNamespaceCollaboration({
    namespaceId,
    canReadMembers: !!namespaceId,
    canManageInvitations: false,
    membersStaleTime: 0,
  });
  // Only join an independently loaded namespace to a confirmed project.
  const members =
    confirmedNamespaceId &&
    !membersQuery.error &&
    membersQuery.data?.namespace_id === confirmedNamespaceId
      ? membersQuery.data.members
      : [];
  const people = collaborators(members, guests?.guests ?? []);
  const projectPath = getCanonicalRepositoryPath(pathname) ?? getProjectIdRepoPath(projectId);
  const settingsPath = `${projectPath}/settings`;
  return (
    <section className={styles.page}>
      <h2>Community</h2>
      <section aria-labelledby="community-collaborators-title" className={styles.collaborators}>
        <div className={styles.headingRow}>
          <h3 id="community-collaborators-title">Collaborators</h3>
          {canManageGuests && guests ? (
            <Link
              className={styles.openObject}
              href={`${settingsPath}#access`}
              onNavigate={() => rememberRepositorySettingsReturn(projectId, settingsPath)}
            >
              Manage project access <ArrowRight aria-hidden="true" />
            </Link>
          ) : null}
        </div>
        {guestsQuery.error ? (
          <p className={styles.message} role="alert">
            Project collaborators unavailable or access denied.
          </p>
        ) : null}
        {confirmedNamespaceId && membersQuery.error ? (
          <p className={styles.message} role="alert">
            Namespace members unavailable or access denied. Only project guests are shown.
          </p>
        ) : null}
        {guestsQuery.isLoading || membersQuery.isLoading ? (
          <output className={styles.message}>
            {guestsQuery.isLoading ? 'Loading collaborators…' : 'Loading namespace members…'}
          </output>
        ) : null}
        {!guestsQuery.isLoading &&
        !membersQuery.isLoading &&
        people.size === 0 &&
        !guestsQuery.error &&
        !membersQuery.error ? (
          <p className={styles.message}>No collaborators visible.</p>
        ) : null}
        {people.size > 0 && (
          <CollaboratorList
            people={people}
            projectId={projectId}
            pathname={pathname}
            membersPending={membersQuery.isLoading}
            membersFailed={!!membersQuery.error}
          />
        )}
      </section>
    </section>
  );
}
