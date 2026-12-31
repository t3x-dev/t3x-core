// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { AgentConsent } from '@/components/project/agent-access/AgentConsent';
import type { DelegationConsent } from '@/domain/mcpDelegation';

const api = vi.hoisted(() => ({ read: vi.fn(), decide: vi.fn() }));
vi.mock('@/infrastructure/mcpDelegations', () => ({
  readDelegationConsent: api.read,
  decideDelegationConsent: api.decide,
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
const repo = { id: 'project-one', name: 'Studio/Calendar' };
const selected = {
  ...repo,
  branch: 'main',
  outcome: 'eligible' as const,
  detail: 'Can commit its changes after checks pass.',
};
const preview: DelegationConsent = {
  status: 'pending',
  previewVersion: 'preview-1',
  account: { id: 'user-one', name: 'Maya' },
  mode: 'commit',
  schemaWrite: true,
  days: 7,
  branchOnly: false,
  priorGrant: null,
  preselections: [],
  clientName: 'Editorial agent',
  repositories: [repo],
  repositoryLocked: true,
  severalAllowed: false,
  several: null,
  selected,
  scope: 'commit',
};

const access = (module: string) => screen.getByRole('combobox', { name: module });

beforeEach(() => {
  vi.resetAllMocks();
  window.history.replaceState(
    null,
    '',
    '/settings/agent-access/authorize?client_id=one&state=pending'
  );
  api.read.mockResolvedValue(preview);
  // Use an in-document callback in jsdom. The destination comes only from the server.
  api.decide.mockResolvedValue({ redirectTo: window.location.href + '#registered-client' });
});

it('displays the resolved client and locked repository with one confirmation', async () => {
  render(<AgentConsent />);
  expect(
    await screen.findByRole('heading', { name: 'Connect Editorial agent to T3X' })
  ).toBeVisible();
  expect(screen.getByText('Calendar')).toBeVisible();
  expect(screen.queryByText('Studio/Calendar')).toBeNull();
  expect(screen.queryByLabelText('Which project?')).toBeNull();
  for (const module of ['State', 'Schema', 'Pull requests'])
    expect(screen.getByRole('combobox', { name: module })).toHaveValue('write');
  expect(screen.getByText(/All branches · Rules for/)).toHaveTextContent(
    'All branches · Rules for main'
  );
  expect(screen.getByText('7 days')).not.toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
  await waitFor(() =>
    expect(api.decide).toHaveBeenCalledWith('client_id=one&state=pending', {
      decision: 'approve',
      previewVersion: 'preview-1',
      projectId: 'project-one',
      branch: 'main',
      mode: 'commit',
      schemaWrite: true,
      days: 7,
      branchOnly: false,
    })
  );
  await waitFor(() => expect(window.location.hash).toBe('#registered-client'));
});

it('shows the branch restriction even while advanced settings are closed', async () => {
  api.read.mockResolvedValue({ ...preview, branchOnly: true });
  render(<AgentConsent />);
  expect(await screen.findByText(/Changes only on/)).toHaveTextContent('Changes only on main');
  expect(screen.queryByText(/All branches · Rules for/)).toBeNull();
  expect(screen.getByText('7 days')).not.toBeVisible();
});

it('loads a picked repository and displays its independent reviewer before authorizing', async () => {
  api.read
    .mockResolvedValueOnce({ ...preview, repositoryLocked: false, selected: null })
    .mockResolvedValueOnce({
      ...preview,
      repositoryLocked: false,
      selected: {
        ...selected,
        outcome: 'protected',
        detail: 'Changes go in through a pull request.',
      },
      scope: 'prepare',
      mode: 'prepare',
    })
    .mockResolvedValueOnce({
      ...preview,
      repositoryLocked: false,
      scope: 'prepare',
      mode: 'read',
      schemaWrite: false,
      previewVersion: 'narrower',
      selected: { ...selected, detail: 'The requested access covers reading content and history.' },
    });
  render(<AgentConsent />);
  const picker = await screen.findByLabelText('Which project?');
  expect(screen.getByRole('option', { name: 'Calendar' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Connect' })).toBeDisabled();
  fireEvent.change(picker, { target: { value: repo.id } });
  expect(await screen.findByText('Changes go in through a pull request.')).toBeVisible();
  // The app asked for no more than proposals, so a person cannot give it more here.
  expect(within(access('Pull requests')).queryByRole('option', { name: 'Write' })).toBeNull();
  expect(access('State')).toHaveValue('write');
  fireEvent.change(access('State'), { target: { value: 'read' } });
  expect(
    await screen.findByText('The requested access covers reading content and history.')
  ).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
  await waitFor(() =>
    expect(api.decide).toHaveBeenCalledWith(
      'client_id=one&state=pending&projectId=project-one&requestedMode=read&schemaWrite=false',
      expect.objectContaining({
        mode: 'read',
        schemaWrite: false,
        projectId: repo.id,
        previewVersion: 'narrower',
      })
    )
  );
});

it('connects all projects, several projects or one, and approves exactly what is shown', async () => {
  const repositories = [repo, { id: 'project-two', name: 'Studio/Budget' }];
  const open = { ...preview, repositories, repositoryLocked: false, severalAllowed: true };
  api.read.mockImplementation(async (query: string) => {
    const params = new URLSearchParams(query);
    const projects = params.get('projects');
    return {
      ...open,
      previewVersion: 'preview:' + (projects ?? params.get('projectId') ?? 'none'),
      selected: params.get('projectId') ? selected : null,
      several: projects && {
        all: projects === 'all',
        projects: repositories.filter((item) => projects.split(',').includes(item.id)),
        detail: 'Access detail for ' + projects,
      },
    };
  });
  render(<AgentConsent />);
  const connect = () => screen.getByRole('button', { name: 'Connect' });
  expect(await screen.findByRole('radio', { name: /^Selected projects/ })).toBeChecked();
  expect(connect()).toBeDisabled();

  fireEvent.click(screen.getByRole('checkbox', { name: 'Calendar' }));
  expect(await screen.findByText('Can commit its changes after checks pass.')).toBeVisible();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Budget' }));
  expect(await screen.findByText('Access detail for project-one,project-two')).toBeVisible();
  expect(screen.getByText('2 selected')).toBeVisible();

  // Returning to the page checks the request again and keeps the choice.
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(await screen.findByText('Access detail for project-one,project-two')).toBeVisible();
  expect(screen.getByRole('checkbox', { name: 'Budget' })).toBeChecked();

  fireEvent.click(screen.getByRole('radio', { name: /^All my projects/ }));
  expect(await screen.findByText('Access detail for all')).toBeVisible();
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(screen.getByRole('link', { name: /disconnect Editorial agent/ })).toHaveAttribute(
    'href',
    '/settings/agent-access'
  );
  fireEvent.click(connect());
  await waitFor(() =>
    expect(api.decide).toHaveBeenCalledWith('client_id=one&state=pending&projects=all', {
      decision: 'approve',
      previewVersion: 'preview:all',
      projects: 'all',
      mode: 'commit',
      schemaWrite: true,
      days: 7,
    })
  );
});

it('can cancel before choosing a repository', async () => {
  api.read.mockResolvedValue({ ...preview, repositoryLocked: false, selected: null });
  render(<AgentConsent />);
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
  expect(api.decide).toHaveBeenCalledWith(
    'client_id=one&state=pending',
    expect.objectContaining({ decision: 'cancel' })
  );
});

it('keeps a refused request on the page, without trusting an incoming redirect', async () => {
  window.history.replaceState(
    null,
    '',
    '?client_id=unknown&redirect_uri=https%3A%2F%2Fexample.com'
  );
  api.read.mockRejectedValue(new Error('Unknown client.'));
  render(<AgentConsent />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Unknown client.');
  expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull();
  expect(api.decide).not.toHaveBeenCalled();
});

it('restores the exact consent request after a stale login session', async () => {
  api.read.mockRejectedValue(
    Object.assign(new Error('Sign in again.'), { code: 'UNAUTHENTICATED' })
  );
  render(<AgentConsent />);
  const retry = new URL(
    (await screen.findByRole('link', { name: 'Sign in to continue' })).getAttribute('href')!,
    location.origin
  );
  expect(retry.pathname).toBe('/login');
  expect(retry.searchParams.get('callbackUrl')).toBe(
    '/settings/agent-access/authorize?client_id=one&state=pending'
  );
});

it('shows the missing-policy limit for an organization and the first-Schema condition for an empty repository', async () => {
  api.read.mockResolvedValueOnce({
    ...preview,
    selected: {
      ...selected,
      outcome: 'draft_only',
      detail:
        'A repository administrator must configure a branch acceptance policy before a fixed Review.',
    },
  });
  const org = render(<AgentConsent />);
  expect(
    await screen.findByText(/administrator must configure a branch acceptance policy/)
  ).toBeVisible();
  expect(screen.getByRole('button', { name: 'Connect' })).toBeEnabled();
  org.unmount();
  api.read.mockResolvedValueOnce({
    ...preview,
    selected: { ...selected, detail: 'The first content commit needs a selected Schema.' },
  });
  render(<AgentConsent />);
  expect(
    await screen.findByText('The first content commit needs a selected Schema.')
  ).toBeVisible();
});

it('keeps the Schema prerequisite visible when a user narrows eligible changes to human review', async () => {
  api.read
    .mockResolvedValueOnce({
      ...preview,
      selected: { ...selected, readinessDetail: 'The first Schema needs your approval.' },
    })
    .mockResolvedValueOnce({
      ...preview,
      mode: 'prepare',
      selected: {
        ...selected,
        detail: 'You decide which changes to commit.',
        readinessDetail: 'The first Schema needs your approval.',
      },
    });
  render(<AgentConsent />);
  await screen.findByRole('button', { name: 'Connect' });
  fireEvent.change(access('Pull requests'), { target: { value: 'read' } });
  expect(await screen.findByText(/first Schema needs your approval/)).toHaveTextContent(
    'You decide which changes to commit.'
  );
  expect(screen.queryByText(/Can commit its changes after checks pass/)).toBeNull();
});

it('reloads a conflicting preview and stops decisions on the cancelled attempt', async () => {
  api.read.mockResolvedValueOnce(preview).mockResolvedValueOnce({
    ...preview,
    status: 'cancelled',
    previewVersion: null,
    selected: null,
  });
  api.decide.mockRejectedValueOnce(
    Object.assign(new Error('Changed.'), { code: 'PREVIEW_CONFLICT' })
  );
  render(<AgentConsent />);
  fireEvent.click(await screen.findByRole('button', { name: 'Connect' }));
  expect(await screen.findByText(/Authorization cancelled/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull();
  expect(api.decide).toHaveBeenCalledOnce();
});

it('withdraws the old preview while a changed writable scope is awaiting the server', async () => {
  let resolvePreview!: (preview: DelegationConsent) => void;
  const next = new Promise<DelegationConsent>((resolve) => {
    resolvePreview = resolve;
  });
  api.read.mockResolvedValueOnce(preview).mockReturnValueOnce(next);
  render(<AgentConsent />);
  fireEvent.click(await screen.findByText('Advanced settings'));
  fireEvent.change(screen.getByLabelText('Writable branches'), { target: { value: 'current' } });
  expect(screen.getByText('Checking this access…')).toBeVisible();
  expect(screen.queryByText(selected.detail)).toBeNull();
  expect(screen.getByRole('button', { name: 'Connect' })).toBeDisabled();
  await act(async () =>
    resolvePreview({ ...preview, branchOnly: true, previewVersion: 'single-branch' })
  );
  await waitFor(() => expect(screen.getByRole('button', { name: 'Connect' })).toBeEnabled());
  expect(screen.getByLabelText('Writable branches')).toHaveValue('current');
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
  await waitFor(() =>
    expect(api.decide.mock.lastCall?.[1]).toMatchObject({
      previewVersion: 'single-branch',
      branchOnly: true,
    })
  );
});

it('shows the receiving account and replacement and requires a deliberate choice of a saved selection', async () => {
  window.history.replaceState(null, '', '?client_id=one&task=private-instruction&useSelection=sel');
  api.read.mockResolvedValue({
    ...preview,
    priorGrant: { id: 'replacement', clientName: 'Editorial agent' },
    preselections: [{ id: 'sel', projectId: repo.id, repository: repo.name, branch: 'editorial' }],
  });
  render(<AgentConsent />);
  const saved = await screen.findByLabelText('Use this saved selection');
  expect(saved).toHaveValue('');
  expect(screen.getByText('Signed in as Maya')).toBeVisible();
  expect(screen.getByText(/replaces Editorial agent’s existing access to Calendar/)).toBeVisible();
  expect(screen.queryByText('private-instruction')).toBeNull();
  expect(api.read.mock.calls[0][0]).toBe('client_id=one');
  fireEvent.change(saved, { target: { value: 'sel' } });
  await waitFor(() => expect(api.read.mock.lastCall?.[0]).toBe('client_id=one&useSelection=sel'));
});

it('keeps the chosen action when the project changes and names an owner only for duplicates', async () => {
  const other = { id: 'project-two', name: 'user-1a2b/Notes' };
  const twin = { id: 'project-three', name: 'Archive/Calendar' };
  api.read.mockResolvedValue({
    ...preview,
    repositoryLocked: false,
    repositories: [repo, other, twin],
  });
  render(<AgentConsent />);
  const names = (await screen.findAllByRole('option')).map((option) => option.textContent);
  expect(names).toEqual(expect.arrayContaining(['Notes', 'Studio/Calendar', 'Archive/Calendar']));
  fireEvent.change(access('State'), { target: { value: 'read' } });
  await waitFor(() => expect(api.read.mock.lastCall?.[0]).toContain('requestedMode=read'));
  fireEvent.change(screen.getByLabelText('Which project?'), { target: { value: other.id } });
  await waitFor(() =>
    expect(api.read.mock.lastCall?.[0]).toBe(
      'client_id=one&state=pending&requestedMode=read&schemaWrite=false&projectId=project-two'
    )
  );
});

it('sets one module without changing the others, and ends Schema and Review with State', async () => {
  api.read.mockImplementation(async (query: string) => {
    const choices = new URLSearchParams(query);
    return {
      ...preview,
      mode: choices.get('requestedMode') ?? 'commit',
      schemaWrite: choices.get('schemaWrite') !== 'false',
    };
  });
  render(<AgentConsent />);
  await screen.findByRole('button', { name: 'Connect' });
  const set = async (module: string, value: string, expected: string[]) => {
    fireEvent.change(access(module), { target: { value } });
    const values = () =>
      ['State', 'Schema', 'Pull requests'].map((name) => (access(name) as HTMLSelectElement).value);
    expect(values()).toEqual(expected);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Connect' })).toBeEnabled());
    expect(values()).toEqual(expected);
  };
  await set('Schema', 'read', ['write', 'read', 'write']);
  await set('Pull requests', 'read', ['write', 'read', 'read']);
  await set('Schema', 'write', ['write', 'write', 'read']);
  await set('State', 'read', ['read', 'read', 'read']);
  await set('Pull requests', 'write', ['write', 'read', 'write']);
});
