// @vitest-environment jsdom

import '@testing-library/jest-dom';
import type {
  CreateCollaborationInvitationResponse,
  ListProjectGuestsResponse,
  ListProjectInvitationsResponse,
  ProjectGrant,
} from '@t3x-dev/api-client';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const members = vi.hoisted(() => vi.fn());
const accountQuery = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/accounts/useNamespaceAccounts', () => ({
  useNamespaceAccountsQuery: accountQuery,
}));
vi.mock('@/hooks/accounts/useNamespaceCollaboration', () => ({
  useNamespaceCollaboration: members,
}));

vi.mock('@/hooks/accounts/useProjectCollaboration', () => ({
  useProjectCollaboration: vi.fn(),
}));

import { ProjectCollaborationPanel } from '@/components/project/ProjectCollaborationPanel';
import { useProjectCollaboration } from '@/hooks/accounts/useProjectCollaboration';

const NOW = '2026-08-31T00:00:00.000Z';
const guest: ProjectGrant = {
  grant_id: 'pg_1',
  project_id: 'proj_1',
  principal: {
    kind: 'human',
    principal_id: 'user_guest',
    display_name: 'Grace Guest',
    email: 'grace@example.com',
    avatar_url: null,
  },
  role: 'viewer',
  status: 'active',
  created_at: NOW,
  updated_at: NOW,
  expires_at: null,
};
const guests: ListProjectGuestsResponse = {
  version: 1,
  namespace_id: 'ns_team',
  project_id: 'proj_1',
  authorized_actions: ['project:read', 'project:guests:manage'],
  guests: [guest],
};
const invitation = {
  invitation_id: 'inv_1',
  target: { kind: 'project' as const, namespace_id: 'ns_team', project_id: 'proj_1' },
  recipient: { user_id: null, email: 'pending@example.com' },
  role: 'editor' as const,
  status: 'pending' as const,
  created_by: { kind: 'human' as const, principal_id: 'user_owner' },
  created_at: NOW,
  updated_at: NOW,
  expires_at: '2026-09-07T00:00:00.000Z',
  accepted_at: null,
  accepted_by_user_id: null,
  revoked_at: null,
  expired_at: null,
};
const invitations: ListProjectInvitationsResponse = {
  version: 1,
  target_kind: 'project',
  namespace_id: 'ns_team',
  project_id: 'proj_1',
  authorized_actions: ['project:read', 'project:guests:manage'],
  invitations: [invitation],
};

function mockCollaboration(error: unknown = null) {
  const createInvitation = vi.fn().mockResolvedValue({
    invitation: { ...invitation, recipient: { user_id: 'user_test_b3', email: null } },
    delivery: { mode: 'inbox', token: null },
    mutation: {
      request_id: 'req_1',
      kind: 'invitation.create',
      outcome: 'applied',
      evaluated_at: NOW,
    },
  } satisfies CreateCollaborationInvitationResponse);
  const searchUsers = vi.fn().mockResolvedValue([
    {
      user_id: 'user_test_b3',
      username: 'test-b3',
      display_name: 'Test B3',
      avatar_url: null,
    },
  ]);
  const value = {
    guestsQuery: { data: error ? undefined : guests, isLoading: false, error, refetch: vi.fn() },
    invitationsQuery: {
      data: error ? undefined : invitations,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    },
    canManageGuests: !error,
    updateGuestRole: vi.fn(),
    revokeGuest: vi.fn(),
    createInvitation,
    searchUsers,
    revokeInvitation: vi.fn(),
  } as ReturnType<typeof useProjectCollaboration>;
  vi.mocked(useProjectCollaboration).mockReturnValue(value);
  return value;
}

afterEach(() => vi.unstubAllEnvs());

describe('ProjectCollaborationPanel', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_AUTH_DISABLED', 'false');
    accountQuery.mockReturnValue({
      data: {
        namespaces: [
          {
            namespace: { namespace_id: 'ns_team', slug: 'team' },
            authorized_actions: ['namespace:members:read'],
          },
        ],
      },
    });
    vi.clearAllMocks();
    members.mockReturnValue({
      membersQuery: {
        data: {
          namespace_id: 'ns_team',
          authorized_actions: ['namespace:members:read'],
          members: [],
        },
        error: null,
        isLoading: false,
      },
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  it('renders project-only guests and pending invitations from server projections', () => {
    mockCollaboration();

    render(<ProjectCollaborationPanel projectId="proj_1" />);

    expect(screen.getByRole('heading', { name: 'Project access' })).toBeInTheDocument();
    expect(screen.getByText('Grace Guest')).toBeInTheDocument();
    const row = screen.getByRole('row', { name: /Grace Guest/ });
    expect(
      within(row).getByRole('combobox', { name: 'Project guest role for Grace Guest' })
    ).toHaveValue('viewer');
    const invitations = screen.getByRole('table', { name: 'Pending project invitations' });
    const pending = within(invitations).getByRole('row', { name: /pending@example.com/ });
    expect(within(pending).getByText('editor')).toBeVisible();
    expect(
      within(pending).getByRole('button', { name: /Revoke invitation for pending@example.com/ })
    ).toBeVisible();
  });

  it('searches partial usernames and creates an inbox invitation', async () => {
    const collaboration = mockCollaboration();
    render(<ProjectCollaborationPanel projectId="proj_1" />);

    fireEvent.click(screen.getByRole('button', { name: 'Add people' }));
    fireEvent.change(screen.getByLabelText('Search users'), {
      target: { value: 'test' },
    });
    fireEvent.click(await screen.findByRole('button', { name: /Test B3.*test-b3/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Invite @test-b3' }));

    await waitFor(() =>
      expect(collaboration.createInvitation).toHaveBeenCalledWith('user_test_b3', 'editor')
    );
  });

  it('invites an OAuth user by display name using the selected user ID', async () => {
    const collaboration = mockCollaboration();
    collaboration.searchUsers.mockResolvedValue([
      {
        user_id: 'user_test_oauth',
        username: null,
        display_name: 'OAuth Collaborator',
        avatar_url: null,
      },
    ]);
    render(<ProjectCollaborationPanel projectId="proj_1" />);

    fireEvent.click(screen.getByRole('button', { name: 'Add people' }));
    fireEvent.change(screen.getByLabelText('Search users'), { target: { value: 'oauth' } });
    fireEvent.click(await screen.findByRole('button', { name: /OAuth Collaborator/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Invite OAuth Collaborator' }));

    await waitFor(() =>
      expect(collaboration.createInvitation).toHaveBeenCalledWith('user_test_oauth', 'editor')
    );
  });

  it('keeps both roles on the same principal and never conflates namesakes or edits a namespace role', async () => {
    const api = mockCollaboration();
    members.mockReturnValue({
      membersQuery: {
        data: {
          namespace_id: 'ns_team',
          authorized_actions: ['namespace:members:read'],
          members: [
            {
              namespace_id: 'ns_team',
              principal: guest.principal,
              status: 'active',
              role: 'editor',
            },
            {
              namespace_id: 'ns_team',
              principal: { ...guest.principal, principal_id: 'user_second' },
              status: 'active',
              role: 'owner',
            },
            {
              namespace_id: 'ns_team',
              principal: { ...guest.principal, display_name: 'Former user' },
              status: 'suspended',
              role: 'admin',
            },
            {
              namespace_id: 'other',
              principal: { ...guest.principal, display_name: 'Wrong namespace' },
              status: 'active',
              role: 'admin',
            },
          ],
        },
      },
    });
    render(
      <ProjectCollaborationPanel
        projectId="proj_1"
        namespaceId="ns_team"
        returnTo="/team/project/settings#access"
      />
    );
    expect(screen.getByRole('link', { name: 'Namespace members' })).toHaveAttribute(
      'href',
      '/settings/members?namespace=team&returnTo=%2Fteam%2Fproject%2Fsettings%23access'
    );
    const table = screen.getByRole('table', { name: 'Project access by collaborator' });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    const both = within(table).getByRole('row', { name: /user_guest/ });
    expect(within(both).getByRole('cell', { name: 'editor' })).toBeVisible();
    expect(within(both).getByRole('combobox')).toHaveValue('viewer');
    const owner = within(table).getByRole('row', { name: /user_second/ });
    expect(within(owner).queryByRole('combobox')).toBeNull();
    expect(within(owner).queryByRole('button')).toBeNull();
    expect(screen.queryByText('Former user')).toBeNull();
    expect(screen.queryByText('Wrong namespace')).toBeNull();
    fireEvent.change(within(both).getByRole('combobox'), { target: { value: 'admin' } });
    await waitFor(() => expect(api.updateGuestRole).toHaveBeenCalledWith(guest, 'admin'));
    expect(await screen.findByText(/updated to admin/)).toBeVisible();
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    const remove = within(both).getByRole('button', { name: /Remove guest role/ });
    fireEvent.click(remove);
    expect(window.confirm).toHaveBeenCalledWith(
      expect.stringContaining('does not change namespace membership')
    );
    expect(api.revokeGuest).not.toHaveBeenCalled();
    fireEvent.click(remove);
    await waitFor(() => expect(api.revokeGuest).toHaveBeenCalledWith('pg_1'));
    expect(await screen.findByText(/Namespace membership is unchanged/)).toBeVisible();
  });

  it('distinguishes an unavailable namespace from an absent role and suppresses stale invitations', async () => {
    const api = mockCollaboration();
    api.invitationsQuery.error = new Error('Invitation access changed');
    members.mockReturnValue({
      membersQuery: {
        data: {
          namespace_id: 'ns_team',
          authorized_actions: ['namespace:members:read'],
          members: [
            {
              namespace_id: 'ns_team',
              principal: guest.principal,
              status: 'active',
              role: 'owner',
            },
          ],
        },
        error: new Error('Access denied'),
      },
    });
    render(
      <ProjectCollaborationPanel projectId="proj_1" returnTo="/team/project/settings#access" />
    );
    expect(screen.getByText(/Namespace roles unavailable/)).toBeVisible();
    expect(screen.getByText('Unavailable')).toBeVisible();
    expect(screen.queryByText('owner')).toBeNull();
    expect(screen.queryByText('pending@example.com')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Namespace members' })).toBeNull();
    expect(screen.getByText('Grace Guest')).toBeVisible();
  });

  it('keeps project guest management available without requesting a restricted directory', () => {
    mockCollaboration();
    accountQuery.mockReturnValue({
      data: {
        namespaces: [
          {
            namespace: { namespace_id: 'ns_team', slug: 'team' },
            authorized_actions: ['namespace:read'],
          },
          {
            namespace: { namespace_id: 'other', slug: 'other' },
            authorized_actions: ['namespace:members:read'],
          },
        ],
      },
    });
    render(
      <ProjectCollaborationPanel projectId="proj_1" returnTo="/team/project/settings#access" />
    );
    expect(members).toHaveBeenCalledWith(expect.objectContaining({ canReadMembers: false }));
    expect(screen.getByText('Unavailable')).toBeVisible();
    expect(
      screen.getByRole('combobox', { name: 'Project guest role for Grace Guest' })
    ).toBeEnabled();
    expect(screen.queryByRole('link', { name: 'Namespace members' })).toBeNull();
  });

  it('does not act on data for another namespace or repository', () => {
    mockCollaboration();
    const view = render(<ProjectCollaborationPanel projectId="proj_1" namespaceId="ns_else" />);
    expect(screen.getByRole('alert')).toHaveTextContent('could not be verified');
    view.rerender(<ProjectCollaborationPanel projectId="proj_2" />);
    expect(screen.queryByText('Grace Guest')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add people' })).toBeNull();
    expect(members).toHaveBeenLastCalledWith(
      expect.objectContaining({ namespaceId: null, canReadMembers: false })
    );
  });

  it('keeps a failed role and a failed invitation scoped to the selected person', async () => {
    const api = mockCollaboration();
    vi.mocked(api.updateGuestRole).mockRejectedValueOnce(new Error('Role rejected'));
    vi.mocked(api.createInvitation).mockRejectedValueOnce(new Error('Invitation refused'));
    render(<ProjectCollaborationPanel projectId="proj_1" />);
    const role = screen.getByRole('combobox', { name: /Grace Guest/ });
    fireEvent.change(role, { target: { value: 'admin' } });
    const row = within(screen.getByRole('row', { name: /Grace Guest/ }));
    expect(await row.findByRole('alert')).toHaveTextContent(
      'Role change not confirmed. Role rejected'
    );
    expect(role).toHaveValue('viewer');
    fireEvent.click(row.getByRole('button', { name: 'Reload roles' }));
    expect(api.guestsQuery.refetch).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Add people' }));
    fireEvent.change(screen.getByLabelText('Search users'), { target: { value: 'test' } });
    fireEvent.click(await screen.findByRole('button', { name: /Test B3/ }));
    fireEvent.change(screen.getByLabelText('Project invitation role'), {
      target: { value: 'viewer' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Invite @test-b3' }));
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Invitation refused');
    expect(within(dialog).getByRole('combobox')).toHaveValue('viewer');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Invite @test-b3' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.createInvitation).toHaveBeenLastCalledWith('user_test_b3', 'viewer');
    expect(screen.getByText(/Invitation sent to @test-b3 for the viewer role/)).toBeVisible();
  });

  it('requires confirmation to revoke the selected pending invitation', async () => {
    const api = mockCollaboration();
    render(<ProjectCollaborationPanel projectId="proj_1" />);
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    const button = screen.getByRole('button', {
      name: /Revoke invitation for pending@example.com/,
    });
    fireEvent.click(button);
    expect(api.revokeInvitation).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(await screen.findByText('Invitation revoked for pending@example.com.')).toBeVisible();
    expect(api.revokeInvitation).toHaveBeenCalledExactlyOnceWith('inv_1');
  });

  it('stays hidden when the server denies project guest management', () => {
    mockCollaboration({ status: 403, code: 'FORBIDDEN' });

    const { container } = render(<ProjectCollaborationPanel projectId="proj_1" />);

    expect(container).toBeEmptyDOMElement();
  });
});
