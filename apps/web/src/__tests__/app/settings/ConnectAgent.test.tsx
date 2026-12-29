// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ConnectAgent } from '@/components/project/agent-access/ConnectAgent';

const writeText = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/shared/useClipboard', () => ({ useClipboard: () => ({ copy: writeText }) }));
const api = vi.hoisted(() => ({ choices: vi.fn(), save: vi.fn(), status: vi.fn() }));
vi.mock('@/infrastructure/mcpDelegations', () => ({
  readConnectionChoices: api.choices,
  saveConnectionSelection: api.save,
  readConnectionSelectionStatus: api.status,
  readConnectedApps: async () => ({ apps: [] }),
  disconnectApp: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

beforeEach(() => {
  vi.resetAllMocks();
  api.status.mockResolvedValue({ status: 'pending' });
  window.history.replaceState(null, '', '/settings/agent-access');
  api.choices.mockResolvedValue({
    clients: [{ id: 'registered', name: 'Editorial Agent' }],
    repositories: [{ id: 'project-one', name: 'Studio/Calendar' }],
  });
  api.save.mockResolvedValue({
    id: 'saved',
    expiresAt: '2030-11-26T12:00:00Z',
    launchUrl: null,
    resourceUrl: 'https://editorial.example.test/mcp',
  });
});

it('saves an explicit selection and names the manual connection action for this client', async () => {
  render(<ConnectAgent />);
  const repository = await screen.findByLabelText('Repository');
  expect(api.save).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Continue in client' })).toBeDisabled();
  fireEvent.change(repository, { target: { value: 'project-one' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue in client' }));
  expect(await screen.findByText(/Selection saved for Editorial Agent/)).toBeVisible();
  expect(screen.getByText('https://editorial.example.test/mcp')).toBeVisible();
  expect(screen.getByText(/On the T3X authorization page/)).toHaveTextContent('reference saved');
  expect(api.save).toHaveBeenCalledWith({
    projectId: 'project-one',
    clientId: 'registered',
    branch: '',
  });
});

it('copies the configured Codex command without creating a repository preselection', async () => {
  const url = 'https://editorial.example.test/mcp';
  api.choices.mockResolvedValue({
    resourceUrl: url,
    clients: [
      { id: 'https://chatgpt.com/oauth/codex/client.json', name: 'Codex', nativeLoopback: true },
    ],
    repositories: [{ id: 'project-one', name: 'Studio/Calendar' }],
  });
  writeText.mockResolvedValue(true);
  render(<ConnectAgent />);
  expect(await screen.findByText(url)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Use Codex CLI' }));
  fireEvent.click(screen.getByRole('button', { name: 'Copy Codex command' }));
  expect(await screen.findByText('Copied')).toBeVisible();
  expect(writeText).toHaveBeenCalledWith('codex mcp add t3x-remote --url ' + url);
  fireEvent.click(screen.getByRole('button', { name: 'Show server URL' }));
  expect(screen.getByText(url)).toBeVisible();
  expect(screen.queryByText('Copied')).toBeNull();
  expect(api.save).not.toHaveBeenCalled();
});

it('does not infer native Codex support from an app display name or legacy ID', async () => {
  api.choices.mockResolvedValue({
    resourceUrl: 'https://editorial.example.test/mcp',
    clients: [
      { id: 'codex', name: 'ChatGPT' },
      { id: 'other', name: 'Codex' },
    ],
    repositories: [{ id: 'project-one', name: 'Studio/Calendar' }],
  });
  render(<ConnectAgent />);
  expect(await screen.findByRole('button', { name: 'Copy server URL' })).toBeVisible();
  expect(screen.queryByText('Use Codex CLI')).toBeNull();
  fireEvent.click(screen.getByText('Advanced OAuth settings'));
  expect(screen.getByText('codex')).toBeVisible();
  expect(screen.getByText('codex').closest('div')).toHaveTextContent('ChatGPT');
  expect(screen.getByText('repository:read')).toBeVisible();
  expect(screen.getByText(/Leave the client secret empty/)).toBeVisible();
  fireEvent.click(screen.getByText('Choose a repository and branch first'));
  expect(screen.getByRole('combobox', { name: 'Agent' })).toBeVisible();
  expect(api.save).not.toHaveBeenCalled();
});

it('preserves the repository entry target and offers the registered launch destination', async () => {
  window.history.replaceState(null, '', '?projectId=project-one&branch=release%2Fv2');
  api.save.mockResolvedValue({
    id: 'saved',
    expiresAt: '2030-11-26T12:00:00Z',
    launchUrl: location.href + '#client-start',
  });
  render(<ConnectAgent />);
  expect(await screen.findByLabelText('Repository')).toBeDisabled();
  expect(screen.getByLabelText('Target branch')).toHaveValue('release/v2');
  fireEvent.click(screen.getByRole('button', { name: 'Continue in client' }));
  await waitFor(() => expect(location.hash).toBe('#client-start'));
  expect(api.save).toHaveBeenCalledWith({
    projectId: 'project-one',
    clientId: 'registered',
    branch: 'release/v2',
  });
});

it('keeps an unavailable repository entry from silently selecting another target', async () => {
  window.history.replaceState(null, '', '?projectId=unavailable');
  render(<ConnectAgent />);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'This repository is unavailable for delegation.'
  );
  expect(screen.queryByRole('button', { name: 'Continue in client' })).toBeNull();
  expect(api.save).not.toHaveBeenCalled();
});

it('recovers an expired browser selection without opening its client link or issuing another selection', async () => {
  api.status.mockResolvedValue({ status: 'expired' });
  api.save.mockResolvedValue({
    id: 'expired',
    expiresAt: new Date(0).toISOString(),
    launchUrl: location.href + '#closed',
  });
  render(<ConnectAgent />);
  fireEvent.change(await screen.findByLabelText('Repository'), {
    target: { value: 'project-one' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Continue in client' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('This selection expired');
  expect(location.hash).toBe('');
  expect(api.save).toHaveBeenCalledOnce();
});

it('checks the exact saved selection on return and links to its repository when used', async () => {
  window.history.replaceState(null, '', '?projectId=project-one&branch=release%2Fv2');
  render(<ConnectAgent />);
  fireEvent.click(await screen.findByRole('button', { name: 'Continue in client' }));
  expect(await screen.findByText(/Selection expires/)).toBeVisible();
  api.status.mockResolvedValue({ status: 'used' });
  fireEvent.focus(window);
  expect(
    await screen.findByText(/used to authorize Editorial Agent for Studio\/Calendar/)
  ).toBeVisible();
  expect(api.status).toHaveBeenLastCalledWith('saved', expect.any(AbortSignal));
  const href = screen
    .getByRole('link', { name: 'View repository Agent access' })
    .getAttribute('href')!;
  expect(href).toContain('project-one');
  expect(new URL(href, location.origin).searchParams.get('view')).toBe('agent-access');
  expect(screen.queryByText(/Selection expires/)).toBeNull();
});

it('distinguishes a failed status check from an unavailable selection and retries the read', async () => {
  api.status
    .mockRejectedValueOnce(new Error('Try again later.'))
    .mockResolvedValue({ status: 'unavailable' });
  window.history.replaceState(null, '', '?projectId=project-one');
  render(<ConnectAgent />);
  fireEvent.click(await screen.findByRole('button', { name: 'Continue in client' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not check this selection');
  fireEvent.click(screen.getByRole('button', { name: 'Retry status check' }));
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent('This selection is unavailable')
  );
  expect(api.save).toHaveBeenCalledOnce();
});

it('offers sign-in when the browser session expires before saving a selection', async () => {
  const ended = Object.assign(new Error('Sign in to T3X.'), { code: 'UNAUTHENTICATED' });
  api.choices
    .mockResolvedValueOnce({
      clients: [{ id: 'one', name: 'Agent' }],
      repositories: [{ id: 'p', name: 'Studio/Plan' }],
    })
    .mockRejectedValue(ended);
  api.save.mockRejectedValue(ended);
  window.history.replaceState(null, '', '?projectId=p&branch=main');
  render(<ConnectAgent />);
  fireEvent.click(await screen.findByRole('button', { name: 'Continue in client' }));
  const login = await screen.findByRole('link', { name: 'Sign in to continue' });
  expect(
    new URL(login.getAttribute('href')!, location.origin).searchParams.get('callbackUrl')
  ).toBe('/settings/agent-access?projectId=p&branch=main');
});
