// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { NewRepositoryPage } from '@/components/project/NewRepositoryPage';

const mocks = vi.hoisted(() => ({
  query: '',
  create: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
  place: { owner: 'ana', foreign: false },
  read: vi.fn(),
  accounts: [] as { namespace: { slug: string } }[],
  setup: { pending: false, started: false, error: null as string | null },
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(mocks.query),
  useParams: () => ({ owner: 'ana' }),
  usePathname: () => '/ana/new',
  useRouter: () => ({ push: mocks.push, replace: mocks.replace }),
}));
vi.mock('@/components/project/NamespaceHeader', () => ({ NamespaceHeader: () => null }));
vi.mock('@/queries/projects', () => ({
  checkRepositoryName: async (_owner: string, name: string) => ({
    name: name.replaceAll(' ', '-'),
    changed: name.includes(' '),
    valid: Boolean(name),
    available: Boolean(name) && name !== 'recipes',
    message: name ? 'This name is taken.' : 'Enter a name.',
  }),
}));
vi.mock('@/hooks/accounts/useNewProjectOwner', () => ({
  useNewProjectOwner: () => mocks.place,
}));
vi.mock('@/hooks/accounts/useNamespaceAccounts', () => ({
  useNamespaceAccounts: () => ({ accounts: mocks.accounts }),
}));
vi.mock('@/hooks/projects/useRepositorySetup', () => ({
  useRepositorySetup: () => ({ create: mocks.create, ...mocks.setup }),
}));
vi.mock('@/hooks/explore/useExploreEditorPicks', () => ({
  useExploreEditorPicks: (_type: string, enabled: boolean) => ({
    data: enabled
      ? {
          items: [
            {
              kind: 'schema',
              item: {
                identity: { canonicalName: 't3x/weekly-meeting', displayName: 'Weekly meeting' },
              },
            },
          ],
        }
      : undefined,
  }),
}));
vi.mock('@/hooks/explore/useExploreData', () => ({ usePublicRepository: mocks.read }));

const use = {
  kind: 'template',
  name: 't3x/weekly-meeting',
  version: '1.0.0',
  hash: 'sha256:one',
  title: 'Weekly meeting',
  content: true,
  structure: true,
};
const node = (key: string, slots = {}, children: unknown[] = []) => ({ key, slots, children });
const trees = [
  node('meeting.yaml', { purpose: 'Agree on the week', day: 'Monday' }),
  node('weeks', {}, [node('2027-w01.yaml', { decided: 'Launch on Tuesday' })]),
];
const project = { project_id: 'p', name: 'new-project', canonical_path: '/ana/new-project' };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.query = '';
  mocks.accounts = [{ namespace: { slug: 'ana' } }];
  mocks.setup = { pending: false, started: false, error: null };
  mocks.create.mockResolvedValue({ project, workspaceId: 'w' });
  mocks.read.mockImplementation((_owner, _name, _branch, enabled) => ({
    data: enabled ? { use, values: { content: { trees } } } : undefined,
    loading: false,
    retry: vi.fn(),
  }));
});
async function press(name = 'Create project') {
  const button = screen.getByRole('button', { name });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
}

it('goes to the own account of a person who is only a guest at this one', async () => {
  mocks.place = { owner: 'leo', foreign: true };
  render(<NewRepositoryPage />);
  mocks.place = { owner: 'ana', foreign: false };
  expect(mocks.replace).toHaveBeenCalledWith('/leo/new');
});

it('makes an empty private project in one press', async () => {
  render(<NewRepositoryPage />);
  expect(screen.getByLabelText('Project name')).toHaveValue('new-project');
  expect(screen.getByRole('button', { name: 'Empty' })).toHaveAttribute('aria-pressed', 'true');
  // With one workspace there is no owner to choose.
  expect(screen.queryByRole('combobox', { name: 'Owner' })).toBeNull();
  await press();
  await waitFor(() => expect(mocks.push).toHaveBeenCalledWith('/ana/new-project?view=overview'));
  expect(mocks.create).toHaveBeenCalledWith({
    name: 'new-project',
    owner: 'ana',
    visibility: 'private',
  });
});

it('shows the files of an example by path and starts from it', async () => {
  render(<NewRepositoryPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Weekly meeting' }));
  expect(mocks.read).toHaveBeenLastCalledWith('t3x', 'weekly-meeting', undefined, true);
  expect(screen.getByLabelText('Project name')).toHaveValue('weekly-meeting');
  const files = within(screen.getByRole('list', { name: 'What is inside' })).getAllByRole(
    'listitem'
  );
  expect(files.map((file) => file.textContent)).toEqual([
    ' meeting.yamlPurpose, Day',
    ' weeks/2027-w01.yamlDecided',
  ]);
  fireEvent.click(screen.getByLabelText('Start empty, keep only the structure'));
  expect(files[0]).toHaveTextContent('meeting.yamlEmpty');
  await press();
  await waitFor(() =>
    expect(mocks.create).toHaveBeenCalledWith({
      name: 'weekly-meeting',
      owner: 'ana',
      visibility: 'private',
      source: use,
      withContent: false,
    })
  );
});

it('does not create an empty project when the chosen example cannot be read', async () => {
  const retry = vi.fn();
  mocks.read.mockReturnValue({ data: undefined, loading: false, error: 'No connection.', retry });
  render(<NewRepositoryPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Weekly meeting' }));
  expect(screen.getByRole('alert')).toHaveTextContent('No connection.');
  await waitFor(() => expect(screen.getByLabelText('Project name')).toHaveValue('weekly-meeting'));
  expect(screen.getByRole('button', { name: 'Create project' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalled();
});

it('offers the owner only to someone with more than one workspace', () => {
  mocks.accounts = [{ namespace: { slug: 'ana' } }, { namespace: { slug: 'team' } }];
  render(<NewRepositoryPage />);
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Owner' }), { key: 'Enter' });
  fireEvent.keyDown(screen.getByRole('option', { name: 'team' }), { key: 'Enter' });
  expect(screen.getByRole('combobox', { name: 'Owner' })).toHaveTextContent('team');
});

it('says what everyone can read before a project is made public', async () => {
  render(<NewRepositoryPage />);
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Who can see it' }), { key: 'Enter' });
  fireEvent.keyDown(screen.getByRole('option', { name: 'Everyone' }), { key: 'Enter' });
  expect(screen.getByText(/Anyone can read the introduction, values/)).toBeVisible();
  await press();
  await waitFor(() =>
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ visibility: 'public' }))
  );
});

it('keeps every choice after a failure and finishes the same project', async () => {
  mocks.setup = { pending: false, started: true, error: 'Permission denied' };
  render(<NewRepositoryPage />);
  expect(screen.getByRole('alert')).toHaveTextContent('Permission denied');
  expect(screen.getByLabelText('Project name')).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Weekly meeting' })).toBeDisabled();
  await press('Finish setup');
  await waitFor(() => expect(mocks.push).toHaveBeenCalledWith('/ana/new-project?view=overview'));
  expect(mocks.create).toHaveBeenCalledTimes(1);
});

it('returns to the exact Schema release that the person came from', async () => {
  mocks.query = new URLSearchParams({
    returnTo:
      '/explore?catalogName=team%2Fschema&catalogVersion=1.0.0&catalogHash=sha256%3Aabc&type=schemas',
  }).toString();
  render(<NewRepositoryPage />);
  expect(screen.queryByRole('group', { name: 'Start from' })).toBeNull();
  await press();
  await waitFor(() => expect(mocks.push).toHaveBeenCalled());
  const destination = new URL(mocks.push.mock.calls[0]![0], 'http://local');
  expect(destination.pathname).toBe('/explore');
  expect(Object.fromEntries(destination.searchParams)).toMatchObject({
    catalogName: 'team/schema',
    catalogVersion: '1.0.0',
    catalogHash: 'sha256:abc',
    studioTarget: 'p',
    workspace: 'w',
    branch: 'main',
  });
  expect(destination.searchParams.has('view')).toBe(false);
});

it('starts from a T3X file, and names the project after it', async () => {
  render(<NewRepositoryPage />);
  const file = new File(['zip'], 'Trip to the sea.t3x');
  fireEvent.change(screen.getByLabelText('Choose a T3X file'), { target: { files: [file] } });
  expect(screen.getByRole('button', { name: file.name })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('Everything in the file')).toBeVisible();
  // Spaces became hyphens, which is not the number that a taken name gets.
  expect(await screen.findByDisplayValue('Trip-to-the-sea')).toBeVisible();
  expect(screen.getByText('You can change it later.')).toBeVisible();
  await press();
  await waitFor(() =>
    expect(mocks.create).toHaveBeenCalledWith({
      name: 'Trip-to-the-sea',
      owner: 'ana',
      visibility: 'private',
      file,
    })
  );
  fireEvent.click(screen.getByRole('button', { name: 'Empty' }));
  expect(screen.queryByText('Everything in the file')).toBeNull();
});
