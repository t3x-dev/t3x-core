// @vitest-environment jsdom

import '@testing-library/jest-dom';
import type { NamespaceAccount } from '@t3x-dev/api-client';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/hooks/accounts/useNamespaceAccounts', () => ({ useNamespaceAccounts: vi.fn() }));
vi.mock('@/hooks/accounts/useNamespaceCollaboration', () => ({
  useNamespaceCollaboration: vi.fn(),
}));

import { MembersSettingsPanel } from '@/components/settings/MembersSettingsPanel';
import { useNamespaceAccounts } from '@/hooks/accounts/useNamespaceAccounts';
import { useNamespaceCollaboration } from '@/hooks/accounts/useNamespaceCollaboration';

const NOW = '2026-09-16T00:00:00.000Z';
const actions = [
  'namespace:read',
  'namespace:members:read',
  'namespace:members:manage',
  'namespace:invitations:manage',
] as const;

const owner = {
  membership_id: 'member-owner',
  namespace_id: 'orbit-labs',
  principal: {
    kind: 'human' as const,
    principal_id: 'jordan',
    display_name: 'Jordan Diaz',
    email: 'jordan@orbit-labs.com',
    avatar_url: null,
  },
  role: 'owner' as const,
  status: 'active' as const,
  created_at: NOW,
  updated_at: NOW,
};

const account: NamespaceAccount = {
  namespace: {
    namespace_id: 'orbit-labs',
    slug: 'orbit-labs',
    kind: 'organization',
    display_name: 'orbit-labs',
  },
  current_membership: owner,
  authorized_actions: [...actions],
};

const editor = {
  ...owner,
  membership_id: 'member-editor',
  principal: {
    ...owner.principal,
    principal_id: 'sam',
    display_name: 'Sam Kim',
    email: 'sam@orbit-labs.com',
  },
  role: 'editor' as const,
};

const invitation = {
  invitation_id: 'invitation-1',
  target: { kind: 'namespace' as const, namespace_id: 'orbit-labs', project_id: null },
  recipient: { user_id: null, email: 'taylor@orbit-labs.com' },
  role: 'viewer' as const,
  status: 'pending' as const,
  created_by: { kind: 'human' as const, principal_id: 'jordan' },
  created_at: NOW,
  updated_at: NOW,
  expires_at: '2026-09-23T00:00:00.000Z',
  accepted_at: null,
  accepted_by_user_id: null,
  revoked_at: null,
  expired_at: null,
};

function arrange() {
  vi.mocked(useNamespaceAccounts).mockReturnValue({
    accounts: [account],
    activeAccount: account,
    selectNamespace: vi.fn(),
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  });
  const commands = {
    membersQuery: {
      data: {
        version: 1 as const,
        namespace_id: 'orbit-labs',
        authorized_actions: [...actions],
        members: [owner, editor],
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    },
    invitationsQuery: {
      data: {
        version: 1 as const,
        target_kind: 'namespace' as const,
        namespace_id: 'orbit-labs',
        project_id: null,
        authorized_actions: [...actions],
        invitations: [invitation],
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    },
    updateMemberRole: vi.fn(),
    revokeMember: vi.fn(),
    createInvitation: vi.fn().mockResolvedValue(null),
    revokeInvitation: vi.fn(),
  } as ReturnType<typeof useNamespaceCollaboration>;
  vi.mocked(useNamespaceCollaboration).mockReturnValue(commands);
  return commands;
}

describe('MembersSettingsPanel', () => {
  beforeEach(() => vi.clearAllMocks());

  it('offers recovery without presenting a missing namespace as an empty invitation list', () => {
    arrange();
    vi.mocked(useNamespaceAccounts).mockReturnValue({
      ...vi.mocked(useNamespaceAccounts)(),
      accounts: [],
      activeAccount: null,
    });
    render(<MembersSettingsPanel />);

    expect(screen.getByRole('heading', { name: 'Members' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Invite someone' })).toBeNull();
    expect(screen.queryByText('taylor@orbit-labs.com')).not.toBeInTheDocument();
  });

  it('lists members and open invitations together, each with a status', () => {
    arrange();
    render(<MembersSettingsPanel />);
    const list = within(screen.getByRole('list', { name: 'Members' }));
    expect(list.getAllByRole('listitem')).toHaveLength(3);
    expect(list.getAllByText('Active')).toHaveLength(2);
    expect(list.getByText('taylor@orbit-labs.com').closest('li')).toHaveTextContent('Invited');
    // The owner is not something to manage, and a short list needs no search.
    expect(list.queryByRole('button', { name: 'Manage Jordan Diaz' })).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('offers a search once the list is long', () => {
    const commands = arrange();
    commands.membersQuery.data!.members = [
      owner,
      ...Array.from({ length: 9 }, (_, index) => ({
        ...editor,
        membership_id: `member-${index}`,
        principal: { ...editor.principal, display_name: `Sam ${index}` },
      })),
    ];
    render(<MembersSettingsPanel />);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search members' }), {
      target: { value: 'Jordan' },
    });
    expect(screen.getByText('Jordan Diaz')).toBeVisible();
    expect(screen.queryByText('Sam 1')).toBeNull();
  });

  it('changes a role from the menu, and asks before it removes or cancels', async () => {
    const commands = arrange();
    render(<MembersSettingsPanel />);
    const choose = async (item: string) => {
      const manage = await screen.findByRole('button', { name: 'Manage Sam Kim' });
      await waitFor(() => expect(manage).toBeEnabled());
      fireEvent.keyDown(manage, { key: 'Enter' });
      fireEvent.click(await screen.findByRole('menuitem', { name: item }));
    };
    await choose('Make admin');
    await waitFor(() => expect(commands.updateMemberRole).toHaveBeenCalledWith(editor, 'admin'));

    await choose('Remove');
    expect(commands.revokeMember).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(commands.revokeMember).toHaveBeenCalledWith('member-editor'));

    fireEvent.click(
      screen.getByRole('button', { name: 'Cancel the invitation for taylor@orbit-labs.com' })
    );
    expect(commands.revokeInvitation).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel invitation' }));
    await waitFor(() => expect(commands.revokeInvitation).toHaveBeenCalledWith('invitation-1'));
  });

  it('shows the invitation link when no email could be sent', async () => {
    const commands = arrange();
    vi.mocked(commands.createInvitation).mockResolvedValue({
      delivery: { mode: 'manual', token: `t3xi_v1_${'a'.repeat(43)}` },
    } as Awaited<ReturnType<typeof commands.createInvitation>>);
    render(<MembersSettingsPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Invite someone' }));
    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'new@orbit-labs.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Invite' }));

    expect(await screen.findByRole('button', { name: 'Copy link' })).toBeVisible();
    expect(commands.createInvitation).toHaveBeenCalledWith('new@orbit-labs.com', 'editor');
  });
});
