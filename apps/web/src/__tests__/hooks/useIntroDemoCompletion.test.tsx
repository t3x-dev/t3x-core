// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteProject } from '@/commands/projects';
import { useIntroDemoCompletion } from '@/hooks/onboarding/useIntroDemoCompletion';
import { fetchProject } from '@/queries/project';
import { useProjectStore } from '@/store/projectStore';

const pushMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock('@/queries/project', () => ({
  fetchProject: vi.fn(),
}));

vi.mock('@/queries/projects', () => ({
  fetchProjects: vi.fn(),
}));

vi.mock('@/commands/projects', () => ({
  deleteProject: vi.fn(),
}));

describe('useIntroDemoCompletion', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
  });

  it('clears the local demo project when the backend demo project is already gone', async () => {
    vi.mocked(fetchProject).mockRejectedValueOnce(new Error('404 not found'));
    useProjectStore.setState({
      projects: [{ id: 'proj_demo' }, { id: 'proj_regular' }] as never,
    });

    const { result } = renderHook(() => useIntroDemoCompletion('proj_demo'));

    await act(async () => {
      await result.current.completeIntroDemo();
    });

    expect(useProjectStore.getState().projects.map((project) => project.id)).toEqual([
      'proj_regular',
    ]);
    expect(deleteProject).not.toHaveBeenCalled();
    expect(pushMock).toHaveBeenCalledWith('/');
  });
});
