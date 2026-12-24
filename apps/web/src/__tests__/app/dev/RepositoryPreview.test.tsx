// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import RepositoryPreviewPage from '@/app/dev/repositories/page';
import { RepositoryPreview } from '@/app/dev/repositories/RepositoryPreview';
import { useProjects } from '@/hooks/projects/useProjects';

vi.mock('next/navigation', async (load) => ({
  ...(await load<typeof import('next/navigation')>()),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock('@/hooks/projects/useProjects', () => ({
  useProjects: vi.fn(() => ({
    loading: false,
    projects: [
      {
        project_id: 'real-id',
        name: 'local-example',
        created_at: '2026-12-01T12:00:00Z',
        canonical_path: '/t3x-dev/local-example',
      },
    ],
  })),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  window.history.replaceState(null, '', '/');
});

it('keeps the directory preview out of production', () => {
  vi.stubEnv('NODE_ENV', 'production');
  expect(RepositoryPreviewPage).toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
});

it('compares the same sample repositories in four frames and can hold the illustration constant', () => {
  const view = render(<RepositoryPreview />);
  expect(vi.mocked(useProjects).mock.lastCall?.[3]?.enabled).toBe(false);
  const frames = () => [...view.container.querySelectorAll('[data-art]')];
  expect(frames().map((e) => [e.getAttribute('data-layout'), e.getAttribute('data-art')])).toEqual([
    ['cards', 'none'],
    ['cards', 'stack'],
    ['list', 'none'],
    ['list', 'branches'],
  ]);
  expect(new Set(frames().map((frame) => frame.querySelector('h2')?.textContent))).toEqual(
    new Set(['design-tokens'])
  );
  fireEvent.change(screen.getByLabelText('B 和 D 的插画'), { target: { value: 'branches' } });
  view.rerender(<RepositoryPreview />);
  expect(frames().map((e) => e.getAttribute('data-art'))).toEqual([
    'none',
    'branches',
    'none',
    'branches',
  ]);
  const ids = [...view.container.querySelectorAll('svg defs [id]')].map((e) => e.id);
  expect(new Set(ids).size).toBe(ids.length);
});

it('retains the query and tag selection when switching layouts and ignores shortcuts in search', () => {
  window.history.replaceState(null, '', '/dev/repositories?demo=A');
  const view = render(<RepositoryPreview />);
  const input = screen.getByRole('searchbox');
  fireEvent.change(input, { target: { value: 'design' } });
  fireEvent.keyDown(input, { key: '4' });
  expect(window.location.search).toBe('?demo=A');
  fireEvent.click(screen.getByRole('button', { name: 'web' }));
  fireEvent.keyDown(window, { key: '4' });
  view.rerender(<RepositoryPreview />);
  expect(window.location.search).toBe('?demo=D');
  expect(screen.getByRole('searchbox')).toHaveValue('design');
  expect(screen.getByRole('article')).toHaveTextContent('design-tokens');
  expect(screen.getByRole('button', { name: 'web' })).toHaveAttribute('aria-pressed', 'true');
});

it('uses local read data only on request and routes real management outside the preview', () => {
  window.history.replaceState(null, '', '/dev/repositories?source=local&demo=C');
  render(<RepositoryPreview />);
  expect(vi.mocked(useProjects).mock.lastCall?.[3]?.enabled).toBe(true);
  expect(screen.getByRole('link', { name: 'New repository' })).toHaveAttribute('target', '_blank');
  fireEvent.click(
    within(screen.getByRole('article')).getByRole('button', { name: 'local-example' })
  );
  expect(screen.getByRole('link', { name: 'Open repository' })).toHaveAttribute(
    'href',
    '/t3x-dev/local-example'
  );
  expect(screen.queryByText('Move sample to trash')).toBeNull();
});

it('keeps a new sample in the preview through layout changes without writing to the server', () => {
  const request = vi.spyOn(globalThis, 'fetch');
  try {
    window.history.replaceState(null, '', '/dev/repositories?demo=B');
    const view = render(<RepositoryPreview />);
    fireEvent.click(screen.getByRole('button', { name: 'New repository' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Repository name' }), {
      target: { value: 'sample-test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create sample' }));
    expect(screen.getByRole('heading', { name: 'sample-test' })).toBeVisible();
    fireEvent.keyDown(window, { key: '3' });
    view.rerender(<RepositoryPreview />);
    expect(screen.getByRole('heading', { name: 'sample-test' })).toBeVisible();
    expect(request).not.toHaveBeenCalled();
  } finally {
    request.mockRestore();
  }
});
