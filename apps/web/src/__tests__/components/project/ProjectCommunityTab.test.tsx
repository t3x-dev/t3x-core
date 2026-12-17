// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectCommunityTab } from '@/components/project/ProjectCommunityTab';

vi.mock('next/navigation', () => ({
  usePathname: () => '/team/repo/community',
  useSearchParams: () => new URLSearchParams('branch=feature%2Frelease'),
}));

const mocks = vi.hoisted(() => ({
  guests: { data: undefined as unknown, error: null as Error | null, isLoading: false },
  members: { data: undefined as unknown, error: null as Error | null, isLoading: false },
  canManageGuests: false,
  namespaceCollaboration: vi.fn(),
  prs: vi.fn(),
  workspaces: vi.fn(),
}));

vi.mock('@/hooks/accounts/useProjectCollaboration', () => ({
  useProjectCollaboration: () => ({
    guestsQuery: mocks.guests,
    canManageGuests: mocks.canManageGuests,
  }),
}));
vi.mock('@/hooks/accounts/useNamespaceCollaboration', () => ({
  useNamespaceCollaboration: mocks.namespaceCollaboration,
}));
vi.mock('@/infrastructure/pullRequests', () => ({ listProjectPullRequests: mocks.prs }));
vi.mock('@/infrastructure/workspaces', () => ({ listProjectWorkspaces: mocks.workspaces }));

beforeEach(() => {
  mocks.prs.mockReset().mockResolvedValue({ pull_requests: [], counts: { active: 0, merged: 0 } });
  mocks.workspaces.mockReset().mockResolvedValue([]);
  mocks.guests.data = undefined;
  mocks.guests.error = null;
  mocks.members.data = undefined;
  mocks.members.error = null;
  mocks.guests.isLoading = false;
  mocks.members.isLoading = false;
  mocks.canManageGuests = false;
  mocks.namespaceCollaboration.mockReset().mockReturnValue({ membersQuery: mocks.members });
});

describe('ProjectCommunityTab', () => {
  it('shows real empty states without inventing handoff notes', async () => {
    render(<ProjectCommunityTab projectId="project one" />);

    expect(screen.getByRole('heading', { name: 'Community' })).toBeInTheDocument();
    expect(await screen.findByText(/No pull requests or workspaces yet/)).toBeInTheDocument();
    expect(screen.getByText('No collaborators visible.')).toBeInTheDocument();
    expect(
      screen.getByText(/Handoff notes and shared references are not available yet/)
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Workspaces' })).toHaveAttribute(
      'href',
      '/chat/workspace?project=project+one&branch=main'
    );
  });

  it('keeps the selected branch when navigating to Workspace or commit history', () => {
    render(<ProjectCommunityTab branch="feature/release" projectId="project one" />);

    expect(screen.getByRole('link', { name: 'Workspaces' })).toHaveAttribute(
      'href',
      '/chat/workspace?project=project+one&branch=feature%2Frelease'
    );
    expect(screen.getByRole('link', { name: 'Commit history' })).toHaveAttribute(
      'href',
      '/project/project%20one/history?view=list&returnTo=%2Fteam%2Frepo%2Fcommunity%3Fbranch%3Dfeature%252Frelease&branch=feature%2Frelease'
    );
  });

  it('deduplicates namespace members and project guests while retaining both scopes', async () => {
    const principal = { kind: 'human', principal_id: 'user-1', display_name: 'Jordan' };
    mocks.members.data = { members: [{ principal, status: 'active', role: 'viewer' }] };
    mocks.guests.data = {
      namespace_id: 'team-1',
      guests: [{ principal, status: 'active', role: 'editor' }],
    };
    mocks.prs.mockResolvedValue({
      pull_requests: [
        { id: 'pr-1', number: 7, title: 'Update', updated_at: '2026-09-01T00:00:00Z' },
      ],
    });

    render(<ProjectCommunityTab projectId="project one" />);

    expect(await screen.findByText('Update', { exact: false })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open pull request' })).toHaveAttribute(
      'href',
      '/project/project%20one?tab=pull-requests&pr=7'
    );
    expect(screen.getAllByText('Jordan')).toHaveLength(1);
    expect(screen.getByText('Namespace · viewer · Project guest · editor')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Manage access' })).not.toBeInTheDocument();
  });

  it('starts the member read while guests are pending and hides members if access is denied', () => {
    const principal = { kind: 'human', principal_id: 'user-1', display_name: 'Jordan' };
    mocks.guests.isLoading = true;
    mocks.members.data = { members: [{ principal, status: 'active', role: 'viewer' }] };
    const { rerender } = render(
      <ProjectCommunityTab projectId="project one" namespaceId="team-1" />
    );

    expect(mocks.namespaceCollaboration).toHaveBeenCalledWith({
      namespaceId: 'team-1',
      canReadMembers: true,
      canManageInvitations: false,
    });
    expect(screen.getByText('Loading collaborators…')).toBeVisible();
    expect(screen.queryByText('Jordan')).not.toBeInTheDocument();

    mocks.guests.isLoading = false;
    mocks.guests.error = new Error('Access denied');
    rerender(<ProjectCommunityTab projectId="project one" namespaceId="team-1" />);
    expect(mocks.namespaceCollaboration).toHaveBeenLastCalledWith({
      namespaceId: null,
      canReadMembers: false,
      canManageInvitations: false,
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Project collaborators unavailable');
    expect(screen.queryByText('Jordan')).not.toBeInTheDocument();
  });

  it('links authorized collaborators directly to canonical repository access settings', () => {
    mocks.canManageGuests = true;
    render(<ProjectCommunityTab projectId="project one" />);

    expect(screen.getByRole('link', { name: 'Manage access' })).toHaveAttribute(
      'href',
      '/team/repo/settings#access'
    );
  });

  it('keeps destinations and available records visible when a source fails', async () => {
    mocks.prs.mockRejectedValue(new Error('Unavailable'));
    mocks.guests.error = new Error('Access denied');
    mocks.workspaces.mockResolvedValue([
      {
        id: 'workspace_7',
        title: 'Release draft',
        targetBranch: 'feature/release',
        updatedAt: '2026-09-01T00:00:00Z',
      },
    ]);
    render(<ProjectCommunityTab projectId="project one" />);

    expect(
      await screen.findByText('Some project objects could not be loaded.')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Project collaborators unavailable or access denied.')
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open workspace' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pull requests' })).toHaveAttribute(
      'href',
      '/project/project%20one?tab=pull-requests'
    );
    expect(screen.queryByText(/No pull requests or workspaces yet/)).not.toBeInTheDocument();
    expect(screen.queryByText('No collaborators visible.')).not.toBeInTheDocument();
  });

  it('keeps pull requests usable while Workspaces are still loading', async () => {
    mocks.prs.mockResolvedValue({
      pull_requests: [
        { id: 'pr-1', number: 7, title: 'Available now', updated_at: '2026-09-01T00:00:00Z' },
      ],
    });
    mocks.workspaces.mockReturnValue(new Promise(() => {}));
    render(<ProjectCommunityTab projectId="project one" />);

    expect(await screen.findByRole('link', { name: 'Open pull request' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Pull requests 1' }));
    expect(screen.queryByText('Loading recent work…')).not.toBeInTheDocument();
  });

  it('opens a recent Workspace on its actual branch', async () => {
    mocks.workspaces.mockResolvedValue([
      {
        id: 'workspace_7',
        title: 'Release draft',
        targetBranch: 'feature/release',
        updatedAt: '2026-09-01T00:00:00Z',
      },
    ]);
    render(<ProjectCommunityTab projectId="project one" />);

    expect(await screen.findByRole('link', { name: 'Open workspace' })).toHaveAttribute(
      'href',
      '/chat/workspace?workspace=workspace_7&project=project+one&branch=feature%2Frelease'
    );
  });
  it('filters all records with real counts, including beyond the sixth workspace', async () => {
    mocks.prs.mockResolvedValue({
      pull_requests: [
        { id: 'pr-1', number: 7, title: 'Release change', updated_at: '2026-09-01T00:00:00Z' },
      ],
    });
    mocks.workspaces.mockResolvedValue(
      Array.from({ length: 7 }, (_, index) => ({
        id: `ws-${index}`,
        title: `Draft ${index + 1}`,
        targetBranch: 'main',
        updatedAt: '2026-09-01T00:00:00Z',
      }))
    );
    render(<ProjectCommunityTab projectId="project one" />);
    expect(await screen.findByText('Draft 3')).toBeInTheDocument();
    expect(screen.queryByText('Draft 7')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show more (4)' }));
    expect(screen.getByText('Draft 7')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All 8' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Pull requests 1' }));
    expect(screen.queryByText('Draft 7')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open pull request' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Workspaces 7' }));
    expect(screen.getAllByRole('link', { name: 'Open workspace' })).toHaveLength(7);
    expect(screen.queryByRole('link', { name: 'Open pull request' })).not.toBeInTheDocument();
  });
});
