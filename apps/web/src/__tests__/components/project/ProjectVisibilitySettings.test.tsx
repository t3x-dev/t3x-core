// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectVisibilitySettings } from '@/components/project/ProjectVisibilitySettings';

const mocks = vi.hoisted(() => ({
  changeProjectVisibility: vi.fn(),
  fetchProject: vi.fn(),
}));

vi.mock('@/commands/projects/changeProjectVisibility', () => ({
  changeProjectVisibility: mocks.changeProjectVisibility,
}));

vi.mock('@/queries/projects', () => ({
  fetchProject: mocks.fetchProject,
}));

const privateProject = {
  project_id: 'project-1',
  name: 'Private project',
  visibility: 'private' as const,
  created_at: '2026-09-02T00:00:00.000Z',
};

describe('ProjectVisibilitySettings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.fetchProject.mockResolvedValue(privateProject);
  });

  it('loads the canonical visibility and leaves an unchanged command disabled', async () => {
    render(<ProjectVisibilitySettings projectId="project-1" />);

    expect(await screen.findByRole('combobox', { name: 'Project visibility' })).toHaveValue(
      'private'
    );
    expect(screen.getByRole('button', { name: 'Save visibility' })).toBeDisabled();
    expect(screen.getByText('Choose who can see this project.')).toBeVisible();
  });

  it('requires explicit publication confirmation and sends compare-and-set input', async () => {
    mocks.changeProjectVisibility.mockResolvedValue({
      project: {
        ...privateProject,
        visibility: 'public',
        public_reading: 'all',
        public_issues: 'everyone',
      },
      changed: true,
      evidence_id: 'visibility-event-1',
    });
    render(<ProjectVisibilitySettings projectId="project-1" />);

    const select = await screen.findByRole('combobox', { name: 'Project visibility' });
    fireEvent.change(select, { target: { value: 'public' } });
    const save = screen.getByRole('button', { name: 'Save visibility' });
    expect(save).toBeDisabled();
    expect(screen.getByRole('combobox', { name: /What everyone can read/ })).toHaveValue('all');
    expect(
      screen.getByText(
        'I understand that anyone can read the values, Schema and history of all branches, the pull requests with their comments, and all issues and answers, also the earlier ones.'
      )
    ).toBeVisible();
    expect(screen.getByText(/Currently Private/)).toBeVisible();

    fireEvent.click(screen.getByRole('checkbox'));
    expect(save).toBeEnabled();
    fireEvent.click(save);

    await waitFor(() =>
      expect(mocks.changeProjectVisibility).toHaveBeenCalledWith('project-1', {
        expected_visibility: 'private',
        visibility: 'public',
        public_reading: 'all',
        public_issues: 'everyone',
        confirm_publication: true,
      })
    );
    expect(select).toHaveValue('public');
    expect(await screen.findByText('Visibility saved as Public.')).toBeVisible();
    fireEvent.change(screen.getByRole('combobox', { name: 'Project visibility' }), {
      target: { value: 'private' },
    });
    expect(screen.queryByText('Visibility saved as Public.')).not.toBeInTheDocument();
    expect(screen.getByText('Currently Public')).toBeVisible();
  });

  it('keeps an earlier public project on its introduction until the owner agrees to more', async () => {
    const shared = { ...privateProject, visibility: 'public' as const };
    mocks.fetchProject.mockResolvedValue({ ...shared, public_reading: 'introduction' });
    mocks.changeProjectVisibility.mockResolvedValue({
      project: { ...shared, public_reading: 'all', public_issues: 'everyone' },
      changed: true,
      evidence_id: 'visibility-event-2',
    });
    render(<ProjectVisibilitySettings projectId="project-1" />);
    expect(await screen.findByText(/people see only the introduction/)).toBeVisible();
    const share = screen.getByRole('button', { name: 'Share values' });
    expect(share).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(share);
    await waitFor(() =>
      expect(mocks.changeProjectVisibility).toHaveBeenCalledWith('project-1', {
        expected_visibility: 'public',
        visibility: 'public',
        public_reading: 'all',
        public_issues: 'everyone',
        confirm_publication: true,
      })
    );
    await waitFor(() => expect(screen.queryByText(/people see only the introduction/)).toBeNull());
  });

  it('keeps branches and pull requests closed in a project that was public before', async () => {
    const shared = { ...privateProject, visibility: 'public' as const, public_issues: 'everyone' };
    mocks.fetchProject.mockResolvedValue({ ...shared, public_reading: 'values' });
    mocks.changeProjectVisibility.mockResolvedValue({
      project: { ...shared, public_reading: 'all' },
      changed: true,
      evidence_id: 'visibility-event-4',
    });
    render(<ProjectVisibilitySettings projectId="project-1" />);
    const reading = await screen.findByRole('combobox', { name: /What everyone can read/ });
    expect(reading).toHaveValue('values');
    const save = screen.getByRole('button', { name: 'Save visibility' });
    expect(save).toBeDisabled();
    fireEvent.change(reading, { target: { value: 'all' } });
    expect(save).toBeDisabled();
    expect(
      screen.getByText(
        'I understand that anyone can read all other branches and the pull requests with their comments.'
      )
    ).toBeVisible();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(save);
    await waitFor(() =>
      expect(mocks.changeProjectVisibility).toHaveBeenCalledWith('project-1', {
        expected_visibility: 'public',
        visibility: 'public',
        public_reading: 'all',
        public_issues: 'everyone',
        confirm_publication: true,
      })
    );
    // Sharing only main again shows less, so it needs no agreement.
    await waitFor(() => expect(screen.queryByRole('checkbox')).toBeNull());
    fireEvent.change(screen.getByRole('combobox', { name: /What everyone can read/ }), {
      target: { value: 'values' },
    });
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save visibility' })).toBeEnabled();
  });

  it('keeps issues closed in a project that was public before, until the owner opens them', async () => {
    const shared = { ...privateProject, visibility: 'public' as const, public_reading: 'values' };
    mocks.fetchProject.mockResolvedValue({ ...shared, public_issues: 'off' });
    mocks.changeProjectVisibility.mockResolvedValue({
      project: { ...shared, public_issues: 'members' },
      changed: true,
      evidence_id: 'visibility-event-3',
    });
    render(<ProjectVisibilitySettings projectId="project-1" />);
    const issues = await screen.findByRole('combobox', { name: /Who can write issues/ });
    expect(issues).toHaveValue('off');
    const save = screen.getByRole('button', { name: 'Save visibility' });
    expect(save).toBeDisabled();
    fireEvent.change(issues, { target: { value: 'members' } });
    expect(save).toBeDisabled();
    expect(screen.getByText(/all issues and answers, also the earlier ones/)).toBeVisible();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(save);
    await waitFor(() =>
      expect(mocks.changeProjectVisibility).toHaveBeenCalledWith('project-1', {
        expected_visibility: 'public',
        visibility: 'public',
        public_reading: 'values',
        public_issues: 'members',
        confirm_publication: true,
      })
    );
    // Closing them again shares less, so it needs no agreement.
    await waitFor(() => expect(screen.queryByRole('checkbox')).toBeNull());
    fireEvent.change(screen.getByRole('combobox', { name: /Who can write issues/ }), {
      target: { value: 'off' },
    });
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save visibility' })).toBeEnabled();
  });

  it('renders a useful hosted capacity denial without copying plan numbers', async () => {
    mocks.changeProjectVisibility.mockRejectedValue(
      Object.assign(new Error('Private-project capacity is exhausted (3/3)'), {
        code: 'PRIVATE_PROJECT_CAPACITY_EXHAUSTED',
      })
    );
    mocks.fetchProject.mockResolvedValue({ ...privateProject, visibility: 'public' });
    render(<ProjectVisibilitySettings projectId="project-1" />);

    fireEvent.change(await screen.findByRole('combobox', { name: 'Project visibility' }), {
      target: { value: 'private' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save visibility' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This workspace has reached its private and unlisted project capacity.'
    );
    expect(screen.getByRole('alert')).not.toHaveTextContent('3/3');
  });

  it('never claims a failed conflict refresh succeeded and lets the user reload', async () => {
    mocks.changeProjectVisibility.mockRejectedValue(
      Object.assign(new Error('Conflict'), { code: 'CONFLICT' })
    );
    mocks.fetchProject
      .mockResolvedValueOnce(privateProject)
      .mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValueOnce({ ...privateProject, visibility: 'unlisted' });
    render(<ProjectVisibilitySettings projectId="project-1" />);
    fireEvent.change(await screen.findByRole('combobox', { name: 'Project visibility' }), {
      target: { value: 'unlisted' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save visibility' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Reload visibility before trying again.'
    );
    expect(screen.queryByRole('combobox', { name: 'Project visibility' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reload visibility' }));
    expect(await screen.findByRole('combobox', { name: 'Project visibility' })).toHaveValue(
      'unlisted'
    );
    expect(mocks.changeProjectVisibility).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('refreshes after a compare-and-set conflict', async () => {
    mocks.changeProjectVisibility.mockRejectedValue(
      Object.assign(new Error('Project visibility changed; refresh and retry'), {
        code: 'CONFLICT',
      })
    );
    mocks.fetchProject
      .mockResolvedValueOnce(privateProject)
      .mockResolvedValueOnce({ ...privateProject, visibility: 'unlisted' });
    render(<ProjectVisibilitySettings projectId="project-1" />);

    fireEvent.change(await screen.findByRole('combobox', { name: 'Project visibility' }), {
      target: { value: 'unlisted' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save visibility' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Project visibility changed elsewhere. The current value has been refreshed.'
    );
    expect(screen.getByRole('combobox', { name: 'Project visibility' })).toHaveValue('unlisted');
    expect(mocks.fetchProject).toHaveBeenCalledTimes(2);
  });
});
