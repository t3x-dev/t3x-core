import { describe, expect, it, vi } from 'vitest';

const redirectMock = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  redirect: redirectMock,
}));

import ChatProjectCanvasPage from '@/app/chat/project/[projectId]/canvas/page';

describe('ChatProjectCanvasPage', () => {
  it('opens an old selected revision in Structure and discards graph controls', async () => {
    await ChatProjectCanvasPage({
      params: Promise.resolve({ projectId: 'proj/test' }),
      searchParams: Promise.resolve({ selected: 'sha256:commit', zoom: '2', view: 'render' }),
    });
    expect(redirectMock).toHaveBeenCalledWith(
      '/project/proj%2Ftest?view=structure&commit=sha256%3Acommit'
    );
  });

  it('opens unselected graph bookmarks in project History', async () => {
    await ChatProjectCanvasPage({
      params: Promise.resolve({ projectId: 'proj_test' }),
      searchParams: Promise.resolve({ branch: 'release/a', selected: 'conv_4', introDemo: '1' }),
    });
    expect(redirectMock).toHaveBeenCalledWith('/project/proj_test/history?branch=release%2Fa');
  });
});
