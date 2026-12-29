// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ConnectionsSettings } from '@/components/settings/ConnectionsSettings';
import type { T3xApiKey } from '@/domain/apiKeys';

const DAY = 86_400_000;
const later = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const mocks = vi.hoisted(() => ({
  disconnectApp: vi.fn(),
  reload: vi.fn(),
  create: vi.fn(),
  revoke: vi.fn(),
  connectGitHub: vi.fn(),
  keys: [] as unknown[],
}));

vi.mock('@/hooks/access/useMcpDelegations', () => ({
  useConnectedApps: () => ({
    data: {
      apps: [
        {
          id: 'app-1',
          clientName: 'Claude',
          mode: 'review',
          allProjects: true,
          projects: [],
          writableBranch: null,
          expiresAt: null,
        },
        {
          id: 'app-2',
          clientName: 'Codex',
          mode: 'read',
          allProjects: false,
          projects: [{ id: 'p1', name: 'garden' }],
          writableBranch: null,
          expiresAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
        },
      ],
    },
    reload: mocks.reload,
    disconnect: mocks.disconnectApp,
  }),
}));
vi.mock('@/hooks/access/useApiKeys', () => ({
  useApiKeys: () => ({
    keys: mocks.keys,
    error: null,
    isLoading: false,
    refetch: vi.fn(),
    create: mocks.create,
    revoke: mocks.revoke,
  }),
}));
vi.mock('@/hooks/projects/useProjectDetail', () => ({
  useProjectDetail: () => ({ project: { name: 'garden' } }),
}));
vi.mock('@/hooks/settings/useGitHubConnection', () => ({
  useGitHubConnection: () => ({
    connection: { connected: false },
    busy: false,
    error: undefined,
    load: vi.fn(),
    connect: mocks.connectGitHub,
    disconnect: vi.fn(),
  }),
}));

const key: T3xApiKey = {
  id: 'key-1',
  key_prefix: 't3xk_1',
  name: 'Build server',
  project_id: 'p1',
  namespace_id: null,
  principal_kind: 'agent',
  credential_kind: 'agent',
  delegator_user_id: null,
  transition_scopes: ['transition:inspect', 'transition:commit:create'],
  expires_at: later(2.5),
  created_at: later(-5),
  last_used_at: null,
  revoked_at: null,
  revocation_reason: null,
};
const row = (name: string) => screen.getByText(name).closest('li')!;
async function choose(item: string) {
  fireEvent.keyDown(screen.getByRole('button', { name: 'Manage Build server' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.keys = [key, { ...key, id: 'key-2', name: 'Laptop', project_id: null, expires_at: null }];
});

it('lists apps, GitHub and keys, each with where it can go and its status', () => {
  render(<ConnectionsSettings />);
  expect(row('Claude')).toHaveTextContent('All repositories');
  expect(row('Codex')).toHaveTextContent(/garden.*2 days left/);
  expect(row('GitHub')).toHaveTextContent('Off');
  expect(row('Build server')).toHaveTextContent(/garden.*3 days left/);
  expect(row('Laptop')).toHaveTextContent(/All repositories.*Not used yet/);
});

it('asks before it disconnects an app', async () => {
  mocks.disconnectApp.mockResolvedValue(undefined);
  render(<ConnectionsSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Disconnect Claude' }));
  expect(mocks.disconnectApp).not.toHaveBeenCalled();
  fireEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Disconnect' })
  );
  await waitFor(() => expect(mocks.disconnectApp).toHaveBeenCalledWith('app-1'));
  await waitFor(() => expect(mocks.reload).toHaveBeenCalled());
});

it('closes the GitHub form only after GitHub accepts the key', async () => {
  mocks.connectGitHub.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  render(<ConnectionsSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Connect GitHub' }));
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByRole('button', { name: 'Connect' })).toBeDisabled();
  fireEvent.change(dialog.getByLabelText('GitHub key (personal access token)'), {
    target: { value: ' example ' },
  });
  fireEvent.click(dialog.getByRole('button', { name: 'Connect' }));
  await waitFor(() => expect(mocks.connectGitHub).toHaveBeenCalledWith('example'));
  expect(screen.getByRole('dialog')).toBeVisible();
  fireEvent.click(dialog.getByRole('button', { name: 'Connect' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('makes an agent key with the chosen rights and shows it once', async () => {
  mocks.create.mockResolvedValue({ ...key, key: 't3xk_once' });
  render(<ConnectionsSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'New key' }));
  const dialog = within(await screen.findByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('Key type'), { target: { value: 'agent' } });
  fireEvent.change(dialog.getByLabelText('Key name'), { target: { value: 'Bot' } });
  expect(dialog.getByRole('button', { name: 'Create key' })).toBeDisabled();
  fireEvent.change(dialog.getByLabelText('Project ID'), { target: { value: 'p1' } });
  fireEvent.click(dialog.getByLabelText('Create commits'));
  fireEvent.click(dialog.getByRole('button', { name: 'Create key' }));
  expect(await screen.findByText('t3xk_once')).toBeVisible();
  expect(mocks.create).toHaveBeenCalledWith({
    name: 'Bot',
    project_id: 'p1',
    principal_kind: 'agent',
    credential_kind: 'agent',
    expires_at: expect.any(String),
    transition_scopes: [
      'transition:inspect',
      'transition:propose',
      'transition:verify',
      'transition:commit:create',
    ],
  });
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(screen.queryByText('t3xk_once')).toBeNull());
});

it('renews a key with the rights it had, and asks before it revokes one', async () => {
  render(<ConnectionsSettings />);
  await choose('Renew');
  expect(await screen.findByLabelText('Key name')).toHaveValue('Build server');
  expect(screen.getByLabelText('Create commits')).toBeChecked();
  expect(screen.getByLabelText('Accept changes')).not.toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  await choose('Revoke key');
  expect(mocks.revoke).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('button', { name: 'Revoke key' }));
  await waitFor(() => expect(mocks.revoke).toHaveBeenCalledWith('key-1'));
});
