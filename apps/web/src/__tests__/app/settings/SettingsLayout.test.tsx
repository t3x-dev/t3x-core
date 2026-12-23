// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsLayout from '@/app/settings/layout';
import { useSettingsStore } from '@/store/settingsStore';

let mockPathname = '/settings';
let mockSearchParams = new URLSearchParams();
let activeNamespaceName: string | null = 'Orbit Labs';
let activeNamespaceSlug = 'orbit-labs';
const mockPush = vi.fn();

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useSearchParams: () => mockSearchParams,
  useRouter: () => ({ push: mockPush }),
}));

vi.mock('next/link', () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({
    children,
    href,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('@/hooks/shared/useSession', () => ({
  useSession: () => ({
    clear: vi.fn(),
  }),
}));

vi.mock('@/hooks/projects/useProjectDetail', () => ({
  useProjectDetail: () => ({
    loadProject: vi.fn().mockRejectedValue(new Error('not needed in layout test')),
  }),
}));

vi.mock('@/hooks/accounts/useNamespaceAccounts', () => ({
  useNamespaceAccounts: () => ({
    accounts: [
      {
        namespace: { kind: 'organization', slug: 'team-b', display_name: 'Team B' },
        authorized_actions: ['content:manage'],
      },
    ],
    activeAccount: activeNamespaceName
      ? {
          authorized_actions: ['project:edit'],
          namespace: {
            kind: 'organization',
            display_name: activeNamespaceName,
            slug: activeNamespaceSlug,
          },
        }
      : null,
  }),
}));

function renderLayout() {
  return render(
    <SettingsLayout>
      <div>Settings content</div>
    </SettingsLayout>
  );
}

describe('SettingsLayout', () => {
  beforeEach(() => {
    activeNamespaceName = 'Orbit Labs';
    activeNamespaceSlug = 'orbit-labs';
    mockPathname = '/settings';
    mockSearchParams = new URLSearchParams();
    mockPush.mockClear();
    useSettingsStore.setState({ designVariant: 'design1' });
  });

  it.each([
    'design1',
    'design2',
    'design3',
  ] as const)('disables native dragging on every %s settings navigation link', (designVariant) => {
    useSettingsStore.setState({ designVariant });
    renderLayout();
    const sidebar = screen.getByRole('complementary', { name: 'Settings navigation' });
    for (const link of within(sidebar).getAllByRole('link')) {
      expect(link).toHaveAttribute('draggable', 'false');
    }
  });

  it('keeps every settings group reachable from the horizontal navigation in design3', () => {
    useSettingsStore.setState({ designVariant: 'design3' });
    mockSearchParams = new URLSearchParams({ namespace: 'team-b', returnTo: '/team-b' });
    renderLayout();
    const sections = screen.getByRole('navigation', { name: 'Settings sections' });
    expect(within(sections).getByRole('link', { name: 'Personal' })).toHaveAttribute(
      'href',
      '/settings/profile?namespace=team-b&returnTo=%2Fteam-b'
    );
    expect(within(sections).getAllByRole('link')).toHaveLength(4);
    expect(within(sections).getByRole('link', { current: true })).toHaveTextContent('Team B');
    expect(screen.getByRole('link', { name: 'Members' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'API tokens' })).toBeNull();
  });

  it('keeps the requested namespace and directory return when navigating to Members', () => {
    activeNamespaceName = 'Team A';
    activeNamespaceSlug = 'team-a';
    mockSearchParams = new URLSearchParams({ namespace: 'team-b', returnTo: '/team-b' });

    renderLayout();

    expect(screen.getByRole('link', { name: 'Content snapshots' })).toHaveAttribute(
      'href',
      '/settings/content?namespace=team-b&returnTo=%2Fteam-b'
    );

    expect(screen.getByRole('link', { name: 'team-b' })).toHaveAttribute('href', '/team-b');
    expect(screen.getByText('Organization: Team B')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Members' })).toHaveAttribute(
      'href',
      '/settings/members?namespace=team-b&returnTo=%2Fteam-b'
    );
    fireEvent.change(screen.getByLabelText('Settings'), {
      target: { value: '/settings/members' },
    });
    expect(mockPush).toHaveBeenLastCalledWith(
      '/settings/members?namespace=team-b&returnTo=%2Fteam-b'
    );
  });

  it.each([
    '/settings',
    '/settings/members',
  ])('shows active account A on %s even when a stale owner B remains in the URL', (pathname) => {
    activeNamespaceName = 'Team A';
    activeNamespaceSlug = 'team-a';
    mockPathname = pathname;
    mockSearchParams = new URLSearchParams({ owner: 'team-b' });

    renderLayout();

    expect(screen.getByRole('link', { name: 'team-a' })).toHaveAttribute('href', '/team-a');
    expect(screen.queryByRole('link', { name: 'team-b' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Content snapshots' })).toBeNull();
    expect(screen.getByRole('link', { name: 'New repository' })).toHaveAttribute(
      'href',
      '/team-a/new'
    );
    expect(screen.getByRole('link', { name: 'Members' })).toHaveAttribute(
      'href',
      '/settings/members'
    );
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
  });

  it('keeps return context and a project filter when switching between automation pages', () => {
    mockPathname = '/settings/recipes';
    mockSearchParams = new URLSearchParams({
      owner: 'team-a',
      project: 'proj_test',
      returnTo: '/team-a/repo/workspaces',
      unrelated: 'ignored',
    });

    renderLayout();

    const href = screen.getByRole('link', { name: 'Webhooks' }).getAttribute('href') ?? '';
    const query = new URL(href, 'http://localhost').searchParams;
    expect(query.has('owner')).toBe(false);
    expect(query.get('project')).toBe('proj_test');
    expect(query.get('returnTo')).toBe('/team-a/repo/workspaces');
    expect(query.has('unrelated')).toBe(false);

    fireEvent.change(screen.getByLabelText('Settings'), {
      target: { value: '/settings/webhooks' },
    });
    expect(mockPush).toHaveBeenLastCalledWith(href);
    expect(screen.getByRole('link', { name: 'Usage' }).getAttribute('href')).not.toContain(
      'project='
    );
  });

  it('keeps account settings outside project navigation even with a legacy project parameter', () => {
    mockPathname = '/settings';
    mockSearchParams = new URLSearchParams('project=proj_test');

    renderLayout();

    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Project views' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Usage' })).toHaveAttribute('href', '/settings/usage');
    expect(screen.getByText('Automations')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Webhooks/i })).toHaveAttribute(
      'href',
      '/settings/webhooks'
    );
    expect(screen.getByRole('link', { name: /Recipes/i })).toHaveAttribute(
      'href',
      '/settings/recipes'
    );
  });

  it('uses the shared personal and organization navigation', () => {
    mockPathname = '/settings';
    mockSearchParams = new URLSearchParams();

    renderLayout();

    expect(screen.getByText('Personal')).toBeInTheDocument();
    expect(screen.getByText('Organization: Orbit Labs')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Profile/i })).toHaveAttribute(
      'href',
      '/settings/profile'
    );
    expect(screen.getByRole('link', { name: /Appearance/i })).toHaveAttribute(
      'href',
      '/settings/preferences'
    );
    expect(
      within(screen.getByRole('region', { name: 'Deployment' })).getByRole('link', {
        name: /Model access/i,
      })
    ).toHaveAttribute('href', '/settings/model-access');
    expect(screen.getByRole('link', { name: /Members/i })).toHaveAttribute(
      'href',
      '/settings/members'
    );
    expect(
      within(screen.getByRole('region', { name: 'Personal' })).getByRole('link', { name: 'Usage' })
    ).toHaveAttribute('href', '/settings/usage');
    expect(screen.queryByRole('link', { name: 'Provider credentials' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Help' })).toHaveAttribute('href', '/settings/help');
  });

  it('marks the current settings destination', () => {
    mockPathname = '/settings/usage';
    mockSearchParams = new URLSearchParams();

    renderLayout();

    expect(screen.getByRole('link', { name: 'Usage' })).toHaveAttribute('aria-current', 'page');
  });

  it('shows the selected namespace and preserves the API tokens compatibility route', () => {
    activeNamespaceName = 'New Team';
    mockPathname = '/settings/access';
    mockSearchParams = new URLSearchParams();

    renderLayout();

    expect(screen.getByText('Organization: New Team')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'API tokens' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    activeNamespaceName = 'Orbit Labs';
  });

  it('marks Members as the current organization destination', () => {
    mockPathname = '/settings/members';
    mockSearchParams = new URLSearchParams();

    renderLayout();

    expect(screen.getByRole('link', { name: /Members/i })).toHaveAttribute('aria-current', 'page');
  });

  it('marks Webhooks as the current automation destination', () => {
    mockPathname = '/settings/webhooks';
    mockSearchParams = new URLSearchParams('project=proj_test');

    renderLayout();

    expect(screen.getByRole('link', { name: /Webhooks/i })).toHaveAttribute('aria-current', 'page');
  });
});
