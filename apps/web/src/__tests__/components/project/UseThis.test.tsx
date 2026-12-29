// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { UseThis } from '@/components/project/UseThis';

const mocks = vi.hoisted(() => ({ create: vi.fn(), push: vi.fn(), taken: new Set<string>() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock('@/components/schemas/AddToStudio', () => ({ AddToStudio: () => <p>Choose a project</p> }));
vi.mock('@/commands/projects', () => ({ createProject: mocks.create }));
vi.mock('@/hooks/accounts/useNamespaceAccounts', () => ({
  useNamespaceAccounts: () => ({ activeAccount: { namespace: { slug: 'ana' } }, accounts: [] }),
}));
vi.mock('@/hooks/projects/useRepositoryName', () => ({
  useRepositoryName: (_owner: string, name: string) => {
    const available = !mocks.taken.has(name);
    return {
      result: { name: name.replaceAll(' ', '-'), available, message: 'This name is taken.' },
      canSubmit: available,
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
const use = () => fireEvent.click(screen.getByRole('button', { name: 'Create project' }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.taken.clear();
  mocks.create.mockResolvedValue({
    project_id: 'p1',
    name: 'Care-checklist',
    namespace: 'ana',
    canonical_path: '/ana/Care-checklist',
    created_at: '2026-12-29T00:00:00.000Z',
    visibility: 'private',
    metadata: null,
  });
});

it('copies the finished example ', async () => {
  show();
  use();
  await waitFor(() => expect(mocks.push).toHaveBeenCalledWith(expect.stringMatching(/^\/ana\//)));
  expect(mocks.create).toHaveBeenCalledWith('Care-checklist', undefined, 'ana', undefined, {
    template: { ...template, with_content: true },
  });
});

it('keeps only the structure when asked, or when there is no example', async () => {
  const { unmount } = show();
  fireEvent.click(screen.getByLabelText('Start empty, keep only the structure'));
  use();
  await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
  unmount();
  show(false);
  expect(screen.queryByRole('checkbox')).toBeNull();
  use();
  await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2));
  for (const [, , , , options] of mocks.create.mock.calls)
    expect(options.template.with_content).toBe(false);
});

it('finds a free name by itself, but never changes a name the person typed', () => {
  mocks.taken.add('Care checklist').add('Care checklist 2').add('Mine');
  show();
  expect(screen.getByLabelText('Project name')).toHaveValue('Care checklist 3');
  fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Mine' } });
  expect(screen.getByLabelText('Project name')).toHaveValue('Mine');
  expect(screen.getByRole('alert')).toHaveTextContent('This name is taken.');
  expect(screen.getByRole('button', { name: 'Create project' })).toBeDisabled();
});

it('says why nothing was created and lets the person try again', async () => {
  mocks.create.mockRejectedValueOnce(new Error('This template is not available.'));
  show();
  use();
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
  expect(screen.queryByRole('button', { name: 'Add to a project you have' })).toBeNull();
  use();
  await waitFor(() =>
    expect(mocks.create).toHaveBeenCalledWith('kyoto', undefined, 'ana', undefined, {
      copy: { project_id: 'p9', with_content: true },
    })
  );
});

it('adds a template to a project the person has', () => {
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Add to a project you have' }));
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
