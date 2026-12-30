// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = {
  listProjectGuests: vi.fn(),
  listProjectInvitations: vi.fn(),
  createProjectInvitation: vi.fn(),
  revokeCollaborationInvitation: vi.fn(),
  searchCollaborationUsers: vi.fn(),
};
vi.mock('@/infrastructure/sharedApiClient', () => ({ getSharedApiClient: () => client }));

import { ProjectHandOver } from '@/components/project/settings/ProjectHandOver';

const offer = {
  invitation_id: 'inv_offer',
  role: 'owner',
  status: 'pending',
  expires_at: '2099-01-01T00:00:00.000Z',
};
let count = 0;

function show(actions = ['project:guests:manage', 'project:transfer'], invitations: object[] = []) {
  count += 1;
  const projectId = `proj_${count}`;
  client.listProjectGuests.mockResolvedValue({
    project_id: projectId,
    authorized_actions: actions,
    guests: [],
  });
  client.listProjectInvitations.mockResolvedValue({ project_id: projectId, invitations });
  render(<ProjectHandOver projectId={projectId} projectName="Handbook" />);
  return projectId;
}

describe('giving a repository to someone else', () => {
  beforeEach(() => vi.clearAllMocks());

  it('offers it to the person who was picked, and it stays until they accept', async () => {
    client.searchCollaborationUsers.mockResolvedValue({
      users: [{ user_id: 'user_kira', username: 'kira', display_name: 'Kira', avatar_url: null }],
    });
    client.createProjectInvitation.mockResolvedValue({});
    const projectId = show();
    const giveAway = await screen.findByRole('button', { name: 'Give away' });
    await waitFor(() => expect(giveAway).toBeEnabled());
    fireEvent.click(giveAway);
    expect(screen.getByRole('button', { name: 'Send offer' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Search users'), { target: { value: 'kira' } });
    fireEvent.click(await screen.findByRole('button', { name: /@kira/ }));
    client.listProjectInvitations.mockResolvedValue({
      project_id: projectId,
      invitations: [offer],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Offer to @kira' }));

    expect(await screen.findByText(/Offered to @kira\. It moves when they accept/)).toBeVisible();
    expect(client.createProjectInvitation).toHaveBeenCalledWith(
      projectId,
      expect.objectContaining({ recipient: { user_id: 'user_kira', email: null }, role: 'owner' })
    );
  });

  it('can be taken back', async () => {
    client.revokeCollaborationInvitation.mockResolvedValue({});
    const projectId = show(undefined, [offer]);
    const button = await screen.findByRole('button', { name: 'Take back' });
    client.listProjectInvitations.mockResolvedValue({ project_id: projectId, invitations: [] });
    fireEvent.click(button);
    expect(await screen.findByRole('button', { name: 'Give away' })).toBeVisible();
    expect(client.revokeCollaborationInvitation).toHaveBeenCalledWith('inv_offer');
  });

  it('is not shown to people who may not give it away', async () => {
    show(['project:guests:manage']);
    await waitFor(() => expect(client.listProjectInvitations).toHaveBeenCalled());
    expect(screen.queryByText('Give this repository to someone else')).not.toBeInTheDocument();
  });
});
