// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import SettingsLayout from '@/app/settings/layout';

const state = vi.hoisted(() => ({
  pathname: '/settings',
  query: '',
  plan: null as null | object,
  operator: false,
  actions: ['content:manage'],
}));

vi.mock('next/navigation', () => ({
  usePathname: () => state.pathname,
  useSearchParams: () => new URLSearchParams(state.query),
}));
vi.mock('@/components/layout/AppHeaderControls', () => ({
  AppHeaderControls: () => null,
  appHomeHref: () => '/',
}));
vi.mock('@/components/deployment/DeploymentCapabilitiesProvider', () => ({
  useDeploymentCapabilities: () => ({ canAdministerProviderCredentials: state.operator }),
}));
vi.mock('@/components/settings/accountPlan', () => ({ useAccountPlan: () => state.plan }));
vi.mock('@/hooks/accounts/useNamespaceAccounts', () => {
  const account = (slug: string, authorized_actions: string[]) => ({
    namespace: { kind: 'organization', slug, display_name: slug },
    authorized_actions,
  });
  return {
    useNamespaceAccounts: () => ({
      accounts: [account('team-b', state.actions)],
      activeAccount: account('team-a', state.actions),
    }),
  };
});

const menu = () => within(screen.getByRole('navigation', { name: 'Settings' }));
const show = () =>
  render(
    <SettingsLayout>
      <p>Page</p>
    </SettingsLayout>
  );

beforeEach(() => {
  vi.unstubAllEnvs();
  Object.assign(state, {
    pathname: '/settings',
    query: '',
    plan: null,
    operator: false,
    actions: ['content:manage'],
  });
});

it('has one menu with every page, and marks the current one', () => {
  state.pathname = '/settings/members';
  show();
  expect(
    menu()
      .getAllByRole('link')
      .map((link) => [link.textContent, link.getAttribute('href')])
  ).toEqual([
    ['Overview', '/settings'],
    ['Account', '/settings/profile'],
    ['AI models', '/settings/providers'],
    ['Connections', '/settings/connections'],
    ['Members', '/settings/members'],
    ['Automations', '/settings/automations'],
    ['Published', '/settings/content'],
    ['Usage', '/settings/usage'],
  ]);
  expect(menu().getByRole('link', { current: 'page' })).toHaveTextContent('Members');
  for (const link of menu().getAllByRole('link'))
    expect(link).toHaveAttribute('draggable', 'false');
  expect(screen.getByRole('link', { name: 'team-a' })).toHaveAttribute('href', '/team-a');
  expect(screen.getByText('Page')).toBeVisible();
});

it('shows a page only to someone who can use it', () => {
  state.actions = [];
  state.operator = true;
  show();
  expect(menu().queryByRole('link', { name: 'Published' })).toBeNull();
  expect(menu().getByRole('link', { name: 'Server AI keys' })).toHaveAttribute(
    'href',
    '/settings/provider-credentials'
  );
});

it('has no members on a server without accounts', () => {
  vi.stubEnv('NEXT_PUBLIC_AUTH_DISABLED', 'true');
  show();
  expect(menu().queryByRole('link', { name: 'Members' })).toBeNull();
});

it('names the usage page after the plan when there is one', () => {
  state.plan = { name: 'Pro' };
  show();
  expect(menu().getByRole('link', { name: 'Usage and plan' })).toBeInTheDocument();
});

it('keeps the chosen workspace and the way back on every link', () => {
  state.query = 'namespace=team-b&returnTo=/team-b';
  show();
  expect(menu().getByRole('link', { name: 'Members' })).toHaveAttribute(
    'href',
    '/settings/members?namespace=team-b&returnTo=%2Fteam-b'
  );
  expect(screen.getByRole('link', { name: 'team-b' })).toHaveAttribute('href', '/team-b');
});

it('opens the menu with one button that names the current page', () => {
  state.pathname = '/settings/providers';
  show();
  const button = screen.getByRole('button', { name: 'AI models' });
  expect(button).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(button);
  expect(button).toHaveAttribute('aria-expanded', 'true');
});

it('leaves connecting an app a page of its own', () => {
  state.pathname = '/settings/agent-access';
  show();
  expect(screen.queryByRole('navigation', { name: 'Settings' })).toBeNull();
});
