'use client';

import type {
  NamespaceCollaborationInvitation,
  NamespaceMemberRole,
  NamespaceMembership,
} from '@t3x-dev/api-client';
import { useState } from 'react';
import { toast } from 'sonner';
import { AlertDialog } from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { buildInvitationUrl } from '@/domain/collaboration/invitationLink';
import { formatUserFacingError } from '@/domain/format/errors';
import { memberPhoto } from '@/domain/photo';
import { useNamespaceCollaboration } from '@/hooks/accounts/useNamespaceCollaboration';
import { copyText, useRowAction } from '@/hooks/settings/useRowAction';
import { useSettingsNamespace } from '@/hooks/settings/useSettingsNamespace';
import palette from '@/styles/management-palette.module.css';
import { AccountAvatar } from './AccountAvatar';
import { NamespaceSettingsRecovery } from './NamespaceSettingsRecovery';
import {
  RowButton,
  RowMenu,
  SettingsDialog,
  SettingsField,
  SettingsGroup,
  SettingsList,
  SettingsNote,
  SettingsRow,
  SettingsSelect,
} from './SettingsList';

const ROLES: readonly NamespaceMemberRole[] = ['admin', 'editor', 'viewer'];
/** A shorter list is quicker to read than to search. */
const SEARCH_FROM = 9;

const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const memberEmail = ({ principal }: NamespaceMembership) =>
  principal.kind === 'human' ? principal.email : null;
const memberName = (member: NamespaceMembership) =>
  member.principal.display_name ?? memberEmail(member) ?? member.principal.principal_id;
const invitedName = ({ recipient }: NamespaceCollaborationInvitation) =>
  recipient.email ?? recipient.user_id ?? 'Invited person';

export function MembersSettingsPanel() {
  const context = useSettingsNamespace();
  if (!context.account)
    return (
      <SettingsGroup title="Members" main>
        <NamespaceSettingsRecovery context={context} />
      </SettingsGroup>
    );
  return <Members key={context.account.namespace.namespace_id} account={context.account} />;
}

function Members({
  account,
}: {
  account: NonNullable<ReturnType<typeof useSettingsNamespace>['account']>;
}) {
  const can = (action: (typeof account.authorized_actions)[number]) =>
    account.authorized_actions.includes(action);
  const canRead = can('namespace:members:read');
  const canManage = can('namespace:members:manage');
  const canInvite = can('namespace:invitations:manage');
  const team = useNamespaceCollaboration({
    namespaceId: account.namespace.namespace_id,
    canReadMembers: canRead,
    canManageInvitations: canInvite,
  });
  const { busy, run } = useRowAction();
  const [search, setSearch] = useState('');
  const [inviting, setInviting] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<{
    title: string;
    confirm: string;
    remove: () => void;
  } | null>(null);

  const members = team.membersQuery.data?.members ?? [];
  const invitations = (team.invitationsQuery.data?.invitations ?? []).filter(
    ({ status }) => status === 'pending'
  );
  const query = search.trim().toLowerCase();
  const matches = (...words: (string | null)[]) => words.join(' ').toLowerCase().includes(query);
  const shownMembers = members.filter((member) =>
    matches(memberName(member), memberEmail(member), member.role)
  );
  const shownInvitations = invitations.filter((invitation) =>
    matches(invitedName(invitation), invitation.role)
  );
  const { error, isLoading, refetch } = team.membersQuery;

  return (
    <SettingsGroup
      title="Members"
      main
      action={
        <>
          {members.length + invitations.length >= SEARCH_FROM && (
            <Input
              type="search"
              aria-label="Search members"
              placeholder="Search members"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          )}
          {canInvite && (
            <RowButton variant="default" onClick={() => setInviting(true)}>
              Invite someone
            </RowButton>
          )}
        </>
      }
    >
      {link && (
        <SettingsNote>
          <span>Send this link to the person you invited. T3X shows it only now.</span>
          <RowButton onClick={() => void copyText(link, 'Invitation link copied')}>
            Copy link
          </RowButton>
          <RowButton variant="ghost" onClick={() => setLink(null)}>
            Done
          </RowButton>
        </SettingsNote>
      )}
      {!canRead ? (
        <SettingsNote>You cannot see the members of this workspace.</SettingsNote>
      ) : error ? (
        <SettingsNote error retry={refetch}>
          {formatUserFacingError(error, 'Could not load the members.')}
        </SettingsNote>
      ) : isLoading ? (
        <SettingsNote>Loading</SettingsNote>
      ) : shownMembers.length + shownInvitations.length === 0 ? (
        <SettingsNote>Nobody matches your search.</SettingsNote>
      ) : (
        <SettingsList label="Members">
          {shownMembers.map((member) => {
            const name = memberName(member);
            const id = member.membership_id;
            return (
              <SettingsRow
                key={id}
                icon={
                  <AccountAvatar
                    name={name}
                    photo={
                      member.principal.kind === 'human'
                        ? memberPhoto(member.principal.avatar_url)
                        : null
                    }
                    size={44}
                  />
                }
                name={name}
                detail={capital(member.role)}
                title={memberEmail(member) ?? undefined}
                status={capital(member.status)}
                tone={member.status === 'active' ? 'good' : undefined}
                action={
                  canManage &&
                  member.role !== 'owner' && (
                    <RowMenu
                      label={`Manage ${name}`}
                      disabled={busy === id}
                      items={[
                        ...ROLES.filter((role) => role !== member.role).map((role) => ({
                          label: `Make ${role}`,
                          onSelect: () =>
                            void run(
                              id,
                              () => team.updateMemberRole(member, role),
                              `${name} is now ${role}`,
                              'Could not change the role.'
                            ),
                        })),
                        {
                          label: 'Remove',
                          danger: true,
                          onSelect: () =>
                            setLeaving({
                              title: `Remove ${name}?`,
                              confirm: 'Remove',
                              remove: () =>
                                void run(
                                  id,
                                  () => team.revokeMember(id),
                                  `${name} removed`,
                                  `Could not remove ${name}.`
                                ),
                            }),
                        },
                      ]}
                    />
                  )
                }
              />
            );
          })}
          {shownInvitations.map((invitation) => {
            const name = invitedName(invitation);
            const id = invitation.invitation_id;
            return (
              <SettingsRow
                key={id}
                icon={<AccountAvatar name={name} size={44} />}
                name={name}
                detail={capital(invitation.role)}
                status="Invited"
                tone="wait"
                action={
                  <RowButton
                    aria-label={`Cancel the invitation for ${name}`}
                    disabled={busy === id}
                    onClick={() =>
                      setLeaving({
                        title: `Cancel the invitation for ${name}?`,
                        confirm: 'Cancel invitation',
                        remove: () =>
                          void run(
                            id,
                            () => team.revokeInvitation(id),
                            'Invitation cancelled',
                            'Could not cancel the invitation.'
                          ),
                      })
                    }
                  >
                    Cancel
                  </RowButton>
                }
              />
            );
          })}
        </SettingsList>
      )}
      {canInvite && team.invitationsQuery.error && (
        <SettingsNote error retry={team.invitationsQuery.refetch}>
          {formatUserFacingError(team.invitationsQuery.error, 'Could not load the invitations.')}
        </SettingsNote>
      )}
      {inviting && (
        <InviteDialog
          invite={team.createInvitation}
          onLink={setLink}
          onClose={() => setInviting(false)}
        />
      )}
      {leaving && (
        <AlertDialog
          open
          contentClassName={palette.scope}
          title={leaving.title}
          description="They can no longer open this workspace. You can invite them again."
          confirmLabel={leaving.confirm}
          cancelLabel="Keep"
          variant="destructive"
          onOpenChange={(open) => !open && setLeaving(null)}
          onConfirm={() => {
            setLeaving(null);
            leaving.remove();
          }}
        />
      )}
    </SettingsGroup>
  );
}

function InviteDialog({
  invite,
  onLink,
  onClose,
}: {
  invite: ReturnType<typeof useNamespaceCollaboration>['createInvitation'];
  onLink: (link: string) => void;
  onClose: () => void;
}) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<NamespaceMemberRole>('editor');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    setBusy(true);
    setError('');
    try {
      const response = await invite(email.trim(), role);
      // Without an email service, the link is the only way to reach this person.
      if (response?.delivery.mode === 'manual')
        onLink(buildInvitationUrl(window.location.origin, response.delivery.token));
      else toast.success('Invitation sent');
      onClose();
    } catch (cause) {
      setError(formatUserFacingError(cause, 'Could not invite this person.'));
      setBusy(false);
    }
  }

  return (
    <SettingsDialog
      title="Invite someone"
      submit="Invite"
      busy={busy}
      disabled={!email.trim()}
      error={error}
      onSubmit={() => void submit()}
      onClose={onClose}
    >
      <SettingsField label="Email address">
        <Input
          type="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </SettingsField>
      <SettingsField label="Role">
        <SettingsSelect
          value={role}
          onChange={(event) => setRole(event.target.value as NamespaceMemberRole)}
        >
          {ROLES.map((value) => (
            <option key={value} value={value}>
              {capital(value)}
            </option>
          ))}
        </SettingsSelect>
      </SettingsField>
    </SettingsDialog>
  );
}
