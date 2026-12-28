// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ read: vi.fn(), connect: vi.fn(), disconnect: vi.fn() }));
vi.mock('@/infrastructure/github', () => ({
  getGitHubConnection: api.read,
  connectGitHub: api.connect,
  disconnectGitHub: api.disconnect,
}));

import { GitHubSettingsPanel } from '@/components/settings/GitHubSettingsPanel';

const off = { connected: false, login: null, connected_at: null };
const on = { connected: true, login: 'octo', connected_at: '2026-12-28T00:00:00.000Z' };
beforeEach(() => vi.resetAllMocks());

it('connects with a hidden token and then disconnects', async () => {
  api.read.mockResolvedValue(off);
  api.connect.mockResolvedValue(on);
  api.disconnect.mockResolvedValue(off);
  render(<GitHubSettingsPanel />);
  const field = await screen.findByLabelText(/^GitHub key/);
  expect(field).toHaveAttribute('type', 'password');
  fireEvent.change(field, { target: { value: ' example ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
  expect(await screen.findByText('Connected as octo')).toBeVisible();
  expect(api.connect).toHaveBeenCalledExactlyOnceWith('example');
  fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
  expect(await screen.findByLabelText(/^GitHub key/)).toHaveValue('');
});

it('keeps the form and explains a token that GitHub refuses', async () => {
  api.read.mockResolvedValue(off);
  api.connect.mockRejectedValue(new Error('GitHub did not accept the key'));
  render(<GitHubSettingsPanel />);
  fireEvent.change(await screen.findByLabelText(/^GitHub key/), {
    target: { value: 'wrong' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
  expect(await screen.findByRole('alert')).toBeVisible();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Connect' })).toBeEnabled());
});
