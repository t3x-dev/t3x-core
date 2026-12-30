// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });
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
    expect(screen.getByText(/Public discovery and managed-AI grants are separate/)).toBeVisible();
  });

  it('requires explicit publication confirmation and sends compare-and-set input', async () => {
    mocks.changeProjectVisibility.mockResolvedValue({
      project: { ...privateProject, visibility: 'public', public_reading: 'values' },
      changed: true,
      evidence_id: 'visibility-event-1',
    });
    render(<ProjectVisibilitySettings projectId="project-1" />);

    const select = await screen.findByRole('combobox', { name: 'Project visibility' });
    fireEvent.change(select, { target: { value: 'public' } });
    const save = screen.getByRole('button', { name: 'Save visibility' });
    expect(save).toBeDisabled();
    expect(select).toHaveAccessibleDescription(
      /Anyone can read the introduction, values from the latest commit on main, the public Schema and up to 30 recent commit summaries/
    );
    expect(screen.getByText(/Currently Private/)).toBeVisible();

    fireEvent.click(screen.getByRole('checkbox'));
    expect(save).toBeEnabled();
    fireEvent.click(save);

    await waitFor(() =>
      expect(mocks.changeProjectVisibility).toHaveBeenCalledWith('project-1', {
        expected_visibility: 'private',
        visibility: 'public',
        public_reading: 'values',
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
      project: { ...shared, public_reading: 'values' },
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
        public_reading: 'values',
        confirm_publication: true,
      })
    );
    await waitFor(() => expect(screen.queryByText(/people see only the introduction/)).toBeNull());
  });

  it('never previews a pending publication or changes the current sharing decision', async () => {
    render(<ProjectVisibilitySettings projectId="project-1" owner="dana" name="notes" />);
    const select = await screen.findByRole('combobox');
    fireEvent.change(select, { target: { value: 'public' } });
    fireEvent.click(screen.getByRole('checkbox'));
    expect(screen.queryByRole('button', { name: 'View as visitor' })).toBeNull();
    expect(mocks.changeProjectVisibility).not.toHaveBeenCalled();
  });

  it('previews only anonymous data for this project and rechecks each opening', async () => {
    mocks.fetchProject.mockResolvedValue({
      ...privateProject,
      visibility: 'public',
      public_reading: 'introduction',
    });
    const project = {
      projectId: 'project-1',
      name: 'notes',
      namespace: 'dana',
      description: 'Visitor introduction',
      tags: [],
      createdAt: privateProject.created_at,
      updatedAt: null,
      repositoryPath: null,
      path: '/dana/notes',
      fields: null,
    };
    const intro = { project, readme: '', values: null, use: null };
    const values = {
      schema: null,
      moreCommits: false,
      content: { trees: [], rootValues: { day: 'Visible on main' } },
      commits: [
        {
          hash: 'sha256:aa',
          message: 'Notes',
          operations: 1,
          at: privateProject.created_at,
          who: null,
        },
      ],
    };
    let data: unknown = intro;
    const request = vi.fn(async (url: string, _init: RequestInit) =>
      Response.json({
        success: true,
        data: url.includes('/repositories/')
          ? data
          : { items: [], next_cursor: null, has_more: false },
      })
    );
    vi.stubGlobal('fetch', request);
    render(<ProjectVisibilitySettings projectId="project-1" owner="dana" name="notes" />);
    const open = await screen.findByRole('button', { name: 'View as visitor' });
    expect(request).not.toHaveBeenCalled();
    fireEvent.click(open);
    expect(await screen.findByText('The owner shares only the introduction')).toBeVisible();
    expect(screen.queryByRole('navigation', { name: 'Public preview' })).toBeNull();
    expect(screen.queryByText('Private project')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('button', { name: 'Share values' })).toBeDisabled();
    data = { ...intro, values };
    fireEvent.click(open);
    expect(await screen.findByText('Visible on main')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Structure' }));
    expect(screen.getByLabelText('Selected field')).toHaveTextContent('Visible on main');
    expect(localStorage.getItem('t3x.public.state')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'History' }));
    expect(await screen.findByText('Recent commit summaries on main')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    data = { ...intro, project: { ...project, projectId: 'other' } };
    fireEvent.click(open);
    expect(await screen.findByText('Public view unavailable')).toBeVisible();
    expect(mocks.changeProjectVisibility).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledWith(
      '/api/v1/public/explore/repositories/dana/notes',
      expect.objectContaining({ credentials: 'omit' })
    );
    for (const [url, init] of request.mock.calls) {
      expect(url).toMatch(/^\/api\/v1\/public\/explore\//);
      expect(init.credentials).toBe('omit');
      expect(init.method ?? 'GET').toBe('GET');
      expect(new Headers(init.headers).has('authorization')).toBe(false);
    }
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
