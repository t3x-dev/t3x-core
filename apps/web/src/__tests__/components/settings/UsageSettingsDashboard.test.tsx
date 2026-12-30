// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { UsageSettingsDashboard } from '@/components/settings/UsageSettingsDashboard';
import { clearQueryCache } from '@/hooks/shared/useQuery';
import type { AccountUsage } from '@/infrastructure/usage';

const getAccountUsage = vi.hoisted(() => vi.fn());
const plan = vi.hoisted(() => ({
  current: null as null | undefined | object,
  account: null as null | object,
}));
vi.mock('@/components/settings/accountPlan', async (original) => ({
  ...(await original<object>()),
  usePlanUse: () => plan.current,
  useAccountPlan: () => plan.account,
  PlanCard: () => <p>Plan card</p>,
}));
vi.mock('@/infrastructure/usage', () => ({ getAccountUsage }));

const count = (input_tokens: number, output_tokens: number) => ({
  requests: 1,
  input_tokens,
  output_tokens,
});
const usage: AccountUsage = {
  ai: {
    summary: [],
    total: { requests: 3, input_tokens: 2_000_000, output_tokens: 400_000 },
    by_model: [{ model: 'gpt-6-luna', ...count(2_000_000, 400_000) }],
    by_project: [
      { project_id: 'p1', name: 'japan-trip', ...count(2_000_000, 300_000) },
      { project_id: null, name: null, ...count(0, 100_000) },
    ],
  },
  storage: {
    total: 14_400_000,
    repositories: [
      {
        project_id: 'p1',
        name: 'japan-trip',
        deleted: false,
        files: 9_100_000,
        chats: 1_100_000,
        history: 0,
        total: 10_200_000,
      },
      {
        project_id: 'p2',
        name: 'menu',
        deleted: true,
        files: 0,
        chats: 0,
        history: 4_200_000,
        total: 4_200_000,
      },
      { project_id: 'p3', name: 'empty', deleted: false, files: 0, chats: 0, history: 0, total: 0 },
    ],
  },
  connected_apps: [
    { key_id: 'a', name: 'Claude', client_id: 'claude', requests: 1_240 },
    { key_id: 'b', name: null, client_id: null, requests: 2 },
  ],
  checks: [],
};

beforeEach(() => {
  clearQueryCache();
  plan.current = null;
  plan.account = null;
  getAccountUsage.mockReset().mockResolvedValue(usage);
});

const row = (name: string) => screen.getByText(name).closest('li')!;
const open = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name: `Details of ${name}` }));

it('shows every kind of use in one list, and the parts in place', async () => {
  render(<UsageSettingsDashboard />);
  await screen.findByText('AI tokens');
  expect(row('AI tokens')).toHaveTextContent('2.4M');
  expect(row('Repositories')).toHaveTextContent('2');
  expect(row('Storage')).toHaveTextContent('14.4 MB');
  expect(row('Connected AI apps')).toHaveTextContent('1,242 requests');
  // Nothing was checked, so there is nothing to open.
  expect(screen.queryByRole('button', { name: 'Details of Checks and runs' })).toBeNull();

  open('AI tokens');
  expect(screen.getByText('Outside a repository')).toBeVisible();
  open('Storage');
  expect(screen.queryByText('Outside a repository')).toBeNull();
  expect(screen.getByText('menu (deleted)')).toBeVisible();
  open('Connected AI apps');
  expect(screen.getByText('Removed app')).toBeVisible();
});

it('shows the AI limit as a bar with words when there is a plan, and never a number', async () => {
  plan.current = {
    ai: { month: 0.348, today: 0.004, resets: '2027-01-01T12:00:00Z' },
    privateRepositories: { used: 12, limit: 100 },
    people: { used: 2, limit: 3 },
    storage: { used: 212e6, limit: 1e9 },
  };
  plan.account = { name: 'Free', paid: false };
  const view = render(<UsageSettingsDashboard />);
  await screen.findByText('AI this month');
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Your use on Free');
  expect(row('AI today')).toHaveTextContent('Plenty left');
  expect(row('AI this month')).toHaveTextContent('Plenty left');
  expect(row('AI this month')).not.toHaveTextContent('%');
  expect(screen.getByRole('img', { name: 'Plenty left, 34% used' })).toBeVisible();
  expect(row('AI this month')).toHaveTextContent('Resets 1 January');
  expect(row('Private repositories')).toHaveTextContent('12 of 100');
  expect(row('People you share with')).toHaveTextContent('2 of 3');
  expect(row('Storage')).toHaveTextContent('212 MB of 1 GB');
  open('AI this month');
  expect(screen.getByText('95%')).toBeVisible();
  expect(view.container).not.toHaveTextContent(/token|2\.[34]M/i);
});

it('leaves everything to the plan card while the plan is not known', async () => {
  plan.current = undefined;
  const view = render(<UsageSettingsDashboard />);
  await waitFor(() => expect(getAccountUsage).toHaveBeenCalled());
  expect(view.container).toHaveTextContent(/^Plan card$/);
});

it('asks for the chosen period, and can retry after a failure', async () => {
  getAccountUsage.mockRejectedValueOnce(new Error('offline'));
  render(<UsageSettingsDashboard />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load usage.');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('14.4 MB')).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.change(screen.getByRole('combobox', { name: 'Period' }), { target: { value: '7' } });
  await waitFor(() => expect(getAccountUsage).toHaveBeenLastCalledWith(7, expect.anything()));
});
