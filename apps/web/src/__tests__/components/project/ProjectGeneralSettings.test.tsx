// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ProjectGeneralSettings } from '@/components/project/settings/ProjectGeneralSettings';
import type { ProjectDetail } from '@/types/api';

const mocks = vi.hoisted(() => ({
  checkName: vi.fn(),
  toastSuccess: vi.fn(),
  workspaces: vi.fn(),
}));
vi.mock('@/queries/projects', () => ({ checkRepositoryName: mocks.checkName }));
vi.mock('@/hooks/workspaces/useProjectWorkspaces', () => ({
  useProjectWorkspaces: mocks.workspaces,
}));
vi.mock('sonner', () => ({ toast: { success: mocks.toastSuccess } }));

const project = {
  project_id: 'proj_settings',
  namespace: 'team',
  name: 'demo',
  can_edit: true,
  created_at: '2026-10-20T00:00:00Z',
  metadata: { description: 'Original description' },
} as ProjectDetail;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.workspaces.mockReturnValue({ workspaces: [], loading: false, error: null });
  mocks.checkName.mockImplementation(async (namespace: string, name: string) => ({
    name,
    canonical_path: `/${namespace}/${name}`,
    changed: false,
    available: name !== 'taken',
    message: name === 'taken' ? 'This repository name is already in use.' : undefined,
  }));
});

it('shows rename feedback when editing, blocks an unavailable name, and clears it on discard', async () => {
  const onSave = vi.fn();
  render(<ProjectGeneralSettings project={project} onSave={onSave} />);
  expect(mocks.checkName).not.toHaveBeenCalled();
  expect(screen.queryByText(/Final repository name/)).not.toBeInTheDocument();

  fireEvent.change(screen.getByRole('textbox', { name: 'Project name' }), {
    target: { value: 'taken' },
  });
  expect(screen.getByText('Checking name and availability…')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'This repository name is already in use.'
  );

  fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
  expect(screen.getByRole('textbox', { name: 'Project name' })).toHaveValue('demo');
  expect(screen.queryByText(/Final repository name/)).not.toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(onSave).not.toHaveBeenCalled();
});

it('can save a description without renaming and keeps a failed save visible for retry', async () => {
  mocks.checkName.mockRejectedValue(new Error('Name check is offline'));
  const onSave = vi.fn().mockRejectedValueOnce(new Error('Could not save repository details.'));
  const view = render(<ProjectGeneralSettings project={project} onSave={onSave} />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Description' }), {
    target: { value: 'Updated description' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save repository details.');
  expect(onSave).toHaveBeenCalledWith({ name: 'demo', description: 'Updated description' });
  expect(screen.getByRole('textbox', { name: 'Description' })).toHaveValue('Updated description');

  onSave.mockResolvedValueOnce(undefined);
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
  expect(mocks.toastSuccess).not.toHaveBeenCalled();
  view.rerender(
    <ProjectGeneralSettings
      saved
      project={{ ...project, metadata: { description: 'Updated description' } }}
      onSave={onSave}
    />
  );
  expect(screen.getByRole('status')).toHaveTextContent('Repository details saved.');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('shows read-only General fields and offers another try when counting fails', () => {
  const onSave = vi.fn();
  const onLoadStats = vi.fn();
  const view = render(
    <ProjectGeneralSettings
      project={{ ...project, can_edit: false }}
      hasStats={false}
      onSave={onSave}
      onLoadStats={onLoadStats}
    />
  );

  const name = screen.getByRole('textbox', { name: 'Project name' });
  expect(name).toHaveValue('demo');
  expect(name).toHaveAttribute('readonly');
  expect(screen.getByRole('textbox', { name: 'Description' })).toHaveAttribute('readonly');
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  fireEvent.submit(name.closest('form')!);
  expect(onSave).not.toHaveBeenCalled();
  expect(screen.queryByText('Commits')).not.toBeInTheDocument();
  expect(mocks.workspaces).not.toHaveBeenCalled();
  // The page asks for the numbers by itself. A button appears only when that failed.
  expect(screen.getByText('Counting…')).toBeVisible();
  view.rerender(
    <ProjectGeneralSettings
      project={project}
      hasStats={false}
      statsError="Could not count."
      onSave={onSave}
      onLoadStats={onLoadStats}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(onLoadStats).toHaveBeenCalledOnce();
});

it('counts active Workspace drafts across branches, independent of agent drafts', () => {
  const current = { projectId: project.project_id, status: 'draft', targetBranch: 'main' };
  mocks.workspaces.mockReturnValue({
    workspaces: [
      current,
      { ...current, status: 'schema_review', targetBranch: 'other' },
      { ...current, status: 'committed' },
      { ...current, projectId: 'other' },
    ],
  });
  render(
    <ProjectGeneralSettings
      project={{ ...project, drafts_count: 0, branches_count: 1 }}
      onSave={vi.fn()}
    />
  );
  expect(mocks.workspaces).toHaveBeenCalledWith(project.project_id);
  expect(screen.getByText('Workspace drafts').parentElement).toHaveTextContent('2');
  expect(screen.getByText('Branch').parentElement).toHaveTextContent('1');
});

it('only reports zero after a successful read and can retry without changing settings', () => {
  const props = { project: { ...project, drafts_count: 7 }, onSave: vi.fn() };
  const refresh = vi.fn();
  const snapshot = { workspaces: [], refresh };
  mocks.workspaces.mockReturnValue({ ...snapshot, loading: true });
  const page = render(<ProjectGeneralSettings {...props} />);
  expect(screen.getByLabelText('Loading Workspace draft count')).toBeVisible();
  mocks.workspaces.mockReturnValue({ ...snapshot, error: 'Unavailable' });
  page.rerender(<ProjectGeneralSettings {...props} />);
  expect(screen.getByText('Workspace drafts').parentElement).not.toHaveTextContent(/[07]/);
  fireEvent.click(screen.getByRole('button', { name: 'Retry Workspace draft count' }));
  expect(refresh).toHaveBeenCalledOnce();
  expect(props.onSave).not.toHaveBeenCalled();
  mocks.workspaces.mockReturnValue(snapshot);
  page.rerender(<ProjectGeneralSettings {...props} />);
  expect(screen.getByText('Workspace drafts').parentElement).toHaveTextContent('0');
  mocks.workspaces.mockReturnValue({
    ...snapshot,
    workspaces: [{ projectId: project.project_id, status: 'ready_for_yops' }],
  });
  page.rerender(<ProjectGeneralSettings {...props} />);
  expect(screen.getByText('Workspace draft').parentElement).toHaveTextContent('1');
});
