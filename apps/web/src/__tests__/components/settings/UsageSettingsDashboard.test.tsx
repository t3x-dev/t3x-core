// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { UsageSettingsDashboard } from '@/components/settings/UsageSettingsDashboard';
import { clearQueryCache } from '@/hooks/shared/useQuery';
import type { AccountUsage } from '@/infrastructure/usage';

const getAccountUsage = vi.hoisted(() => vi.fn());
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
  getAccountUsage.mockReset().mockResolvedValue(usage);
});

const number = (label: string) => screen.getByText(label, { selector: 'dt' }).nextElementSibling;

it('shows all usage at once, and where AI was used', async () => {
  render(<UsageSettingsDashboard />);
  await waitFor(() => expect(number('AI tokens')).toHaveTextContent('2.4M'));
  expect(number('Storage')).toHaveTextContent('14.4 MB');
  expect(number('Repositories')).toHaveTextContent('2');
  expect(number('Connected app requests')).toHaveTextContent('1.2K');
  expect(
    screen.getByRole('button', { name: /T3X AI 2.4M tokens, 3 requests 1 repository/ })
  ).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText('Outside a repository')).toBeVisible();
  expect(screen.getByText('2M in, 400K out')).toBeVisible();
  // Nothing was checked, so there is nothing to open.
  expect(screen.queryByRole('button', { name: /Checks and runs/ })).toBeNull();
});

it('opens storage and connected apps in place', async () => {
  render(<UsageSettingsDashboard />);
  fireEvent.click(
    await screen.findByRole('button', { name: /Storage 14.4 MB now 2 repositories/ })
  );
  expect(screen.getByText('menu (deleted)')).toBeVisible();
  expect(screen.getByText('9.1 MB')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /Connected AI apps 1,242 requests 2 apps/ }));
  expect(screen.getByText('Removed app')).toBeVisible();
  expect(screen.queryByText('menu (deleted)')).toBeNull();
});

it('asks for the chosen period, and can retry after a failure', async () => {
  getAccountUsage.mockRejectedValueOnce(new Error('offline'));
  render(<UsageSettingsDashboard />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load usage.');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(number('Storage')).toHaveTextContent('14.4 MB'));
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.change(screen.getByRole('combobox', { name: 'Period' }), { target: { value: '7' } });
  await waitFor(() => expect(getAccountUsage).toHaveBeenLastCalledWith(7, expect.anything()));
});
