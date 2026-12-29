// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { AccountMenu } from '@/components/layout/AccountMenu';
import { SettingsOverview } from '@/components/settings/SettingsOverview';

const state = vi.hoisted(() => ({
  plan: null as null | undefined | object,
  identity: { name: 'Dana Reed', photo: null, local: false },
  clear: vi.fn(),
  setTheme: vi.fn(),
}));
vi.mock('next-themes', () => ({
  useTheme: () => ({ theme: 'system', setTheme: state.setTheme }),
}));
vi.mock('@/components/settings/accountPlan', async (original) => ({
  ...(await original<object>()),
  useAccountPlan: () => state.plan,
  usePlanUse: () => state.plan,
}));
vi.mock('@/hooks/shared/useSession', () => ({ useSession: () => ({ clear: state.clear }) }));
vi.mock('@/hooks/accounts/useAccountIdentity', () => ({
  useAccountIdentity: () => state.identity,
}));
vi.mock('@/hooks/settings/useSettingsNamespace', () => ({
  useSettingsNamespace: () => ({
    account: {
      namespace: { namespace_id: 'n1', slug: 'dana' },
      authorized_actions: ['namespace:members:read', 'namespace:invitations:manage'],
    },
    requested: 'dana',
  }),
}));
vi.mock('@/hooks/settings/useAccountUsage', () => ({
  useAccountUsage: () => ({
    data: {
      ai: { summary: [], total: { requests: 1, input_tokens: 2_000_000, output_tokens: 400_000 } },
      storage: { total: 14_400_000, repositories: [{ deleted: false }, { deleted: true }] },
    },
    error: null,
  }),
}));
vi.mock('@/hooks/settings/useDefaultModel', () => ({
  useDefaultModel: () => ({ data: 'gpt-5.4', isLoading: false }),
}));
vi.mock('@/hooks/access/useApiKeys', () => ({
  useApiKeys: () => ({
    keys: [{ expires_at: new Date(Date.now() + 86_400_000).toISOString() }, { expires_at: null }],
  }),
}));
vi.mock('@/hooks/access/useMcpDelegations', () => ({
  useConnectedApps: () => ({ data: { apps: [{ expiresAt: null }] } }),
}));
vi.mock('@/hooks/settings/useAutomations', () => ({
  useAutomations: () => ({ data: { recipes: [{ enabled: false }], webhooks: [{ active: true }] } }),
}));
vi.mock('@/hooks/accounts/useNamespaceCollaboration', () => ({
  useNamespaceCollaboration: () => ({
    membersQuery: { data: { members: [{}, {}] } },
    invitationsQuery: { data: { invitations: [{ status: 'pending' }, { status: 'revoked' }] } },
  }),
}));

const PLAN = {
  name: 'Pro',
  paid: true,
  ai: { month: 0.348, resets: '2027-01-01T00:00:00Z' },
  privateRepositories: { used: 12, limit: 100 },
  storage: { used: 212e6, limit: 1e9 },
};
const row = (name: string) => screen.getByRole('link', { name: `Open ${name}` }).closest('li')!;

beforeEach(() => {
  vi.clearAllMocks();
  state.plan = null;
  state.identity = { name: 'Dana Reed', photo: null, local: false };
});

it('gives every page one line with what matters and a way in', () => {
  render(<SettingsOverview />);
  expect(screen.getByRole('region', { name: 'AI use' })).toHaveTextContent('2.4M');
  expect(row('Repositories')).toHaveTextContent('1');
  expect(row('Storage')).toHaveTextContent('14.4 MB');
  expect(row('AI models')).toHaveTextContent('GPT-5.4');
  expect(row('Connections')).toHaveTextContent(/1 app, 2 API keys.*1 to renew/);
  expect(row('Members')).toHaveTextContent(/2 people.*1 invited/);
  expect(row('Automations')).toHaveTextContent(/2.*1 off/);
  expect(screen.getByRole('link', { name: 'Open Members' })).toHaveAttribute(
    'href',
    '/settings/members?namespace=dana'
  );
});

it('shows the plan, and the AI limit without a number', () => {
  state.plan = PLAN;
  const view = render(<SettingsOverview />);
  expect(screen.getByRole('region', { name: 'Account' })).toHaveTextContent('Pro');
  expect(screen.getByRole('region', { name: 'AI use' })).toHaveTextContent('Plenty left');
  expect(row('Private repositories')).toHaveTextContent('12 of 100');
  expect(row('Storage')).toHaveTextContent('212 MB of 1 GB');
  expect(view.container).not.toHaveTextContent(/token|2\.4M/i);
});

it('never shows a number of tokens while the plan is still being read', () => {
  state.plan = undefined;
  const view = render(<SettingsOverview />);
  expect(screen.getByRole('region', { name: 'AI use' })).toHaveTextContent('AI this month');
  expect(row('Private repositories')).toHaveTextContent('…');
  expect(view.container).not.toHaveTextContent(/token|2\.4M/i);
});

it('says so when the plan has no AI, and shows no limit where there is none', () => {
  state.plan = { ...PLAN, ai: undefined, privateRepositories: { used: 12, limit: null } };
  render(<SettingsOverview />);
  expect(screen.getByRole('region', { name: 'AI use' })).toHaveTextContent('Not switched on yet');
  expect(row('Private repositories')).toHaveTextContent('12');
  expect(row('Private repositories')).not.toHaveTextContent('of');
});

it('has no members on a server without accounts', () => {
  state.identity = { name: 'Local user', photo: null, local: true };
  render(<SettingsOverview />);
  expect(screen.getByRole('region', { name: 'Account' })).toHaveTextContent('This server');
  expect(screen.queryByRole('link', { name: 'Open Members' })).toBeNull();
});

it('opens the account menu with the plan, the theme and the way out', async () => {
  state.plan = PLAN;
  render(<AccountMenu />);
  fireEvent.keyDown(screen.getByRole('button', { name: 'Account menu' }), { key: 'Enter' });
  const menu = await screen.findByRole('menu');
  expect(menu).toHaveTextContent('Dana ReedPro');
  expect(screen.getByRole('menuitem', { name: 'Settings' })).toHaveAttribute('href', '/settings');
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'Dark' }));
  expect(state.setTheme).toHaveBeenCalledWith('dark');
  expect(menu).toBeVisible();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
  expect(state.clear).toHaveBeenCalledOnce();
});
