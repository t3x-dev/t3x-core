// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { listReceivedCollaborationInvitations, declineCollaborationInvitation, linkStatus } =
  vi.hoisted(() => ({
    listReceivedCollaborationInvitations: vi.fn(),
    declineCollaborationInvitation: vi.fn(),
    linkStatus: { pending: false },
  }));
vi.mock('next/link', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/link')>()),
  useLinkStatus: () => linkStatus,
}));
vi.mock('@/infrastructure/sharedApiClient', () => ({
  getSharedApiClient: () => ({
    listReceivedCollaborationInvitations,
    declineCollaborationInvitation,
  }),
}));

import { InvitationsPageContent } from '@/app/invitations/page';
import { ExploreHeader } from '@/components/explore/ExploreHeader';
import { RepositoryShortcut } from '@/components/layout/AppHeaderControls';
import { NamespaceHeader, RepositoriesHeader } from '@/components/project/NamespaceHeader';
import { ProjectShell } from '@/components/project/ProjectShell';
import { InvitationInboxProvider } from '@/hooks/accounts/usePendingInvitations';
import { setSessionUser } from '@/infrastructure/session';

const invitation = {
  invitation: { invitation_id: 'invite-1', role: 'viewer', expires_at: '2026-12-01T00:00:00Z' },
  namespace: { slug: 'orbit', display_name: 'Orbit' },
};

describe('Application header navigation', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    listReceivedCollaborationInvitations.mockReset();
    listReceivedCollaborationInvitations.mockResolvedValue({ invitations: [] });
  });

  afterEach(() => {
    localStorage.removeItem('t3x-user');
    linkStatus.pending = false;
  });

  it('keeps header links out of native drags without changing content links', () => {
    const view = render(
      <ProjectShell
        project={{ name: 'release', namespace: 'orbit', canonical_path: '/orbit/release' }}
        activeTab="state"
      >
        <a href="#notes">Release notes</a>
      </ProjectShell>
    );
    const checkHeader = () => {
      for (const link of within(screen.getByRole('banner')).getAllByRole('link')) {
        expect(link).toHaveAttribute('draggable', 'false');
        expect(fireEvent.contextMenu(link)).toBe(true);
      }
    };
    checkHeader();
    expect(screen.getByRole('link', { name: 'Release notes' })).toHaveProperty('draggable', true);

    view.rerender(<NamespaceHeader owner="orbit" activeTab="settings" settingsHref="/settings" />);
    checkHeader();
    view.rerender(<ExploreHeader viewer="guest" view="discover" />);
    checkHeader();
  });

  it('shares one invitation read across navigation and removes the badge after decline', async () => {
    setSessionUser({ id: 'recipient', name: null, username: null });
    listReceivedCollaborationInvitations.mockResolvedValue({ invitations: [invitation] });
    declineCollaborationInvitation.mockResolvedValue(undefined);
    const view = render(
      <InvitationInboxProvider>
        <RepositoriesHeader />
      </InvitationInboxProvider>
    );
    expect(await screen.findByRole('link', { name: 'Invitations, pending' })).toHaveAttribute(
      'href',
      '/invitations'
    );

    view.rerender(
      <InvitationInboxProvider>
        <ExploreHeader viewer="member" view="browse" />
        <InvitationsPageContent />
      </InvitationInboxProvider>
    );
    expect(screen.getByRole('heading', { name: 'Orbit' })).toBeInTheDocument();
    expect(listReceivedCollaborationInvitations).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole('button', { name: 'Decline' }));
    expect(
      await screen.findByRole('heading', { name: 'No pending invitations' })
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Invitations' })).toBeInTheDocument();
    expect(declineCollaborationInvitation).toHaveBeenCalledExactlyOnceWith('invite-1');
    expect(listReceivedCollaborationInvitations).toHaveBeenCalledOnce();
  });

  it('exposes a loading status while a navigation link is pending', () => {
    linkStatus.pending = true;
    const view = render(<ExploreHeader viewer="member" view="discover" />);
    const browse = screen.getByRole('link', { name: /^Browse/ });
    expect(within(browse).getByRole('status')).toHaveTextContent('Opening page');
    linkStatus.pending = false;
    view.rerender(<ExploreHeader viewer="member" view="discover" />);
    expect(within(browse).queryByRole('status')).not.toBeInTheDocument();
  });

  it('ignores an invitation read that finishes after the account changes', async () => {
    setSessionUser({ id: 'first', name: null, username: null });
    let completeFirst!: (value: { invitations: (typeof invitation)[] }) => void;
    listReceivedCollaborationInvitations.mockReturnValueOnce(
      new Promise((resolve) => {
        completeFirst = resolve;
      })
    );
    render(
      <InvitationInboxProvider>
        <ExploreHeader viewer="member" view="discover" />
        <InvitationsPageContent />
      </InvitationInboxProvider>
    );
    expect(listReceivedCollaborationInvitations).toHaveBeenCalledOnce();

    act(() => setSessionUser({ id: 'second', name: null, username: null }));
    expect(
      await screen.findByRole('heading', { name: 'No pending invitations' })
    ).toBeInTheDocument();
    await act(async () => completeFirst({ invitations: [invitation] }));

    expect(screen.getByRole('heading', { name: 'No pending invitations' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Invitations' })).toBeInTheDocument();
    expect(listReceivedCollaborationInvitations).toHaveBeenCalledTimes(2);
  });

  it('finds a new invitation while the recipient keeps the page open', async () => {
    setSessionUser({ id: 'recipient', name: null, username: null });
    vi.useFakeTimers();
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const { unmount } = render(
      <InvitationInboxProvider>
        <ExploreHeader viewer="member" view="discover" />
      </InvitationInboxProvider>
    );
    try {
      expect(listReceivedCollaborationInvitations).toHaveBeenCalledTimes(1);
      listReceivedCollaborationInvitations.mockResolvedValueOnce({ invitations: [invitation] });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(listReceivedCollaborationInvitations).toHaveBeenCalledTimes(1);
      focus.mockReturnValue(true);
      await act(async () => window.dispatchEvent(new Event('focus')));
      expect(listReceivedCollaborationInvitations).toHaveBeenCalledTimes(2);
      expect(screen.getByRole('link', { name: 'Invitations, pending' })).toBeInTheDocument();
    } finally {
      unmount();
      focus.mockRestore();
      vi.useRealTimers();
    }
  });

  it('links home to t3x-dev when local auth is disabled', () => {
    vi.stubEnv('NEXT_PUBLIC_AUTH_DISABLED', 'true');

    render(<NamespaceHeader owner="t3x-dev" activeTab="repositories" settingsHref="/settings" />);

    expect(screen.getByRole('link', { name: 'T3X home' })).toHaveAttribute('href', '/t3x-dev');
    expect(screen.queryByRole('link', { name: 'Invitations' })).not.toBeInTheDocument();
    expect(listReceivedCollaborationInvitations).not.toHaveBeenCalled();
  });
  it('preserves the branch in Workspace and the exact draft in Schema from a classic tab', () => {
    const settingsHref = '/orbit/release/settings';
    render(
      <ProjectShell
        project={{ name: 'release', namespace: 'orbit', canonical_path: '/orbit/release' }}
        branch="feature/release"
        workspaceId="workspace_branch:feature/release"
        activeTab="workspaces"
      >
        Workspace content
      </ProjectShell>
    );

    const tabs = within(screen.getByRole('navigation', { name: 'Project views' }));
    expect(tabs.getAllByRole('link').map((link) => link.getAttribute('aria-label'))).toEqual([
      'State',
      'Schema',
      'Workspace',
      'Run',
      'Pull requests',
      'Community',
      'Settings',
    ]);
    expect(tabs.queryByRole('link', { name: 'Browse' })).not.toBeInTheDocument();
    expect(tabs.queryByRole('link', { name: 'Workspace Shell' })).toBeNull();
    expect(tabs.getByRole('link', { name: 'Workspace' })).toHaveAttribute(
      'href',
      '/orbit/release/branches/feature%2Frelease/workspace-shell'
    );
    const schema = new URL(
      tabs.getByRole('link', { name: 'Schema' }).getAttribute('href')!,
      'http://localhost'
    );
    expect(schema.pathname).toBe('/orbit/release/branches/feature%2Frelease/schemas');
    expect(schema.searchParams.has('branch')).toBe(false);
    expect(schema.searchParams.get('workspace')).toBe('workspace_branch:feature/release');
    const pullRequests = new URL(
      tabs.getByRole('link', { name: 'Pull requests' }).getAttribute('href')!,
      'http://localhost'
    );
    expect(pullRequests.pathname).toBe('/orbit/release/pull-requests');
    expect(pullRequests.searchParams.has('branch')).toBe(false);
    expect(pullRequests.searchParams.has('workspace')).toBe(false);
    expect(tabs.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', settingsHref);
    expect(tabs.getByRole('link', { name: 'Workspace' })).toHaveAttribute('aria-current', 'page');
    const globalNavigation = within(screen.getByRole('navigation', { name: 'Global' }));
    expect(globalNavigation.getByRole('link', { name: 'Discover' })).toHaveAttribute(
      'href',
      '/explore'
    );
    expect(globalNavigation.getByRole('link', { name: 'Browse' })).toHaveAttribute(
      'href',
      '/explore/browse'
    );
    expect(globalNavigation.getByRole('link', { name: 'Your repositories' })).toHaveAttribute(
      'href',
      '/repositories'
    );
    expect(
      globalNavigation.getAllByRole('link').every((link) => !link.hasAttribute('aria-current'))
    ).toBe(true);
  });

  it('keeps namespace settings and repository creation under the supplied owner', async () => {
    vi.stubEnv('NEXT_PUBLIC_AUTH_DISABLED', 'false');
    render(
      <NamespaceHeader
        owner="orbit-labs"
        activeTab="settings"
        settingsHref="/settings/provider-credentials?owner=orbit-labs"
        action={<RepositoryShortcut owner="orbit-labs" />}
        kind="Organization"
      />
    );

    const tabs = within(screen.getByRole('navigation', { name: 'Namespace navigation' }));
    expect(tabs.getByRole('link', { name: 'Repositories' })).toHaveAttribute('href', '/orbit-labs');
    expect(tabs.getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'href',
      '/settings/provider-credentials?owner=orbit-labs'
    );
    expect(tabs.getByRole('link', { name: 'Settings' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'New repository' })).toHaveAttribute(
      'href',
      '/orbit-labs/new'
    );
    expect(screen.getByRole('link', { name: 'Account settings' })).toHaveAttribute(
      'href',
      '/settings/profile'
    );
    expect(screen.getByRole('link', { name: 'T3X home' })).toHaveAttribute('href', '/');
  });

  it('uses the authenticated home resolver instead of the visible organization owner', () => {
    vi.stubEnv('NEXT_PUBLIC_AUTH_DISABLED', 'false');
    render(
      <NamespaceHeader owner="orbit-labs" activeTab="repositories" settingsHref="/settings" />
    );

    expect(screen.getByRole('link', { name: 'T3X home' })).toHaveAttribute('href', '/');
  });

  it('gives Discover and Browse global navigation without invented repository state', () => {
    render(<ExploreHeader viewer="member" view="discover" />);

    const globalNavigation = within(screen.getByRole('navigation', { name: 'Global' }));
    expect(globalNavigation.getByRole('link', { name: 'Discover' })).toHaveAttribute(
      'href',
      '/explore'
    );
    expect(globalNavigation.getByRole('link', { name: 'Discover' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(globalNavigation.getByRole('link', { name: 'Browse' })).toHaveAttribute(
      'href',
      '/explore/browse'
    );
    expect(globalNavigation.getByRole('link', { name: 'Browse' })).not.toHaveAttribute(
      'aria-current'
    );
    expect(globalNavigation.queryByRole('link', { name: 'Explore' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Commands' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Account settings' })).toHaveAttribute(
      'href',
      '/settings/profile'
    );
    expect(screen.queryByRole('navigation', { name: 'Project views' })).not.toBeInTheDocument();
    expect(screen.queryByText('Private')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Notifications preview')).not.toBeInTheDocument();
  });

  it('marks the aggregate repository directory as the current global destination', () => {
    render(<RepositoriesHeader />);

    expect(screen.getByRole('link', { name: 'Repositories' })).toHaveAttribute(
      'href',
      '/repositories'
    );
    expect(screen.getByRole('link', { name: 'Your repositories' })).toHaveAttribute(
      'href',
      '/repositories'
    );
    expect(screen.getByRole('link', { name: 'Your repositories' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(
      screen.queryByRole('navigation', { name: 'Namespace navigation' })
    ).not.toBeInTheDocument();
  });
});
