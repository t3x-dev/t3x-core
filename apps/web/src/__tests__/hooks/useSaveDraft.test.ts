// @vitest-environment jsdom
import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useSaveDraft } from '@/hooks/workspaces/useSaveDraft';
import { deferred } from './deferred';

const { commit } = vi.hoisted(() => ({ commit: vi.fn() }));
vi.mock('@/infrastructure/sharedApiClient', () => ({
  getSharedApiClient: () => ({ workspaces: { authoring: { commit } } }),
}));

it('is still saving until the page shows the new commit', async () => {
  commit.mockResolvedValue({ commit: 'sha256:new' });
  const shown = deferred<void>();
  const onSaved = vi.fn(() => shown.promise);
  const { result } = renderHook(() =>
    useSaveDraft({ projectId: 'project', workspaceId: 'workspace', onSaved })
  );
  const view = {
    workspaceRevision: 3,
    compositionRevision: 2,
    basis: { refName: 'main', refHead: 'sha256:head' },
  } as WorkspaceAuthoringView;
  act(() => void result.current.save(view, 'Update audience'));
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith('sha256:new'));
  expect(result.current.saving).toBe(true);
  await act(async () => shown.resolve());
  expect(result.current.saving).toBe(false);
});
