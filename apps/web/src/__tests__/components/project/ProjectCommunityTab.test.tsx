// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectCommunityTab } from '@/components/project/ProjectCommunityTab';

vi.mock('next/navigation', () => ({
  usePathname: () => '/team/repo/community',
  useSearchParams: () => new URLSearchParams(),
}));

// Issues have their own tests.
vi.mock('@/components/issues/IssueList', () => ({ IssueList: () => null }));

const mocks = vi.hoisted(() => ({
  guests: { data: undefined as unknown, error: null as Error | null, isLoading: false },
  members: { data: undefined as unknown, error: null as Error | null, isLoading: false },
  canManageGuests: false,
  collaboration: vi.fn(),
  namespaceCollaboration: vi.fn(),
  prs: vi.fn(),
  commits: vi.fn(),
  workspaces: vi.fn(),
}));

vi.mock('@/hooks/accounts/useProjectCollaboration', () => ({
  useProjectCollaboration: (...args: unknown[]) => {
    mocks.collaboration(...args);
    return { guestsQuery: mocks.guests, canManageGuests: mocks.canManageGuests };
  },
}));
const accountQuery = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/accounts/useNamespaceAccounts', () => ({
  useNamespaceAccountsQuery: accountQuery,
}));
vi.mock('@/hooks/accounts/useNamespaceCollaboration', () => ({
  useNamespaceCollaboration: mocks.namespaceCollaboration,
}));
vi.mock('@/infrastructure/pullRequests', () => ({ listProjectPullRequests: mocks.prs }));
vi.mock('@/infrastructure/commits', () => ({ listCommits: mocks.commits }));
vi.mock('@/infrastructure/workspaces', () => ({ listProjectWorkspaces: mocks.workspaces }));

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_AUTH_DISABLED', 'false');
  // A server that happens to run on this computer must not answer.
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
  accountQuery.mockReturnValue({
    data: {
      namespaces: [
        {
          namespace: { namespace_id: 'team-1', slug: 'team' },
          authorized_actions: ['namespace:members:read'],
        },
      ],
    },
  });
  mocks.prs.mockReset().mockResolvedValue({ pull_requests: [], counts: { active: 0, merged: 0 } });
  mocks.commits.mockReset().mockResolvedValue([]);
  mocks.workspaces.mockReset().mockResolvedValue([]);
  mocks.guests.data = undefined;
  mocks.guests.error = null;
  mocks.members.data = {
    namespace_id: 'team-1',
    authorized_actions: ['namespace:members:read'],
    members: [],
  };
  mocks.members.error = null;
  mocks.guests.isLoading = false;
  mocks.members.isLoading = false;
  mocks.canManageGuests = false;
  mocks.namespaceCollaboration.mockReset().mockReturnValue({ membersQuery: mocks.members });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('ProjectCommunityTab', () => {
  it('focuses Community on collaborators without loading unrelated records', () => {
    render(<ProjectCommunityTab projectId="project one" />);
    expect(screen.getByRole('heading', { name: 'Community' })).toBeVisible();
    expect(screen.getByText(/No one else is here yet|Only you are here/)).toBeVisible();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Recent work|Handoff notes|shared references|More collaboration tools/)
    ).not.toBeInTheDocument();
    expect(mocks.prs).not.toHaveBeenCalled();
    expect(mocks.commits).not.toHaveBeenCalled();
    expect(mocks.workspaces).not.toHaveBeenCalled();
  });

  it('shows an invited person who works here, and never asks for the invitations', async () => {
    mocks.commits.mockResolvedValue([
      {
        project_id: 'p1',
        hash: `sha256:${'a'.repeat(64)}`,
        address_number: '4',
        committed_at: '2026-12-31T00:00:00Z',
        message: 'Book the hotel',
        parents: ['b', 'c'],
        decided_by: { kind: 'human', id: 'user:user_m' },
      },
    ]);
    render(<ProjectCommunityTab projectId="p1" canManagePeople={false} />);
    const people = await screen.findByRole('table', { name: 'Contributors' });
    expect(people).toHaveTextContent('Commit #4Book the hotel');
    expect(people).not.toHaveTextContent('Decision');
    expect(mocks.collaboration).toHaveBeenLastCalledWith(
      'p1',
      expect.objectContaining({ enabled: false })
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('deduplicates namespace members and project guests while retaining both scopes', async () => {
    const principal = { kind: 'human', principal_id: 'user-1', display_name: 'Jordan' };
    mocks.members.data = {
      namespace_id: 'team-1',
      authorized_actions: ['namespace:members:read'],
      members: [{ namespace_id: 'team-1', principal, status: 'active', role: 'viewer' }],
    };
    mocks.guests.data = {
      project_id: 'project one',
      namespace_id: 'team-1',
      guests: [{ project_id: 'project one', principal, status: 'active', role: 'editor' }],
    };
    render(<ProjectCommunityTab projectId="project one" />);
    expect(screen.getAllByText('Jordan')).toHaveLength(1);
    expect(screen.getByRole('columnheader', { name: 'Namespace role' })).toBeVisible();
    expect(screen.getByRole('columnheader', { name: 'Project guest role' })).toBeVisible();
    expect(screen.getByText('viewer')).toBeVisible();
    expect(screen.getByText('editor')).toBeVisible();
    expect(await screen.findByText('No recent matches')).toBeVisible();
    expect(
      screen.queryByRole('link', { name: /Manage project access|Invite someone/ })
    ).not.toBeInTheDocument();
  });

  it('starts the member read while guests are pending and hides members if access is denied', () => {
    const principal = { kind: 'human', principal_id: 'user-1', display_name: 'Jordan' };
    mocks.guests.isLoading = true;
    mocks.members.data = {
      namespace_id: 'team-1',
      authorized_actions: ['namespace:members:read'],
      members: [{ namespace_id: 'team-1', principal, status: 'active', role: 'viewer' }],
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
      guests: [{ project_id: 'project one', principal, status: 'active', role: 'editor' }],
    };
    mocks.canManageGuests = true;
    rerender(<ProjectCommunityTab projectId="project one" namespaceId="team-1" />);
    expect(mocks.namespaceCollaboration).toHaveBeenLastCalledWith({
      namespaceId: null,
      canReadMembers: false,
      canManageInvitations: false,
      membersStaleTime: 0,
    });
    expect(screen.getByRole('alert')).toHaveTextContent('The people in this project did not load.');
    expect(
      screen.queryByRole('link', { name: /Manage project access|Invite someone/ })
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Jordan')).not.toBeInTheDocument();
  });

  it('links authorized collaborators directly to canonical repository access settings', () => {
    mocks.canManageGuests = true;
    mocks.guests.data = { project_id: 'project one', namespace_id: 'team-1', guests: [] };
    render(<ProjectCommunityTab projectId="project one" />);

    expect(
      screen.getByRole('link', { name: /Manage project access|Invite someone/ })
    ).toHaveAttribute('href', '/team/repo/settings#access');
  });

  it('keeps accessible guests when member data fails, hiding a cached member', () => {
    const principal = { kind: 'human', principal_id: 'user-1', display_name: 'Jordan' };
    mocks.members.data = {
      namespace_id: 'team-1',
      authorized_actions: ['namespace:members:read'],
      members: [{ namespace_id: 'team-1', principal, status: 'active', role: 'viewer' }],
    };
    mocks.members.error = new Error('Read failed');
    mocks.guests.data = {
      project_id: 'project one',
      namespace_id: 'team-1',
      guests: [
        {
          project_id: 'project one',
          principal: { ...principal, principal_id: 'user-2', display_name: 'Taylor' },
          status: 'active',
          role: 'editor',
        },
      ],
    };
    render(<ProjectCommunityTab projectId="project one" />);
    expect(screen.getByText('Taylor')).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent("The organization's people did not load.");
    expect(screen.queryByText('Jordan')).not.toBeInTheDocument();
    expect(screen.queryByText(/No one else is here yet|Only you are here/)).not.toBeInTheDocument();
  });

  it('only shows confirmed project guests when namespace members cannot be read', () => {
    const principal = { kind: 'human', principal_id: '1', display_name: 'Taylor' };
    mocks.guests.data = {
      project_id: 'project one',
      namespace_id: 'team-1',
      guests: [
        { project_id: 'project one', principal, status: 'active', role: 'admin' },
        {
          project_id: 'project two',
          principal: { ...principal, principal_id: '2', display_name: 'Wrong project' },
          status: 'active',
          role: 'viewer',
        },
      ],
    };
    accountQuery.mockReturnValue({ data: { namespaces: [] } });
    mocks.members.data = {
      namespace_id: 'team-1',
      authorized_actions: ['namespace:members:read'],
      members: [{ namespace_id: 'team-1', principal, role: 'owner', status: 'active' }],
    };
    render(<ProjectCommunityTab projectId="project one" />);
    expect(mocks.namespaceCollaboration).toHaveBeenLastCalledWith(
      expect.objectContaining({ canReadMembers: false })
    );
    expect(screen.getByText('Taylor')).toBeVisible();
    expect(screen.getByText('Unavailable')).toBeVisible();
    expect(screen.queryByText('owner')).toBeNull();
    expect(screen.queryByText('Wrong project')).toBeNull();
  });

  it('reports independent contribution failures without hiding confirmed work or reading private workspaces', async () => {
    const principal = { kind: 'human', principal_id: 'user-1', display_name: 'Jordan' };
    mocks.guests.data = {
      project_id: 'project one',
      namespace_id: 'team-1',
      guests: [{ project_id: 'project one', principal, role: 'viewer', status: 'active' }],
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
      authorized_actions: ['namespace:members:read'],
      members: [{ namespace_id: 'team-2', principal, role: 'owner', status: 'active' }],
    };
    mocks.guests.data = { project_id: 'project one', namespace_id: 'team-1', guests: [] };
    const { rerender } = render(<ProjectCommunityTab projectId="project one" />);
    expect(screen.queryByText('Jordan')).toBeNull();
    mocks.guests.data = {
      project_id: 'project one',
      namespace_id: 'team-2',
      guests: [{ project_id: 'project one', principal, role: 'viewer', status: 'active' }],
    };
    rerender(<ProjectCommunityTab projectId="project two" />);
    expect(screen.queryByText('Jordan')).toBeNull();
    expect(mocks.commits).not.toHaveBeenCalled();
    expect(mocks.prs).not.toHaveBeenCalled();
  });
});
