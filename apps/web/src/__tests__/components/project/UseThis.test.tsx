// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { UseThis } from '@/components/project/UseThis';

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  push: vi.fn(),
  taken: new Set<string>(),
  checked: [] as string[],
  accounts: { activeAccount: { namespace: { slug: 'ana' } }, accounts: [] } as object,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock('@/components/schemas/AddToStudio', () => ({ AddToStudio: () => <p>Choose a project</p> }));
vi.mock('@/commands/projects', () => ({ createProject: mocks.create }));
vi.mock('@/hooks/accounts/useNamespaceAccounts', () => ({
  useNamespaceAccounts: () => mocks.accounts,
}));
vi.mock('@/queries/projects', () => ({
  checkRepositoryName: async (owner: string, name: string) => {
    mocks.checked.push(owner);
    const available = !mocks.taken.has(name);
    return {
      name: name.replaceAll(' ', '-'),
      changed: name.includes(' '),
      valid: true,
      available,
      message: available ? null : 'This name is taken.',
    };
  },
}));

const template = { name: 't3x/care-checklist', version: '1.0.0', hash: 'sha256:one' };
const show = (content = true) => {
  const view = render(
    <UseThis
      title="Care checklist"
      source={{ ...template, kind: 'template', title: 'Care checklist', content, structure: true }}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Use this' }));
  return view;
};
const use = async () => {
  const button = screen.getByRole('button', { name: 'Create project' });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.taken.clear();
  mocks.create.mockResolvedValue({
    project_id: 'p1',
    name: 'care-checklist',
    namespace: 'ana',
    canonical_path: '/ana/care-checklist',
    created_at: '2026-12-29T00:00:00.000Z',
    visibility: 'private',
    metadata: null,
  });
});

it('copies the finished example ', async () => {
  show();
  await use();
  await waitFor(() => expect(mocks.push).toHaveBeenCalledWith(expect.stringMatching(/^\/ana\//)));
  expect(mocks.create).toHaveBeenCalledWith('care-checklist', undefined, 'ana', undefined, {
    template: { ...template, with_content: true },
  });
});

it('asks about a name only once it knows who the owner is', async () => {
  const known = mocks.accounts;
  mocks.checked.length = 0;
  mocks.accounts = { accounts: [], isLoading: true };
  const view = show();
  await new Promise((resolve) => setTimeout(resolve, 250));
  expect(mocks.checked).toEqual([]);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('button', { name: 'Create project' })).toBeDisabled();
  mocks.accounts = known;
  view.rerender(
    <UseThis
      title="Care checklist"
      source={{
        ...template,
        kind: 'template',
        title: 'Care checklist',
        content: true,
        structure: true,
      }}
    />
  );
  // The open window reads the accounts again.
  fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'mine' } });
  await use();
  await waitFor(() => expect(mocks.create).toHaveBeenCalled());
  expect(new Set(mocks.checked)).toEqual(new Set(['ana']));
});

it('keeps only the structure when asked, or when there is no example', async () => {
  const { unmount } = show();
  fireEvent.click(screen.getByLabelText('Start empty, keep only the structure'));
  await use();
  await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
  unmount();
  show(false);
  expect(screen.queryByRole('checkbox')).toBeNull();
  await use();
  await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2));
  for (const [, , , , options] of mocks.create.mock.calls)
    expect(options.template.with_content).toBe(false);
});

it('finds a free name by itself, but never changes a name the person typed', async () => {
  mocks.taken.add('care-checklist').add('care-checklist-2').add('Mine');
  show();
  const name = screen.getByLabelText('Project name');
  await waitFor(() => expect(name).toHaveValue('care-checklist-3'));
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.change(name, { target: { value: 'Mine' } });
  expect(await screen.findByRole('alert')).toHaveTextContent('This name is taken.');
  expect(name).toHaveValue('Mine');
  expect(screen.getByRole('button', { name: 'Create project' })).toBeDisabled();
  fireEvent.click(await screen.findByRole('button', { name: 'Use Mine-2' }));
  await use();
  await waitFor(() => expect(mocks.create).toHaveBeenCalled());
  expect(mocks.create.mock.calls[0]![0]).toBe('Mine-2');
});

it('says why nothing was created and lets the person try again', async () => {
  mocks.create.mockRejectedValueOnce(new Error('This template is not available.'));
  show();
  await use();
  expect(await screen.findByRole('alert')).toHaveTextContent('This template is not available.');
  expect(screen.getByRole('button', { name: 'Create project' })).toBeEnabled();
  expect(mocks.push).not.toHaveBeenCalled();
});

it('copies a public project, and has no Schema to add elsewhere', async () => {
  render(
    <UseThis
      title="kyoto"
      source={{ kind: 'project', projectId: 'p9', content: true, structure: false }}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Use this' }));
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(screen.queryByRole('tab', { name: 'A project you have' })).toBeNull();
  await use();
  await waitFor(() =>
    expect(mocks.create).toHaveBeenCalledWith('kyoto', undefined, 'ana', undefined, {
      copy: { project_id: 'p9', with_content: true },
    })
  );
});

it('adds a template to a project the person has', () => {
  show();
  fireEvent.click(screen.getByRole('tab', { name: 'A project you have' }));
  expect(screen.getByText('Choose a project')).toBeVisible();
});

it('asks a visitor to sign in first', () => {
  render(
    <UseThis
      title="kyoto"
      signInHref="/login"
      source={{ kind: 'project', projectId: 'p9', content: true, structure: true }}
    />
  );
  expect(screen.getByRole('link', { name: 'Use this' })).toHaveAttribute('href', '/login');
});
