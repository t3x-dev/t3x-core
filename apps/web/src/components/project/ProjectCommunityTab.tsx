'use client';

import { ArrowRight, Users } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { getCanonicalRepositoryPath, getProjectIdRepoPath } from '@/domain/project/repoPath';
import { useNamespaceCollaboration } from '@/hooks/accounts/useNamespaceCollaboration';
import { useProjectCollaboration } from '@/hooks/accounts/useProjectCollaboration';
import { rememberRepositorySettingsReturn } from '@/utils/repositorySettingsReturn';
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
  });
  const guests = guestsQuery.error ? null : guestsQuery.data;
  const confirmedNamespaceId = guests?.namespace_id;
  const namespaceId =
    confirmedNamespaceId ?? (guestsQuery.error ? null : (resolvedNamespaceId ?? null));
  const { membersQuery } = useNamespaceCollaboration({
    namespaceId,
    canReadMembers: !!namespaceId,
    canManageInvitations: false,
  });
  const collaborators = new Map<string, { name: string; scopes: string[] }>();
  // Wait for the project response to confirm the namespace before showing members.
  const members =
    confirmedNamespaceId && !membersQuery.error ? (membersQuery.data?.members ?? []) : [];
  for (const member of members) {
    if (member.status !== 'active') continue;
    collaborators.set(`${member.principal.kind}:${member.principal.principal_id}`, {
      name: member.principal.display_name ?? member.principal.principal_id,
      scopes: [`Namespace · ${member.role}`],
    });
  }
  for (const guest of guests?.guests ?? []) {
    if (guest.status !== 'active') continue;
    const key = `${guest.principal.kind}:${guest.principal.principal_id}`;
    const existing = collaborators.get(key);
    if (existing) existing.scopes.push(`Project guest · ${guest.role}`);
    else
      collaborators.set(key, {
        name: guest.principal.display_name ?? guest.principal.principal_id,
        scopes: [`Project guest · ${guest.role}`],
      });
  }
  const projectPath = getCanonicalRepositoryPath(pathname) ?? getProjectIdRepoPath(projectId);
  const settingsPath = `${projectPath}/settings`;
  return (
    <section className={styles.page}>
      <h2>Community</h2>
      <section aria-labelledby="community-collaborators-title" className={styles.collaborators}>
        <div className={styles.headingRow}>
          <h3 id="community-collaborators-title">Collaborators</h3>
          {canManageGuests && !guestsQuery.error ? (
            <Link
              className={styles.openObject}
              href={`${settingsPath}#access`}
              onNavigate={() => rememberRepositorySettingsReturn(projectId, settingsPath)}
            >
              Manage access <ArrowRight aria-hidden="true" />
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
        collaborators.size === 0 &&
        !guestsQuery.error &&
        !membersQuery.error ? (
          <p className={styles.message}>No collaborators visible.</p>
        ) : null}
        {collaborators.size > 0 ? (
          <ul className={styles.collaboratorList}>
            {[...collaborators.entries()].map(([id, person]) => (
              <li className={styles.collaboratorRow} key={id}>
                <Users aria-hidden="true" />
                <div className={styles.objectCopy}>
                  <strong>{person.name}</strong>
                  <div className={styles.scopes}>
                    {person.scopes.map((scope) => (
                      <span key={scope}>{scope}</span>
                    ))}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </section>
  );
}
