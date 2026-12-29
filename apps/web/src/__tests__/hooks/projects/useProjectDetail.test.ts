// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useProjectDetail } from '@/hooks/projects/useProjectDetail';
import { useProjectLogo } from '@/hooks/projects/useRepositoryProfile';
import { useProjectStore } from '@/store/projectStore';

const api = vi.hoisted(() => ({ fetchProject: vi.fn(), saveProjectLogo: vi.fn() }));
vi.mock('@/queries/project', () => ({ fetchProject: api.fetchProject }));
vi.mock('@/commands/projects/saveProjectLogo', () => ({ saveProjectLogo: api.saveProjectLogo }));

const project = {
  project_id: 'p',
  name: 'Opened directly',
  visibility: 'private',
  created_at: '2026-12-29T00:00:00Z',
  repository_profile: { readme: 'Kept', tags: [] },
};
beforeEach(() => {
  useProjectStore.setState({ details: {}, projects: [] });
  api.fetchProject.mockReset().mockResolvedValue(project);
});

it('shows a new logo when the settings were opened directly', async () => {
  renderHook(() => useProjectDetail('p', true));
  await waitFor(() => expect(useProjectStore.getState().details.p).toBeTruthy());
  const icon = { key: 'image', color: 'slate', image: 'projects/p/logo/abc' };
  api.saveProjectLogo.mockResolvedValue({ readme: 'Kept', tags: [], icon });
  const { result } = renderHook(() => useProjectLogo('p'));
  await act(() => result.current(new File(['x'], 'logo.png')));
  expect(useProjectStore.getState().details.p.repositoryProfile).toEqual({
    readme: 'Kept',
    tags: [],
    icon,
  });
});

it('does not replace a project that is already known with one read without counts', async () => {
  const known = { id: 'p', name: 'Known', description: '', status: 'active' as const };
  useProjectStore.getState().cacheProject(known);
  const { result } = renderHook(() => useProjectDetail('p', true));
  await waitFor(() => expect(result.current.detail).toBeTruthy());
  expect(useProjectStore.getState().details.p).toEqual(known);
});
