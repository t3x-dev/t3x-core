// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { NewRepositoryPage } from '@/components/project/NewRepositoryPage';
import { useProjects } from '@/hooks/projects/useProjects';

vi.mock('@/queries/projects', () => ({
  checkRepositoryName: async (namespace: string, name: string) => ({
    name,
    valid: true,
    available: Boolean(name),
    namespace,
    canonical_path: `/${namespace}/${name}`,
  }),
}));
vi.mock('@/hooks/projects/useProjects', () => ({ useProjects: vi.fn() }));
function selectOption(label: string, option: string) {
  fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'Enter' });
  fireEvent.keyDown(screen.getByRole('option', { name: option, exact: true }), { key: 'Enter' });
}

const mocks = vi.hoisted(() => ({
  query: '',
  create: vi.fn(),
  push: vi.fn(),
  setup: { pending: false, started: false, error: null as string | null },
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(mocks.query),
  useParams: () => ({ owner: 't3x-dev' }),
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock('@/hooks/accounts/useNamespaceAccounts', () => ({
  useNamespaceAccounts: () => ({ accounts: [{ namespace: { slug: 'another-team' } }] }),
}));
vi.mock('@/hooks/shared/useProvidersList', () => ({
  useProvidersList: () => {
    throw new Error('Provider API unavailable; creation must not query it');
  },
}));
vi.mock('@/hooks/providers/useProviderCommands', () => ({
  useProviderCommands: () => {
    throw new Error('Creation must not test AI');
  },
}));
vi.mock('@/hooks/projects/useRepositorySetup', () => ({
  useRepositorySetup: () => ({ create: mocks.create, ...mocks.setup }),
}));
beforeEach(() => {
  vi.clearAllMocks();
  mocks.create.mockReset();
  mocks.query = '';
  mocks.setup = { pending: false, started: false, error: null };
});
it('shows General and Configuration with optional README and tags inputs but no uploads', () => {
  const { container } = render(<NewRepositoryPage />);
  for (const name of ['Owner', 'Visibility'])
    expect(screen.getByRole('combobox', { name })).toBeInTheDocument();
  expect(screen.getByLabelText('Description').tagName).toBe('INPUT');
  expect(screen.getByRole('region', { name: 'General' })).toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'Configuration' })).toBeInTheDocument();
  expect(screen.getByRole('switch', { name: 'Initialize README' })).not.toBeChecked();
  expect(screen.getByRole('switch', { name: 'Initialize PRD starter' })).not.toBeChecked();
  expect(screen.getByRole('textbox', { name: 'Tags', exact: true })).toBeInTheDocument();
  expect(container.querySelector('input[type="file"]')).toBeNull();
  expect(screen.queryByText(/\.gitignore|Add license/i)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Create repository' })).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent(
    'Your new repository opens in State Overview.'
  );
});
it('creates without AI and opens the canonical default branch State Overview', async () => {
  mocks.create.mockResolvedValue({
    project: { project_id: 'p', name: 'Catalog', canonical_path: '/another-team/Catalog' },
    workspaceId: 'workspace_branch:main',
    conversationId: 'c',
  });
  render(<NewRepositoryPage />);
  fireEvent.change(screen.getByLabelText('Repository name'), { target: { value: 'Catalog' } });
  selectOption('Owner', 'another-team');
  selectOption('Visibility', 'Public');
  expect(screen.getByText(/Anyone can read the introduction and README/)).toBeVisible();
  selectOption('Visibility', 'Unlisted');
  expect(screen.getByText(/Opening a direct link requires repository access/)).toBeVisible();
  expect(screen.queryByLabelText('Connection')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Model')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Upload files')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Test' })).not.toBeInTheDocument();
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Create repository' })).toBeEnabled()
  );
  fireEvent.click(screen.getByRole('button', { name: 'Create repository' }));
  await waitFor(() =>
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Catalog',
        owner: 'another-team',
        visibility: 'unlisted',
      })
    )
  );
  expect(mocks.create.mock.calls[0][0]).not.toHaveProperty('provider');
  expect(mocks.create.mock.calls[0][0]).not.toHaveProperty('files');
  expect(mocks.create.mock.calls[0][0]).not.toHaveProperty('schema');
  expect(mocks.create.mock.calls[0][0]).not.toHaveProperty('readme');
  expect(mocks.create.mock.calls[0][0]).toMatchObject({ initializeReadme: false, tags: [] });
  expect(mocks.push).toHaveBeenCalledWith('/another-team/Catalog?view=overview');
});
it('keeps a partially created repository locked and allows setup retry', async () => {
  mocks.setup.started = true;
  mocks.setup.error = 'Repository created; retry to finish setup. Permission denied';
  mocks.create.mockResolvedValue({
    project: { project_id: 'p', name: 'Catalog', canonical_path: '/t3x-dev/Catalog' },
    workspaceId: 'workspace_branch:main',
    conversationId: 'c',
  });
  render(<NewRepositoryPage />);
  expect(screen.getByRole('alert')).toHaveTextContent('Permission denied');
  expect(screen.getByLabelText('Repository name')).toBeDisabled();
  expect(screen.getByLabelText('Owner')).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Retry setup' })).toBeEnabled();
  expect(screen.getByRole('status')).toHaveTextContent('Retry setup to open State Overview.');
  fireEvent.click(screen.getByRole('button', { name: 'Retry setup' }));
  await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
  expect(mocks.push).toHaveBeenCalledWith('/t3x-dev/Catalog?view=overview');
});

it.each([
  ['', 'Opening State Overview'],
  [
    new URLSearchParams({ returnTo: '/explore?type=schemas' }).toString(),
    'Returning to your Schema source',
  ],
])('announces successful setup without offering another retry (%s)', (query, destination) => {
  mocks.query = query;
  mocks.setup.started = true;
  render(<NewRepositoryPage />);
  expect(screen.getByRole('status')).toHaveTextContent(`Repository created. ${destination}…`);
  expect(screen.getByRole('button', { name: 'Opening…' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Retry setup' })).not.toBeInTheDocument();
});

it('adds and removes hashtag chips and submits unfinished input with README initialization', async () => {
  mocks.create.mockResolvedValue({
    project: { project_id: 'p', name: 'Final-Name', canonical_path: '/t3x-dev/Final-Name' },
    workspaceId: 'workspace_branch:main',
    conversationId: 'c',
  });
  render(<NewRepositoryPage />);
  fireEvent.change(screen.getByLabelText('Repository name'), { target: { value: 'Final-Name' } });
  fireEvent.click(screen.getByRole('switch', { name: 'Initialize README' }));
  fireEvent.click(screen.getByRole('switch', { name: 'Initialize PRD starter' }));
  const input = screen.getByRole('textbox', { name: 'Tags', exact: true });
  for (const tag of [' 中文 ', 'Dev', '中文', 'Remove me', '#Existing']) {
    fireEvent.change(input, { target: { value: tag } });
    fireEvent.keyDown(input, { key: 'Enter' });
  }
  fireEvent.click(screen.getByRole('button', { name: 'Remove tag Remove me' }));
  expect(screen.getByLabelText('Selected tags')).toHaveTextContent('中文Dev#Existing');
  expect(screen.getByLabelText('Selected tags')).not.toHaveTextContent('##Existing');
  expect(mocks.create).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: 'case' } });
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Create repository' })).toBeEnabled()
  );
  fireEvent.click(screen.getByRole('button', { name: 'Create repository' }));
  await waitFor(() =>
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        initializeReadme: true,
        starter: 'prd-v1',
        tags: ['中文', 'Dev', '#Existing', 'case'],
      })
    )
  );
  expect(mocks.push).toHaveBeenCalledWith('/t3x-dev/Final-Name?view=overview');
});

it('keeps IME confirmation separate from adding tags and validates the pending tag', async () => {
  render(<NewRepositoryPage />);
  fireEvent.change(screen.getByLabelText('Repository name'), { target: { value: 'Catalog' } });
  const input = screen.getByRole('textbox', { name: 'Tags', exact: true });
  fireEvent.change(input, { target: { value: '中文' } });
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
  expect(input).toHaveValue('中文');
  expect(screen.queryByLabelText('Selected tags')).toBeNull();
  fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
  expect(input).toHaveValue('中文');
  fireEvent.click(screen.getByRole('button', { name: 'Add tag', exact: true }));
  expect(input).toHaveValue('');
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Create repository' })).toBeEnabled()
  );
  fireEvent.change(input, { target: { value: '中'.repeat(65) } });
  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByRole('button', { name: 'Add tag', exact: true })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Create repository' })).toBeDisabled();
  fireEvent.change(input, { target: { value: '中'.repeat(64) } });
  expect(screen.getByRole('button', { name: 'Create repository' })).toBeEnabled();
});

it('returns a newly created project to the exact Explore release without applying it', async () => {
  mocks.query = new URLSearchParams({
    returnTo:
      '/explore?catalogName=team%2Fschema&catalogVersion=1.0.0&catalogHash=sha256%3Aabc&type=schemas',
  }).toString();
  mocks.create.mockResolvedValue({
    project: { project_id: 'new-project', name: 'new-project' },
    workspaceId: 'workspace:main',
    conversationId: 'chat',
  });
  render(<NewRepositoryPage />);
  expect(screen.getByRole('status')).toHaveTextContent(
    'After creation, return to your Schema source.'
  );
  fireEvent.change(screen.getByLabelText(/Repository name/), { target: { value: 'new-project' } });
  await waitFor(() =>
    expect(screen.getByRole('button', { name: /Create repository/ })).toBeEnabled()
  );
  fireEvent.click(screen.getByRole('button', { name: /Create repository/ }));
  await waitFor(() => expect(mocks.push).toHaveBeenCalled());
  const destination = new URL(mocks.push.mock.calls[0][0], 'http://local');
  expect(destination.pathname).toBe('/explore');
  expect(destination.searchParams.get('catalogName')).toBe('team/schema');
  expect(destination.searchParams.get('catalogVersion')).toBe('1.0.0');
  expect(destination.searchParams.get('catalogHash')).toBe('sha256:abc');
  expect(destination.searchParams.get('studioTarget')).toBe('new-project');
  expect(destination.searchParams.get('workspace')).toBe('workspace:main');
  expect(destination.searchParams.get('branch')).toBe('main');
  expect(destination.searchParams.has('view')).toBe(false);
});

it('loads existing tags for the chosen owner only when requested and retains unfinished input', async () => {
  vi.mocked(useProjects).mockReturnValue({
    projects: [{ project_id: 'existing', repository_profile: { tags: ['#中文', 'Dev', 'dev'] } }],
    loading: false,
    error: null,
    refresh: vi.fn(),
  } as unknown as ReturnType<typeof useProjects>);
  render(<NewRepositoryPage />);
  expect(useProjects).not.toHaveBeenCalled();
  selectOption('Owner', 'another-team');
  fireEvent.change(screen.getByLabelText('Repository name'), { target: { value: 'Catalog' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Tags', exact: true }), {
    target: { value: 'unfinished' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Choose existing tags' }));
  expect(useProjects).toHaveBeenCalledWith(20, 'another-team', 'on-demand', { tagSearch: '' });
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search tags' }), {
    target: { value: '中文' },
  });
  expect(useProjects).toHaveBeenLastCalledWith(20, 'another-team', 'on-demand', {
    tagSearch: '中文',
  });
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search tags' }), {
    target: { value: '' },
  });
  fireEvent.click(screen.getByRole('checkbox', { name: '#中文', exact: true }));
  expect(screen.queryByRole('checkbox', { name: 'dev', exact: true })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Dev', exact: true }));
  expect(screen.getByRole('checkbox', { name: 'Dev', exact: true })).toBeChecked();
  fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Search tags' }), { key: 'Escape' });
  expect(screen.getByRole('textbox', { name: 'Tags', exact: true })).toHaveValue('unfinished');
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Create repository' })).toBeEnabled()
  );
  fireEvent.click(screen.getByRole('button', { name: 'Create repository' }));
  await waitFor(() =>
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        owner: 'another-team',
        tags: ['#中文', 'Dev', 'unfinished'],
      })
    )
  );
});
