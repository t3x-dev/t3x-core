// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ConnectedApps } from '@/components/project/agent-access/ConnectedApps';
import type { ConnectedApp } from '@/domain/mcpDelegation';

const api = vi.hoisted(() => ({ list: vi.fn(), stop: vi.fn() }));
vi.mock('@/infrastructure/mcpDelegations', () => ({
  readConnectedApps: api.list,
  disconnectApp: api.stop,
}));
const project = (name: string) => ({ id: name, name });
const claude: ConnectedApp = {
  id: 'claude',
  clientName: 'Claude',
  mode: 'prepare',
  schemaWrite: true,
  allProjects: true,
  projects: [],
  expiresAt: '2027-01-05T00:00:00.000Z',
};
const codex: ConnectedApp = {
  ...claude,
  id: 'codex',
  clientName: 'Codex',
  mode: 'read',
  schemaWrite: false,
  allProjects: false,
  projects: ['A', 'B', 'C', 'D', 'E'].map(project),
};
beforeEach(() => vi.resetAllMocks());

it('refreshes the list on return from OAuth and names the granted branch', async () => {
  api.list.mockResolvedValueOnce({ apps: [] }).mockResolvedValue({
    apps: [
      {
        ...codex,
        mode: 'prepare',
        schemaWrite: false,
        writableBranch: 'docs/v2',
        projects: [project('A')],
      },
    ],
  });
  render(<ConnectedApps />);
  await waitFor(() => expect(api.list).toHaveBeenCalledOnce());
  fireEvent(document, new Event('visibilitychange'));
  const row = await screen.findByRole('listitem');
  expect(row).toHaveTextContent('A · Write State · Changes only on docs/v2');
  expect(api.stop).not.toHaveBeenCalled();
});

it('shows what each app can reach and disconnects only the chosen one', async () => {
  api.list.mockResolvedValueOnce({ apps: [claude, codex] }).mockResolvedValue({ apps: [codex] });
  render(<ConnectedApps />);
  const rows = await screen.findAllByRole('listitem');
  expect(within(rows[0]).getByText(/All my projects · Write State and Schema/)).toBeVisible();
  expect(within(rows[1]).getByText(/A, B, C and 2 more · Read/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Disconnect Claude' }));
  await waitFor(() => expect(screen.queryByText('Claude')).toBeNull());
  expect(api.stop.mock.calls).toEqual([['claude']]);
  expect(await screen.findByText('Codex')).toBeVisible();
});

it('keeps an app listed and explains when it could not be disconnected', async () => {
  api.list.mockResolvedValue({ apps: [claude] });
  api.stop.mockRejectedValue(new Error('Service unavailable.'));
  render(<ConnectedApps />);
  fireEvent.click(await screen.findByRole('button', { name: 'Disconnect Claude' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Service unavailable.');
  expect(screen.getByRole('button', { name: 'Disconnect Claude' })).toBeEnabled();
});

it('distinguishes a predefined client and metadata client with the same app name', async () => {
  const manual = { ...codex, id: 'grant-1', clientName: 'ChatGPT', clientId: 'codex' };
  const automatic = { ...manual, id: 'grant-2', clientId: 'https://chatgpt.com/oauth/client.json' };
  api.list
    .mockResolvedValueOnce({ apps: [automatic, manual] })
    .mockResolvedValue({ apps: [automatic] });
  render(<ConnectedApps />);
  expect(await screen.findByText(automatic.clientId)).toBeVisible();
  expect(screen.getByText(manual.clientId)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Disconnect ChatGPT (codex)' }));
  await waitFor(() => expect(api.stop.mock.calls).toEqual([['grant-1']]));
  expect(await screen.findByRole('button', { name: 'Disconnect ChatGPT' })).toBeEnabled();
});
