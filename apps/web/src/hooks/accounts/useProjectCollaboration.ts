'use client';

import type { ProjectGrant, ProjectGrantRole, ProjectInvitationRole } from '@t3x-dev/api-client';
import { useCallback } from 'react';
import { useQuery } from '@/hooks/shared/useQuery';
import { getSharedApiClient } from '@/infrastructure/sharedApiClient';

export function projectCollaborationQueryKey(
  projectId: string,
  resource: 'guests' | 'invitations'
): unknown[] {
  return ['project', projectId, 'collaboration', resource];
}

export function useProjectCollaboration(
  projectId: string,
  { includeInvitations = true, guestsStaleTime = 30_000, enabled = true } = {}
) {
  const client = getSharedApiClient();
  const guestsQuery = useQuery({
    queryKey: projectCollaborationQueryKey(projectId, 'guests'),
    queryFn: () => client.listProjectGuests(projectId),
    staleTime: guestsStaleTime,
    enabled,
  });
  const canManageGuests =
    !guestsQuery.error &&
    guestsQuery.data?.project_id === projectId &&
    guestsQuery.data.authorized_actions.includes('project:guests:manage');
  const invitationsQuery = useQuery({
    queryKey: projectCollaborationQueryKey(projectId, 'invitations'),
    queryFn: () => client.listProjectInvitations(projectId),
    enabled: includeInvitations && canManageGuests,
    staleTime: 0,
  });

  async function updateGuestRole(guest: ProjectGrant, role: ProjectGrantRole) {
    await client.upsertProjectGuest(projectId, {
      principal: {
        kind: guest.principal.kind,
        principal_id: guest.principal.principal_id,
      },
      role,
      expires_at: guest.expires_at,
    });
    guestsQuery.refetch();
  }

  async function revokeGuest(grantId: string) {
    await client.revokeProjectGuest(projectId, grantId);
    guestsQuery.refetch();
  }

  async function createInvitation(recipient: string, role: ProjectInvitationRole) {
    const response = await client.createProjectInvitation(projectId, {
      recipient: { user_id: recipient, email: null },
      role,
      expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    });
    invitationsQuery.refetch();
    return response;
  }

  const searchUsers = useCallback(
    async (query: string) => (await client.searchCollaborationUsers(query)).users,
    [client]
  );

  async function revokeInvitation(invitationId: string) {
    await client.revokeCollaborationInvitation(invitationId);
    invitationsQuery.refetch();
  }

  return {
    guestsQuery,
    invitationsQuery,
    canManageGuests,
    updateGuestRole,
    revokeGuest,
    createInvitation,
    searchUsers,
    revokeInvitation,
  };
}
