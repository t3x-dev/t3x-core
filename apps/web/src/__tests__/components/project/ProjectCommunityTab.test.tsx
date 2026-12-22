// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectCommunityTab } from '@/components/project/ProjectCommunityTab';

vi.mock('next/navigation', () => ({
  usePathname: () => '/team/repo/community',
}));

const mocks = vi.hoisted(() => ({
  guests: { data: undefined as unknown, error: null as Error | null, isLoading: false },
  members: { data: undefined as unknown, error: null as Error | null, isLoading: false },
  canManageGuests: false,
  namespaceCollaboration: vi.fn(),
  prs: vi.fn(),
  commits: vi.fn(),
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
vi.mock('@/infrastructure/commits', () => ({ listCommits: mocks.commits }));
vi.mock('@/infrastructure/workspaces', () => ({ listProjectWorkspaces: mocks.workspaces }));

beforeEach(() => {
  mocks.prs.mockReset().mockResolvedValue({ pull_requests: [], counts: { active: 0, merged: 0 } });
  mocks.commits.mockReset().mockResolvedValue([]);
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
  it('focuses Community on collaborators without loading unrelated records', () => {
    render(<ProjectCommunityTab projectId="project one" />);
    expect(screen.getByRole('heading', { name: 'Community' })).toBeVisible();
    expect(screen.getByText('No collaborators visible.')).toBeVisible();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Recent work|Handoff notes|shared references|More collaboration tools/)
    ).not.toBeInTheDocument();
    expect(mocks.prs).not.toHaveBeenCalled();
    expect(mocks.commits).not.toHaveBeenCalled();
    expect(mocks.workspaces).not.toHaveBeenCalled();
  });

  it('deduplicates namespace members and project guests while retaining both scopes', async () => {
    const principal = { kind: 'human', principal_id: 'user-1', display_name: 'Jordan' };
    mocks.members.data = {
      namespace_id: 'team-1',
      members: [{ principal, status: 'active', role: 'viewer' }],
    };
    mocks.guests.data = {
      project_id: 'project one',
      namespace_id: 'team-1',
      guests: [{ principal, status: 'active', role: 'editor' }],
    };
    render(<ProjectCommunityTab projectId="project one" />);
    expect(screen.getAllByText('Jordan')).toHaveLength(1);
    expect(screen.getByRole('columnheader', { name: 'Namespace role' })).toBeVisible();
    expect(screen.getByRole('columnheader', { name: 'Project guest role' })).toBeVisible();
    expect(screen.getByText('viewer')).toBeVisible();
    expect(screen.getByText('editor')).toBeVisible();
    expect(await screen.findByText('No recent matches')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Manage project access' })).not.toBeInTheDocument();
  });

  it('starts the member read while guests are pending and hides members if access is denied', () => {
    const principal = { kind: 'human', principal_id: 'user-1', display_name: 'Jordan' };
    mocks.guests.isLoading = true;
    mocks.members.data = {
      namespace_id: 'team-1',
      members: [{ principal, status: 'active', role: 'viewer' }],
    };
    const { rerender } = render(
      <ProjectCommunityTab projectId="project one" namespaceId="team-1" />
    );

    expect(mocks.namespaceCollaboration).toHaveBeenCalledWith({
      namespaceId: 'team-1',
      canReadMembers: true,
      canManageInvitations: false,
      membersStaleTime: 0,
    });
    expect(screen.getByText('Loading collaborators…')).toBeVisible();
    expect(screen.queryByText('Jordan')).not.toBeInTheDocument();

    mocks.guests.isLoading = false;
    mocks.guests.error = new Error('Access denied');
    mocks.guests.data = {
      project_id: 'project one',
      namespace_id: 'team-1',
      guests: [{ principal, status: 'active', role: 'editor' }],
    };
    mocks.canManageGuests = true;
    rerender(<ProjectCommunityTab projectId="project one" namespaceId="team-1" />);
    expect(mocks.namespaceCollaboration).toHaveBeenLastCalledWith({
      namespaceId: null,
      canReadMembers: false,
      canManageInvitations: false,
      membersStaleTime: 0,
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Project collaborators unavailable');
    expect(screen.queryByRole('link', { name: 'Manage project access' })).not.toBeInTheDocument();
    expect(screen.queryByText('Jordan')).not.toBeInTheDocument();
  });

  it('links authorized collaborators directly to canonical repository access settings', () => {
    mocks.canManageGuests = true;
    mocks.guests.data = { project_id: 'project one', namespace_id: 'team-1', guests: [] };
    render(<ProjectCommunityTab projectId="project one" />);

    expect(screen.getByRole('link', { name: 'Manage project access' })).toHaveAttribute(
      'href',
      '/team/repo/settings#access'
    );
  });

  it('keeps accessible guests when member data fails, hiding a cached member', () => {
    const principal = { kind: 'human', principal_id: 'user-1', display_name: 'Jordan' };
    mocks.members.data = {
      namespace_id: 'team-1',
      members: [{ principal, status: 'active', role: 'viewer' }],
    };
    mocks.members.error = new Error('Read failed');
    mocks.guests.data = {
      project_id: 'project one',
      namespace_id: 'team-1',
      guests: [
        {
          principal: { ...principal, principal_id: 'user-2', display_name: 'Taylor' },
          status: 'active',
          role: 'editor',
        },
      ],
    };
    render(<ProjectCommunityTab projectId="project one" />);
    expect(screen.getByText('Taylor')).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('Namespace members unavailable');
    expect(screen.queryByText('Jordan')).not.toBeInTheDocument();
    expect(screen.queryByText('No collaborators visible.')).not.toBeInTheDocument();
  });

  it('reports independent contribution failures without hiding confirmed work or reading private workspaces', async () => {
    const principal = { kind: 'human', principal_id: 'user-1', display_name: 'Jordan' };
    mocks.guests.data = {
      project_id: 'project one',
      namespace_id: 'team-1',
      guests: [{ principal, role: 'viewer', status: 'active' }],
    };
    mocks.prs.mockResolvedValue({
      pull_requests: [
        {
          project_id: 'project one',
          author_id: 'user:user-1',
          author_kind: 'human',
          title: 'Fix exports',
          number: 5,
        },
        {
          project_id: 'project one',
          author_id: 'user:user-2',
          author_kind: 'human',
          title: 'Other records',
          number: 6,
        },
      ],
    });
    mocks.commits.mockRejectedValue(new Error('Private error detail'));
    render(<ProjectCommunityTab projectId="project one" />);
    expect(await screen.findByRole('link', { name: 'PR #5 Fix exports' })).toHaveAttribute(
      'href',
      '/team/repo/pull-requests?pr=5&prTab=overview&returnTo=%2Fteam%2Frepo%2Fcommunity%23contribution-pr-5'
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load commits');
    expect(screen.queryByText(/Other records|Private error detail/)).not.toBeInTheDocument();
    expect(mocks.workspaces).not.toHaveBeenCalled();
  });

  it('does not join a mismatched namespace or project to any records', () => {
    const principal = { kind: 'human', principal_id: 'user-1', display_name: 'Jordan' };
    mocks.members.data = {
      namespace_id: 'team-2',
      members: [{ principal, role: 'owner', status: 'active' }],
    };
    mocks.guests.data = { project_id: 'project one', namespace_id: 'team-1', guests: [] };
    const { rerender } = render(<ProjectCommunityTab projectId="project one" />);
    expect(screen.queryByText('Jordan')).toBeNull();
    mocks.guests.data = {
      project_id: 'project one',
      namespace_id: 'team-2',
      guests: [{ principal, role: 'viewer', status: 'active' }],
    };
    rerender(<ProjectCommunityTab projectId="project two" />);
    expect(screen.queryByText('Jordan')).toBeNull();
    expect(mocks.commits).not.toHaveBeenCalled();
    expect(mocks.prs).not.toHaveBeenCalled();
  });
});
