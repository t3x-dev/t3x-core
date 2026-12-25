// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DiffPage } from '@/components/diff/DiffPage';
import type { ApiCommit } from '@/types/api';

const mocks = vi.hoisted(() => ({
  archive: vi.fn(),
  list: vi.fn(),
  loadCommit: vi.fn(),
  loadDiff: vi.fn(),
  routerReplace: vi.fn(),
  routerPush: vi.fn(),
  pathname: '/project/proj_test/history',
  search: 'branch=main&view=list',
  listeners: new Set<() => void>(),
}));
vi.mock('next/navigation', async () => {
  const { useSyncExternalStore } = await import('react');
  return {
    useRouter: () => ({ replace: mocks.routerReplace, push: mocks.routerPush }),
    usePathname: () => mocks.pathname,
    useSearchParams: () => {
      const search = useSyncExternalStore(
        (listener) => {
          mocks.listeners.add(listener);
          return () => mocks.listeners.delete(listener);
        },
        () => mocks.search
      );
      return new URLSearchParams(search);
    },
  };
});

function navigate(href: string) {
  const url = new URL(href, 'http://localhost');
  mocks.pathname = url.pathname;
  mocks.search = url.search.slice(1);
  for (const listener of mocks.listeners) listener();
}
vi.mock('@/hooks/commits/useCommitsList', () => ({
  useCommitsList: () => ({ loadCommits: mocks.list }),
}));
vi.mock('@/hooks/workspaces/useWorkspaceCommitChanges', () => ({
  useWorkspaceCommitChanges: mocks.archive,
}));
vi.mock('@/hooks/commits/useCommitByHash', () => ({
  useCommitByHash: () => ({ loadCommit: mocks.loadCommit }),
}));
vi.mock('@/hooks/shared/useTreeDiff', () => ({
  useTreeDiff: () => ({ loadDiff: mocks.loadDiff }),
}));
vi.mock('@/components/tree-graph', () => ({ TreeGraphView: () => <div>Graph view</div> }));
vi.mock('@/hooks/onboarding/useIntroDemoQueryFlag', () => ({ useIntroDemoQueryFlag: () => false }));
vi.mock('@/hooks/onboarding/useIntroDemoCompletion', () => ({
  useIntroDemoCompletion: () => ({ completeIntroDemo: vi.fn() }),
}));
vi.mock('@/components/onboarding/FeatureTourOverlay', () => ({ FeatureTourOverlay: () => null }));

const root: ApiCommit = {
  hash: 'sha256:root',
  schema: 't3x/commit/v2',
  project_id: 'proj_test',
  branch: 'main',
  parents: [],
  author: { type: 'human' },
  committed_at: '2026-09-01T00:00:00Z',
  message: 'Initial state',
  content: { trees: [{ key: 'prd', slots: { title: 'Original' }, children: [] }], relations: [] },
  sources: [],
  provenance: null,
};
const selected: ApiCommit = {
  ...root,
  hash: 'sha256:second',
  parents: [root.hash],
  message: 'Update title',
  author: { type: 'human', name: 'Maya Chen' },
  committed_at: '2026-09-02T00:00:00Z',
  content: { trees: [{ key: 'prd', slots: { title: 'Revised' }, children: [] }], relations: [] },
};

const path = '/org/demo/branches/main/diff';
const origin = 'http://localhost';
const source = '/org/demo/branches/main/history?q=update';
const frame = {
  base: { digest: root.hash },
  target: { digest: selected.hash },
  diff: {
    modified: [],
    identical: [],
    onlyInSource: [],
    onlyInTarget: [],
    relationsAdded: [],
    relationsRemoved: [],
  },
};
const comparison = (
  <DiffPage projectId="proj_test" baseHash={root.hash} targetHash={selected.hash} />
);

describe('Compare committed versions', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetAllMocks();
    mocks.archive.mockReturnValue({ loading: false });
    mocks.list.mockResolvedValue([selected, root]);
    mocks.pathname = path;
    mocks.search = new URLSearchParams({
      base: root.hash,
      target: selected.hash,
      returnTo: source,
    }).toString();
    mocks.routerReplace.mockImplementation(navigate);
    mocks.routerPush.mockImplementation(navigate);
    vi.spyOn(window.history, 'replaceState').mockImplementation((_state, _title, href) =>
      navigate(String(href))
    );
    mocks.loadCommit.mockImplementation(async (hash) => (hash === root.hash ? root : selected));
    mocks.loadDiff.mockResolvedValue(frame);
  });

  it('pins the exact project, both versions, their field links and the source on swap', async () => {
    render(comparison);
    const net = await screen.findByRole('region', { name: 'Net changes' });
    expect(net).toHaveTextContent('1 structure change');
    expect(net).toHaveTextContent('Original');
    expect(net).toHaveTextContent('Revised');
    expect(mocks.loadCommit).toHaveBeenCalledWith(root.hash, 'proj_test');
    expect(mocks.loadCommit).toHaveBeenCalledWith(selected.hash, 'proj_test');
    expect(mocks.loadDiff).toHaveBeenCalledWith(root.hash, selected.hash, 'proj_test');
    for (const commit of [root, selected]) {
      const link = screen.getByRole('link', { name: 'View in ' + commit.hash.slice(7) });
      const url = new URL(link.getAttribute('href')!, origin);
      expect(url.searchParams.get('commit')).toBe(commit.hash);
      expect(url.searchParams.get('field')).toBe('prd/title');
      expect(url.searchParams.get('returnTo')).toBe(path + '?' + mocks.search);
    }
    fireEvent.click(screen.getByRole('button', { name: 'Swap' }));
    const swapped = new URL(mocks.routerPush.mock.calls[0][0], origin);
    expect(swapped.searchParams.get('base')).toBe(selected.hash);
    expect(swapped.searchParams.get('target')).toBe(root.hash);
    expect(swapped.searchParams.get('returnTo')).toBe(source);
    fireEvent.click(screen.getByRole('button', { name: 'Back to History' }));
    expect(mocks.routerReplace).toHaveBeenCalledWith(source);
  });

  it('keeps view state for the same field in the reverse direction', async () => {
    const ui = render(comparison);
    await screen.findByText('1 structure change');
    const row = () => ui.container.querySelector<HTMLDetailsElement>('details[data-change-id]')!;
    row().open = false;
    mocks.loadDiff.mockResolvedValue({ ...frame, base: frame.target, target: frame.base });
    ui.rerender(<DiffPage projectId="proj_test" baseHash={selected.hash} targetHash={root.hash} />);
    await screen.findByText('1 structure change');
    expect(row().open).toBe(false);
    expect(screen.getByRole('region', { name: 'Base version' })).toHaveTextContent('Update title');
    expect(screen.getByRole('region', { name: 'Target version' })).toHaveTextContent(
      'Initial state'
    );
  });

  it('keeps the Workspace return address across JSON and links to pull requests without writing', async () => {
    const workspace = '/org/demo/workspace-shell?branch=main';
    mocks.search = new URLSearchParams({
      base: root.hash,
      target: selected.hash,
      returnTo: workspace,
    }).toString();
    render(comparison);
    fireEvent.click(await screen.findByRole('button', { name: 'JSON' }));
    expect(await screen.findByText(/onlyInTarget/)).toBeInTheDocument();
    const current = path + '?' + mocks.search;
    const link = screen.getByRole('link', { name: 'View base State' });
    expect(new URL(link.getAttribute('href')!, origin).searchParams.get('returnTo')).toBe(current);
    expect(screen.getByRole('button', { name: 'Back to Workspace' })).toBeInTheDocument();
    expect(mocks.loadCommit).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: 'Open pull requests' }));
    const pr = new URL(mocks.routerPush.mock.calls[0][0], origin);
    expect(pr.pathname).toBe('/org/demo/pull-requests');
    expect(pr.searchParams.get('returnTo')).toBe(current);
  });

  it('opens the chooser with both endpoints and the original filters, and can inspect unchanged context', async () => {
    render(comparison);
    expect(mocks.list).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Change versions' }));
    await screen.findByText(/All branches · 2 commits loaded/);
    expect(screen.getByRole('combobox', { name: 'Base' })).toHaveValue(root.hash);
    expect(screen.getByRole('combobox', { name: 'Target' })).toHaveValue(selected.hash);
    fireEvent.click(screen.getByRole('button', { name: 'Swap versions' }));
    const chooser = new URL(
      (await screen.findByRole('link', { name: 'Compare' })).getAttribute('href')!,
      origin
    );
    expect(chooser.pathname).toBe(path);
    expect(Object.fromEntries(chooser.searchParams)).toMatchObject({
      returnTo: source,
      base: selected.hash,
      target: root.hash,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel selection' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Tree' }));
    expect(await screen.findByRole('table', { name: 'Content field changes' })).toHaveTextContent(
      'prd/title'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Toggle prd' }));
    expect(screen.queryByRole('button', { name: 'Inspect prd/title' })).toBeNull();
  });
  it('shows the intermediate edit and reversal even when no field difference remains', async () => {
    const middle = { ...selected, hash: 'intermediate', message: 'Temporary wording' };
    mocks.loadCommit
      .mockResolvedValueOnce(root)
      .mockResolvedValueOnce({
        ...selected,
        parents: [middle.hash],
        content: root.content,
        message: 'Restore title',
      })
      .mockResolvedValueOnce(middle);
    render(comparison);
    expect(await screen.findByRole('region', { name: 'Net changes' })).toHaveTextContent(
      'No net changes'
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Show first-parent commits' }));
    expect(await screen.findByText('First-parent commits · 2')).toBeVisible();
    expect(await screen.findByRole('link', { name: /Temporary wording/ })).toHaveAttribute(
      'href',
      expect.stringContaining('commit=intermediate')
    );
    expect(await screen.findByRole('link', { name: /second · Restore title/ })).toBeVisible();
  });
  it('explains zero net change independently of the intermediate edits', async () => {
    mocks.loadCommit
      .mockResolvedValueOnce(root)
      .mockResolvedValueOnce({ ...selected, content: root.content });
    render(comparison);
    expect(await screen.findByRole('region', { name: 'Net changes' })).toHaveTextContent(
      'No net changes to structure or relations.'
    );
  });

  it.each([
    'project',
    'commit',
    'frame',
    'missing content',
  ])('refuses to compare mismatched or incomplete snapshots: %s', async (failure) => {
    if (failure === 'project')
      mocks.loadCommit.mockResolvedValueOnce({ ...root, project_id: 'another' });
    if (failure === 'commit') mocks.loadCommit.mockResolvedValueOnce(selected);
    if (failure === 'frame') mocks.loadDiff.mockResolvedValueOnce({ ...frame, target: frame.base });
    if (failure === 'missing content')
      mocks.loadCommit.mockResolvedValueOnce({ ...root, contentUnavailable: true });
    render(comparison);
    expect(await screen.findByRole('alert')).toHaveTextContent('Comparison unavailable');
    expect(screen.queryByRole('region', { name: 'Net changes' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('region', { name: 'Net changes' })).toHaveTextContent('Revised');
  });

  it('keeps the local structure comparison usable if the tree service fails', async () => {
    mocks.loadDiff.mockRejectedValueOnce(new Error('Unavailable'));
    render(comparison);
    expect(await screen.findByRole('alert')).toHaveTextContent('YAML and JSON unavailable');
    expect(screen.getByRole('region', { name: 'Net changes' })).toHaveTextContent('Revised');
    fireEvent.click(screen.getByRole('button', { name: 'Target graph' }));
    expect(screen.getByRole('region', { name: 'Target graph' })).toHaveTextContent('second');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(await screen.findByRole('region', { name: 'Target graph' })).toBeInTheDocument();
  });
});
