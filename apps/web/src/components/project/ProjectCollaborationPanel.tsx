'use client';

import type { ProjectGrant, ProjectGrantRole } from '@t3x-dev/api-client';
import { ArrowUpRight, UserRoundCog } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import linkStyles from '@/components/settings/SettingsLink.module.css';
import { Button } from '@/components/ui/button';
import { formatUserFacingError } from '@/domain/format/errors';
import { collaborators } from '@/domain/project/community';
import { useActorProfiles } from '@/hooks/accounts/useActorLabel';
import { useProjectCollaboration } from '@/hooks/accounts/useProjectCollaboration';
import { useProjectNamespaceMembers } from '@/hooks/accounts/useProjectNamespaceMembers';
import { withReturnTo } from '@/utils/navigationReturn';
import { leaveRepositorySettings } from '@/utils/repositorySettingsReturn';
import { CollaboratorIdentity } from './CollaboratorIdentity';
import styles from './ProjectCollaborationPanel.module.css';
import {
  ProjectGuestRoleSelect,
  ProjectInvitationDialog,
} from './settings/ProjectInvitationDialog';
import { SettingsSection } from './settings/SettingsSection';

const expiryDate = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});
function Expiry({ at }: { at: string }) {
  return (
    <time dateTime={at} title={new Date(at).toLocaleString()}>
      {expiryDate.format(new Date(at))}
    </time>
  );
}

function isForbidden(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === 'object' &&
      ((error as { status?: unknown }).status === 403 ||
        (error as { code?: unknown }).code === 'FORBIDDEN')
  );
}

type Feedback = { text: string; error?: boolean };
function Result({ value }: { value: Feedback | null }) {
  if (!value) return null;
  return value.error ? (
    <p role="alert" className={styles.error}>
      {value.text}
    </p>
  ) : (
    <output className={styles.success}>{value.text}</output>
  );
}

interface AccessProps {
  projectId: string;
  namespaceId?: string | null;
  returnTo?: string;
}

export function ProjectCollaborationPanel({ projectId, namespaceId, returnTo }: AccessProps) {
  const {
    guestsQuery,
    invitationsQuery,
    canManageGuests,
    updateGuestRole,
    revokeGuest,
    createInvitation,
    searchUsers,
    revokeInvitation,
  } = useProjectCollaboration(projectId, { guestsStaleTime: 0 });
  const [busyGuest, setBusyGuest] = useState<string | null>(null);
  const [busyInvite, setBusyInvite] = useState<string | null>(null);
  const [guestFeedback, setGuestFeedback] = useState<(Feedback & { grantId?: string }) | null>(
    null
  );
  const [invited, setInvited] = useState(new Map<string, string>());
  const [invitationFeedback, setInvitationFeedback] = useState<Feedback | null>(null);
  const scope = guestsQuery.data;
  const verified =
    !guestsQuery.error &&
    scope?.project_id === projectId &&
    (!namespaceId || namespaceId === scope.namespace_id);
  const canManage = verified && canManageGuests;
  const confirmedId = canManage ? scope.namespace_id : null;
  const { members, loading: membersLoading, namespace } = useProjectNamespaceMembers(confirmedId);

  const direct = canManage
    ? scope.guests.filter((g) => g.project_id === projectId && g.status === 'active')
    : [];
  const people = collaborators(members ?? [], direct);
  const invitationList = invitationsQuery.data;
  const pending =
    canManage &&
    !invitationsQuery.error &&
    invitationList?.project_id === projectId &&
    invitationList.namespace_id === confirmedId &&
    invitationList.authorized_actions.includes('project:guests:manage')
      ? invitationList.invitations.filter(
          (item) =>
            item.status === 'pending' &&
            item.target.project_id === projectId &&
            item.target.namespace_id === confirmedId
        )
      : null;
  const profiles = useActorProfiles(
    pending?.flatMap(({ recipient }) =>
      recipient.user_id && !recipient.email && !invited.has(recipient.user_id)
        ? ['user:' + recipient.user_id]
        : []
    ) ?? []
  );
  function recipientName({ email, user_id: id }: { email: string | null; user_id: string | null }) {
    if (email) return email;
    if (!id) return 'Unknown recipient';
    const profile = profiles?.find((user) => user.user_id === id);
    return (
      invited.get(id) ??
      (profile?.username ? '@' + profile.username : profile?.display_name || 'User ID · ' + id)
    );
  }
  if (isForbidden(guestsQuery.error)) return null;
  const membersHref =
    members && namespace && returnTo
      ? withReturnTo(`/settings/members?namespace=${encodeURIComponent(namespace)}`, returnTo)
      : null;

  async function changeRole(guest: ProjectGrant, name: string, role: ProjectGrantRole) {
    if (!canManage || busyGuest || role === guest.role) return;
    setBusyGuest(guest.grant_id);
    setInvitationFeedback(null);
    setGuestFeedback(null);
    try {
      await updateGuestRole(guest, role);
      setGuestFeedback({
        grantId: guest.grant_id,
        text: `Project guest role for ${name} updated to ${role}.`,
      });
    } catch (error) {
      setGuestFeedback({
        error: true,
        grantId: guest.grant_id,
        text: `Role change not confirmed. ${formatUserFacingError(error, 'Reload current roles before trying again.')}`,
      });
    } finally {
      setBusyGuest(null);
    }
  }
  async function remove(guest: ProjectGrant, name: string) {
    if (
      !canManage ||
      busyGuest ||
      !window.confirm(
        `Remove the project guest role for ${name}? This does not change namespace membership.`
      )
    )
      return;
    setBusyGuest(guest.grant_id);
    setInvitationFeedback(null);
    setGuestFeedback(null);
    try {
      await revokeGuest(guest.grant_id);
      setGuestFeedback({
        text: `Project guest role removed for ${name}. Namespace membership is unchanged.`,
      });
    } catch (error) {
      setGuestFeedback({
        error: true,
        grantId: guest.grant_id,
        text: `Removal not confirmed. ${formatUserFacingError(error, 'Reload current roles before trying again.')}`,
      });
    } finally {
      setBusyGuest(null);
    }
  }
  async function cancel(id: string, name: string) {
    if (
      !canManage ||
      busyInvite ||
      !window.confirm(`Revoke the pending project invitation for ${name}?`)
    )
      return;
    setBusyInvite(id);
    setGuestFeedback(null);
    setInvitationFeedback(null);
    try {
      await revokeInvitation(id);
      setInvitationFeedback({ text: `Invitation revoked for ${name}.` });
    } catch (error) {
      setInvitationFeedback({
        error: true,
        text: `${name} · ${formatUserFacingError(error, 'Failed to revoke the invitation.')}`,
      });
    } finally {
      setBusyInvite(null);
    }
  }
  const busy = Boolean(busyGuest) || guestsQuery.isLoading;
  return (
    <SettingsSection
      id="access"
      title="Project access"
      icon={UserRoundCog}
      description="Project guest role changes save immediately. Namespace roles are managed separately."
      action={
        canManage && (
          <ProjectInvitationDialog
            createInvitation={createInvitation}
            searchUsers={searchUsers}
            onStart={() => {
              setGuestFeedback(null);
              setInvitationFeedback(null);
            }}
            onInvited={(id, name, role) => {
              setInvited((prev) => new Map(prev).set(id, name));
              setInvitationFeedback({ text: `Invitation sent to ${name} for the ${role} role.` });
            }}
          />
        )
      }
    >
      {guestsQuery.isLoading && !scope ? (
        <output className={styles.hint}>Checking project access…</output>
      ) : !verified ? (
        <div className={styles.warning}>
          <p role="alert">
            {guestsQuery.error
              ? formatUserFacingError(guestsQuery.error, 'Failed to load project guests.')
              : 'Project access could not be verified.'}
          </p>
          <Button type="button" size="sm" variant="outline" onClick={guestsQuery.refetch}>
            Retry
          </Button>
        </div>
      ) : !canManage ? (
        <p className={styles.hint}>
          Only project administrators can view and manage project guests.
        </p>
      ) : (
        <>
          <div className={styles.heading}>
            <h3>Collaborators</h3>
            {membersHref && (
              <Link
                className={linkStyles.link}
                href={membersHref}
                onNavigate={() => leaveRepositorySettings(projectId, membersHref)}
              >
                Namespace members <ArrowUpRight size={14} aria-hidden="true" />
              </Link>
            )}
          </div>
          {membersLoading && !members ? (
            <output className={styles.hint}>Loading namespace roles…</output>
          ) : (
            !members && (
              <p role="alert" className={styles.hint}>
                Namespace roles unavailable. Only project guests are shown.
              </p>
            )
          )}
          {people.size > 0 ? (
            <div className={styles.scroll}>
              <table className={styles.people} aria-label="Project access by collaborator">
                <thead>
                  <tr>
                    <th scope="col">Collaborator</th>
                    <th scope="col">Namespace role</th>
                    <th scope="col">Project guest role</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from(people, ([key, person]) => {
                    const guest = person.guest;
                    const identity =
                      person.duplicateName && person.name !== person.principal.principal_id
                        ? `${person.name} (${person.principal.principal_id})`
                        : person.name;
                    return (
                      <tr key={key}>
                        <th scope="row">
                          <CollaboratorIdentity person={person} projectId={projectId} />
                          {guest && guestFeedback?.grantId === guest.grant_id && (
                            <>
                              <Result value={guestFeedback} />
                              {guestFeedback.error && (
                                <Button
                                  type="button"
                                  disabled={busy}
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setGuestFeedback(null);
                                    guestsQuery.refetch();
                                  }}
                                >
                                  Reload roles
                                </Button>
                              )}
                            </>
                          )}
                        </th>
                        <td>
                          {members
                            ? (person.namespaceRole ?? '—')
                            : membersLoading
                              ? '…'
                              : 'Unavailable'}
                        </td>
                        <td>
                          {guest ? (
                            <>
                              <ProjectGuestRoleSelect
                                label={`Project guest role for ${identity}`}
                                disabled={busy}
                                value={guest.role}
                                onChange={(role) => void changeRole(guest, identity, role)}
                              />
                              {guest.expires_at && (
                                <small>
                                  Expires <Expiry at={guest.expires_at} />
                                </small>
                              )}
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td>
                          {guest ? (
                            <Button
                              className={styles.remove}
                              type="button"
                              size="sm"
                              disabled={busy}
                              aria-label={`Remove guest role for ${identity}`}
                              variant="outline"
                              onClick={() => void remove(guest, identity)}
                            >
                              {busyGuest === guest.grant_id ? 'Updating…' : 'Remove guest role'}
                            </Button>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            !membersLoading && <p className={styles.hint}>No project-only guests.</p>
          )}
          {!guestFeedback?.grantId && <Result value={guestFeedback} />}
          <div className={styles.heading}>
            <h3>Pending invitations</h3>
          </div>
          <Result value={invitationFeedback} />
          {invitationsQuery.isLoading && !pending ? (
            <output className={styles.hint}>Loading invitations…</output>
          ) : !pending ? (
            <p role="alert" className={styles.error}>
              {invitationsQuery.error
                ? formatUserFacingError(
                    invitationsQuery.error,
                    'Failed to load project invitations.'
                  )
                : 'Project invitations could not be verified.'}
            </p>
          ) : !pending.length ? (
            <p className={styles.hint}>No pending invitations.</p>
          ) : (
            <div className={styles.scroll}>
              <table className={styles.people} aria-label="Pending project invitations">
                <thead>
                  <tr>
                    <th scope="col">Recipient</th>
                    <th scope="col">Expires</th>
                    <th scope="col">Project guest role</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pending.map((invitation) => {
                    const identity = recipientName(invitation.recipient);
                    return (
                      <tr key={invitation.invitation_id}>
                        <th scope="row">{identity}</th>
                        <td>
                          <Expiry at={invitation.expires_at} />
                        </td>
                        <td>{invitation.role}</td>
                        <td>
                          <Button
                            className={styles.remove}
                            size="sm"
                            variant="outline"
                            type="button"
                            aria-label={`Revoke invitation for ${identity}`}
                            disabled={!!busyInvite || invitationsQuery.isLoading}
                            onClick={() => void cancel(invitation.invitation_id, identity)}
                          >
                            {busyInvite === invitation.invitation_id
                              ? 'Revoking…'
                              : 'Revoke invitation'}
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </SettingsSection>
  );
}
