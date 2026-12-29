// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { UseTemplate } from '@/components/schemas/UseTemplate';

const mocks = vi.hoisted(() => ({ create: vi.fn(), push: vi.fn(), taken: new Set<string>() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }));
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
const show = (hasExample = true) =>
  render(<UseTemplate title="Care checklist" template={template} hasExample={hasExample} />);
const use = () => fireEvent.click(screen.getByRole('button', { name: 'Use this' }));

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

it('copies the finished example with one press', async () => {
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
  expect(screen.getByRole('button', { name: 'Use this' })).toBeDisabled();
});

it('says why nothing was created and lets the person try again', async () => {
  mocks.create.mockRejectedValueOnce(new Error('This template is not available.'));
  show();
  use();
  expect(await screen.findByRole('alert')).toHaveTextContent('This template is not available.');
  expect(screen.getByRole('button', { name: 'Use this' })).toBeEnabled();
  expect(mocks.push).not.toHaveBeenCalled();
});
