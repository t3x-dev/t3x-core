// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CommitHistoryPage } from '@/components/history/CommitHistoryPage';
import { plannedEdit } from '@/domain/project/plannedEdit';
import { clearQueryCache } from '@/hooks/shared/useQuery';
import { invalidateSessionReads } from '@/infrastructure/session';
import type { ApiCommit } from '@/types/api';

const mocks = vi.hoisted(() => ({
  canEdit: true,
  checks: vi.fn(),
  archive: vi.fn(),
  pullRequests: vi.fn(),
  resolveAddress: vi.fn(),
  loadCommit: vi.fn(),
  loadCommits: vi.fn(),
  loadBranches: vi.fn(),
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
    usePathname: () => useSyncExternalStore(subscribe, () => mocks.pathname),
    useSearchParams: () => new URLSearchParams(useSyncExternalStore(subscribe, () => mocks.search)),
  };
});

function subscribe(listener: () => void) {
  mocks.listeners.add(listener);
  return () => mocks.listeners.delete(listener);
}

function navigate(href: string) {
  const url = new URL(href, 'http://localhost');
  mocks.pathname = url.pathname;
  mocks.search = url.search.slice(1);
  for (const listener of mocks.listeners) listener();
}
vi.mock('@/queries/repositoryObjectAddresses', () => ({
  getRepositoryObjectAddress: mocks.resolveAddress,
}));
vi.mock('@/hooks/workspaces/useWorkspaceCommitChanges', () => ({
  useWorkspaceCommitChanges: mocks.archive,
}));
vi.mock('@/hooks/projects/useProjectPullRequestsApi', () => ({
  useProjectPullRequestsApi: () => ({ fetchPullRequests: mocks.pullRequests }),
}));
vi.mock('@/hooks/projects/useProjectChecks', () => ({ useProjectChecks: mocks.checks }));
vi.mock('@/hooks/commits/useCommitByHash', () => ({
  useCommitByHash: () => ({ loadCommit: mocks.loadCommit }),
}));
vi.mock('@/hooks/commits/useCommitsList', () => ({
  useCommitsList: () => ({ loadCommits: mocks.loadCommits }),
}));
vi.mock('@/infrastructure/branches', () => ({
  listBranches: mocks.loadBranches,
  createBranch: vi.fn(),
}));
vi.mock('@/hooks/projects/useProjectDetail', () => ({
  useRepositoryProjectDetail: () => ({ project: { canEdit: mocks.canEdit } }),
}));
vi.mock('@/hooks/shared/useKeyboardNavigation', () => ({
  useKeyboardNavigation: () => ({ activeId: null }),
}));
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

/** The newest commit starts open. Close it first, so that opening it is a choice. */
function choose(row: HTMLElement) {
  if (row.getAttribute('aria-expanded') === 'true') fireEvent.click(row);
  fireEvent.click(row);
}

describe('History node navigation', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetAllMocks();
    clearQueryCache();
    mocks.checks.mockReturnValue({ current: null });
    mocks.archive.mockReturnValue({ loading: false });
    mocks.pullRequests.mockResolvedValue({ pull_requests: [] });
    mocks.pathname = '/project/proj_test/history';
    mocks.search = 'branch=main&view=list';
    mocks.routerReplace.mockImplementation(navigate);
    mocks.routerPush.mockImplementation(navigate);
    vi.spyOn(window.history, 'pushState').mockImplementation((_state, _title, href) =>
      navigate(String(href))
    );
    vi.spyOn(window.history, 'replaceState').mockImplementation((_state, _title, href) =>
      navigate(String(href))
    );
    mocks.loadCommits.mockResolvedValue([selected, root]);
    mocks.loadCommit.mockImplementation(async (hash) => {
      if (hash === root.hash) return root;
      if (hash === selected.hash) return selected;
      throw new Error('Commit unavailable');
    });
    mocks.loadBranches.mockResolvedValue({ branches: [{ branch_id: 'main', name: 'main' }] });
  });
  it('goes back to an older commit in the draft of its branch, for people who can edit', async () => {
    mocks.loadBranches.mockResolvedValue({
      branches: [{ branch_id: 'main', name: 'main', head_commit_hash: selected.hash }],
    });
    mocks.routerPush.mockImplementation(() => {});
    const { unmount } = render(<CommitHistoryPage projectId="proj_test" />);
    const newest = await screen.findByRole('button', { name: /Update title/ });
    expect(newest).toHaveAttribute('aria-expanded', 'true');
    expect(screen.queryByRole('button', { name: 'Go back to this commit' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Initial state/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Go back to this commit' }));
    expect(mocks.routerPush).toHaveBeenCalledWith('/project/proj_test?view=structure&branch=main');
    expect(plannedEdit('proj_test', 'main')?.restore?.commit).toBe(root.hash);
    // Any other page of State forgets it.
    expect(plannedEdit('proj_test', 'other')).toBeUndefined();
    expect(plannedEdit('proj_test', 'main')).toBeUndefined();
    unmount();
    mocks.canEdit = false;
    render(<CommitHistoryPage projectId="proj_test" />);
    await screen.findByRole('button', { name: /Initial state/ });
    expect(screen.queryByRole('button', { name: 'Go back to this commit' })).toBeNull();
    mocks.canEdit = true;
  });
  it('compares as soon as both versions are chosen and rejects equal ones', async () => {
    mocks.pathname = '/org/demo/branches/main/history';
    mocks.search = 'q=title';
    mocks.routerPush.mockImplementation(() => {});
    render(<CommitHistoryPage projectId="proj_test" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Compare versions' }));
    const base = screen.getByRole('combobox', { name: 'Base' });
    const target = screen.getByRole('combobox', { name: 'Target' });
    expect(base).toHaveValue('');
    expect(target).toHaveValue(selected.hash);
    fireEvent.change(base, { target: { value: selected.hash } });
    expect(screen.getByText('Choose two different commits.')).toBeVisible();
    expect(mocks.routerPush).not.toHaveBeenCalled();
    fireEvent.change(base, { target: { value: root.hash } });
    const href = new URL(mocks.routerPush.mock.calls[0]![0], 'http://localhost');
    expect(href.pathname).toBe('/org/demo/branches/main/diff');
    expect(href.searchParams.get('base')).toBe(root.hash);
    expect(href.searchParams.get('target')).toBe(selected.hash);
    const back = new URL(href.searchParams.get('returnTo')!, href);
    expect(back.pathname).toBe(mocks.pathname);
    expect(back.searchParams.get('commit')).toBe(selected.hash);
    expect(back.searchParams.get('q')).toBe('title');
    expect(back.searchParams.has('compareFrom')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Close comparison' }));
    expect(screen.queryByRole('combobox', { name: 'Base' })).not.toBeInTheDocument();
    expect(new URLSearchParams(mocks.search).get('q')).toBe('title');
  });

  it('names each commit by what it touched and what changed', async () => {
    const generated = {
      ...selected,
      message: 'Edit Title in Prd',
      committed_by: { kind: 'human' as const, id: 'human:Lin' },
    };
    mocks.loadCommits.mockResolvedValue([generated, root]);
    render(<CommitHistoryPage projectId="proj_test" />);
    const list = await screen.findByRole('list', { name: 'Commits' });
    const rows = [...list.children].map((item) => item.firstElementChild!);
    expect(rows[0]).toHaveTextContent(/^Prd Original → Revised main .*Sep/);
    // A message that a person wrote keeps its words, so the values say where they are.
    expect(rows[1]).toHaveTextContent(/^Initial state Prd: Original main .*Sep/);
    // The newest commit is open, and pressing its row closes it.
    expect(rows[0]).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('region', { name: 'Selected commit' })).toBeVisible();
    fireEvent.click(rows[0]);
    expect(screen.queryByRole('region', { name: 'Selected commit' })).toBeNull();
    fireEvent.click(rows[1]);
    expect(rows[1]).toHaveAttribute('aria-expanded', 'true');
    expect(list.children[1]).toContainElement(
      screen.getByRole('region', { name: 'Selected commit' })
    );
    // With nothing more to load, a count would only repeat the list.
    expect(screen.queryByText(/commits loaded/)).toBeNull();
    // What changed comes before who, when and compared with what.
    const detail = screen.getByRole('region', { name: 'Selected commit' });
    const text = detail.textContent ?? '';
    expect(text.indexOf('Content')).toBeLessThan(text.indexOf('Open commit'));
  });

  it('opens a direct version without reading the list until requested', async () => {
    mocks.search = '';
    render(<CommitHistoryPage projectId="proj_test" commitHash={selected.hash} />);
    expect(await screen.findByText('Revised')).toBeInTheDocument();
    expect(mocks.loadCommits).not.toHaveBeenCalled();
    expect(mocks.loadBranches).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Commit list' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByTitle('prd/title'));
    for (const target of [root, selected]) {
      const link = await screen.findByRole('link', { name: 'View in ' + target.hash.slice(7) });
      const version = new URL(link.getAttribute('href')!, 'http://localhost');
      expect(version.searchParams.get('commit')).toBe(target.hash);
      expect(version.searchParams.get('field')).toBe('prd/title');
    }
    fireEvent.click(screen.getByRole('button', { name: 'All commits' }));
    expect(await screen.findByRole('button', { name: /Update title/ })).toBeInTheDocument();
    const record = screen.getByRole('link', { name: 'Open commit' });
    act(() => navigate(record.getAttribute('href')!));
    expect(screen.getByRole('heading', { name: 'History' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Commit list' })).not.toBeInTheDocument();
  });

  it.each([
    ['prd/title', 'Selected field', true],
    ['prd', 'Included in a related change.', true],
    ['prd/subtitle', 'No structure change at this path in this comparison.', false],
  ] as const)('marks only a relevant change for %s', async (field, label, focused) => {
    mocks.search = new URLSearchParams({ field }).toString();
    const { container } = render(
      <CommitHistoryPage projectId="proj_test" commitHash={selected.hash} />
    );
    expect(await screen.findByText(label)).toBeInTheDocument();
    expect(container.querySelector('details[data-change-id]')?.hasAttribute('open')).toBe(focused);
    expect(!!container.querySelector('[data-focused-change]')).toBe(focused);
  });

  it('uses the first parent of a merge, lists the others and counts relations separately', async () => {
    const otherHash = 'sha256:parallel';
    const merge = {
      ...selected,
      parents: [root.hash, otherHash],
      operation_count: 9,
      content: {
        ...root.content,
        relations: [{ from: 'prd', to: 'articles', type: 'depends_on', to_project: 'catalog' }],
      },
    };
    mocks.search = '';
    mocks.loadCommit.mockResolvedValueOnce(merge).mockResolvedValueOnce(root);
    render(<CommitHistoryPage projectId="proj_test" commitHash={selected.hash} />);
    expect(await screen.findByText('Baseline: first parent only.')).toBeInTheDocument();
    expect(await screen.findByText('depends_on →')).toBeInTheDocument();
    expect(screen.getByText('No fields changed')).toBeInTheDocument();
    expect(screen.getByText('1 relation changed')).toBeInTheDocument();
    expect(screen.getByText('9')).toBeInTheDocument();
    expect(screen.getByText(otherHash)).toBeInTheDocument();
    expect(mocks.loadCommit).toHaveBeenCalledWith(root.hash, 'proj_test');
    expect(mocks.loadCommit).not.toHaveBeenCalledWith(otherHash, 'proj_test');
  });

  it('traces a deleted field back to its previous value and keeps the original message in evidence', async () => {
    const title = 'Review 1 authoring Workspace changes.';
    const deleted = {
      ...selected,
      message: title,
      address_number: '6',
      content: { trees: [{ key: 'prd', slots: {}, children: [] }], relations: [] },
    };
    const previous = { ...root, address_number: '5' };
    mocks.loadCommits.mockResolvedValue([deleted, previous]);
    mocks.loadCommit.mockImplementation(async (hash) =>
      hash === deleted.hash ? deleted : previous
    );
    const schema = {
      status: 'bound',
      schemaHash: 'schema',
      definition: { nodes: { prd: { slots: { title: { type: 'string' } } } } },
    };
    mocks.archive.mockReturnValue({
      loading: false,
      data: {
        schemaReview: { base: schema, draft: schema },
        schemaCards: [],
        source: 'authoring',
        actions: [
          {
            action: {
              actionId: 'a1',
              sequence: 1,
              actor: { id: 'Maya' },
              channel: 'manual',
              publishedAt: selected.committed_at,
              beforeRevision: 1,
              afterRevision: 2,
              reason: 'unset prd/title',
              operations: [{ unset: { path: 'prd/title' } }],
            },
            before: {},
            after: {},
            cards: [],
          },
        ],
      },
    });
    render(<CommitHistoryPage projectId="proj_test" />);
    expect(await screen.findByRole('heading', { name: 'Prd' })).toBeVisible();
    expect(screen.getByText(/The Schema still defines/)).toHaveTextContent('title');
    expect(screen.queryByText(title)).toBeNull();
    fireEvent.click(screen.getByTitle('prd/title'));
    const trace = await screen.findByRole('link', { name: 'Field history' });
    const href = trace.getAttribute('href')!;
    expect(new URL(href, 'https://t3x.local').searchParams.get('trace')).toBe('prd/title');
    act(() => navigate(href));
    const panel = await screen.findByRole('region', { name: 'Field history' });
    const earlier = await within(panel).findByRole('link', { name: 'View commit #5' });
    expect(within(panel).queryByRole('link', { name: 'View commit #6' })).toBeNull();
    expect(within(panel).getByText('Original')).toBeVisible();
    const prior = new URL(earlier.getAttribute('href')!, 'https://t3x.local');
    expect(prior.searchParams.get('field')).toBe('prd/title');
    expect(prior.searchParams.get('returnTo')).toBe(href);
    const saved = screen.getByRole('link', { name: 'View in #5' });
    if (!saved.closest('details')!.open)
      fireEvent.click(saved.closest('details')!.querySelector('summary')!);
    expect(saved).toBeVisible();
    expect(screen.queryByRole('link', { name: 'View in #6' })).toBeNull();
    const action = screen.getByText(/A1 · manual/);
    fireEvent.click(action);
    expect(screen.getByText(/No separate reason/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Back to field details' }));
    expect(screen.queryByRole('region', { name: 'Field history' })).toBeNull();
  });

  it('displays Schema-only changes first, without confusing missing content with an empty commit', async () => {
    const initial = {
      ...root,
      message: 'Review Schema changes and the complete Workspace Draft.',
      content: { trees: [], relations: [] },
    };
    mocks.loadCommits.mockResolvedValue([initial]);
    mocks.archive.mockReturnValue({
      loading: false,
      data: {
        source: 'commit_diff',
        schemaCards: [],
        schemaReview: {
          base: { status: 'unbound' },
          draft: {
            status: 'bound',
            schemaHash: 'sha256:new',
            definition: {
              nodes: { list: { slots: { title: { type: 'string' } }, requiredSlots: ['title'] } },
            },
          },
        },
      },
    });
    render(<CommitHistoryPage projectId="proj_test" />);
    expect(
      await screen.findByRole('heading', { name: 'Added Schema for list' })
    ).toBeInTheDocument();
    const section = screen.getByRole('region', { name: 'Schema changes' });
    expect(section).toHaveTextContent('List › Title');
    expect(section).toHaveTextContent('Text · Required');
    expect(screen.queryByText('No fields changed')).toBeNull();
    expect(screen.getByText('No changes to content or relations.')).toBeInTheDocument();
  });

  it('associates only exact pull requests and shows both contributions without duplicating their shared ancestor', async () => {
    const fork = {
      ...selected,
      hash: 'fork',
      branch: 'rules',
      address_number: '42',
      message: 'Add owner',
    };
    const tip = {
      ...fork,
      hash: 'tip',
      address_number: '43',
      parents: ['fork'],
      message: 'Assign goals',
    };
    const merged = {
      ...selected,
      hash: 'merged',
      address_number: '44',
      parents: [root.hash, 'tip'],
      message: 'Merge owners',
      committed_at: '2026-09-03T00:00:00Z',
    };
    mocks.loadCommits.mockResolvedValue([merged, root, tip, fork]);
    mocks.pullRequests.mockResolvedValue({
      pull_requests: [
        {
          id: 'right',
          number: 8,
          project_id: 'proj_test',
          merge_commit_id: 'merged',
          source_branch: 'rules',
          target_branch: 'main',
          title: 'Owners',
        },
        {
          id: 'wrong',
          number: 9,
          project_id: 'proj_test',
          merge_commit_id: 'other',
          source_branch: 'rules',
          target_branch: 'main',
          title: 'Unrelated',
        },
      ],
    });
    render(<CommitHistoryPage projectId="proj_test" />);
    const linked = await screen.findByRole('link', { name: /Merged via PR #8/ });
    expect(linked).toHaveTextContent('rules → main');
    expect(screen.queryByText(/Unrelated/)).toBeNull();
    fireEvent.click(screen.getByText(/Commits introduced by this merge · 2/));
    expect(screen.getByRole('link', { name: '#42 · Add owner' })).toBeVisible();
    expect(screen.getByRole('link', { name: '#43 · Assign goals' })).toBeVisible();
    expect(screen.queryByRole('link', { name: /Initial state/ })).toBeNull();
  });

  it('does not infer additions from unavailable parent content', async () => {
    mocks.search = '';
    const revision = { ...selected, hash: 'sha256:interrupted' };
    mocks.loadCommit
      .mockResolvedValueOnce(revision)
      .mockResolvedValueOnce({ ...root, contentUnavailable: true })
      .mockResolvedValueOnce(revision);
    const first = render(<CommitHistoryPage projectId="proj_test" commitHash={revision.hash} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('State content is missing');
    expect(screen.queryByText('added')).not.toBeInTheDocument();
    first.unmount();
    // A missing comparison has no rows. It must not record a user collapse.
    render(<CommitHistoryPage projectId="proj_test" commitHash={revision.hash} />);
    expect(await screen.findByText('Revised')).toBeVisible();
  });

  it('returns to the selected Commit, retaining filters without nesting the previous return link', async () => {
    const id = 'rvs_' + 'a'.repeat(32);
    mocks.pathname = '/company/project/branches/main/history';
    mocks.search = 'q=Update&returnTo=%2Fcompany%2Fproject%2Freviews%2F9';
    mocks.checks.mockReturnValue({
      current: {
        records: [
          {
            kind: 'review',
            id: 'review:' + id,
            address: 'review-21',
            payload: {
              workspace_id: 'ws:main',
              snapshot_id: id,
              transition_id: 't1',
              snapshot: { objects: { commit: { digest: selected.hash } } },
              original_review: { snapshot_id: 'rvs_' + 'b'.repeat(32), number: '17' },
            },
          },
        ],
      },
    });
    render(<CommitHistoryPage projectId="proj_test" />);
    const full = await screen.findByRole('link', { name: 'Open commit' });
    expect(mocks.checks).not.toHaveBeenCalled();
    act(() => navigate(full.getAttribute('href')!));
    const review = await screen.findByRole('link', { name: 'View original review' });
    const url = new URL(review.getAttribute('href')!, 'http://localhost');
    expect(url.pathname).toBe('/company/project/reviews/17');
    const target = new URL(url.searchParams.get('returnTo')!, url);
    expect(target.pathname).toBe(mocks.pathname);
    expect(target.searchParams.get('q')).toBe('Update');
    expect(target.searchParams.get('commit')).toBe(selected.hash);
    expect(target.searchParams.has('returnTo')).toBe(false);
    expect(mocks.checks).toHaveBeenCalledWith(
      'proj_test',
      undefined,
      'kind=review&commit=sha256%3Asecond'
    );
  });
  it('keeps the commit list around the open commit and switches revisions in place', async () => {
    mocks.loadCommits.mockResolvedValue([selected, root]);
    render(<CommitHistoryPage projectId="proj_test" />);
    choose(await screen.findByRole('button', { name: /Update title/ }));
    expect(await screen.findByRole('heading', { name: 'Update title' })).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /View State at/ });
    const version = new URL(link.getAttribute('href')!, 'http://localhost');
    expect(version.pathname).toBe('/project/proj_test');
    expect(version.searchParams.get('view')).toBe('structure');
    expect(version.searchParams.get('commit')).toBe(selected.hash);
    expect(version.searchParams.get('branch')).toBe('main');
    expect(version.searchParams.get('returnTo')).toBe('/project/proj_test/history?' + mocks.search);
    const detail = within(screen.getByRole('region', { name: 'Selected commit' }));
    expect(detail.getByText('Original', { exact: true })).toBeInTheDocument();
    expect(detail.getByText('Revised', { exact: true })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Structure YAML' })).toBeNull();
    act(() => navigate(screen.getByRole('link', { name: 'Open commit' }).getAttribute('href')!));
    fireEvent.click(screen.getByRole('button', { name: 'Structure YAML' }));
    expect(await screen.findByRole('region', { name: 'Commit YAML' })).toHaveTextContent('Revised');
    expect(screen.getByRole('region', { name: 'Parent YAML' })).toHaveTextContent('Original');
    fireEvent.click(screen.getByRole('button', { name: 'All commits' }));
    choose(screen.getByRole('button', { name: /Initial state/ }));
    expect(await screen.findByText(/Empty base/)).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Selected commit' })).queryByText('Revised')
    ).not.toBeInTheDocument();
    expect(mocks.loadCommit).not.toHaveBeenCalled();
  });
  it('keeps list filters, version and expanded changes on the return trip from a numbered State', async () => {
    mocks.pathname = '/team/repo/history/9';
    const list =
      '/team/repo/branches/feature%2Fdocs/history?returnTo=%2Fteam%2Frepo%2Fcommits%2F10';
    mocks.search = new URLSearchParams({ q: 'Update', returnTo: list, view: 'list' }).toString();
    const revision = { ...selected, address_number: '9' };
    mocks.loadCommits.mockResolvedValue([revision, root]);
    const ui = render(<CommitHistoryPage projectId="proj_test" commitHash={selected.hash} />);
    const link = await screen.findByRole('link', { name: /View State at/ });
    const version = new URL(link.getAttribute('href')!, location.href);
    expect(version.pathname).toBe('/team/repo/commits/9');
    expect(version.searchParams.get('returnTo')).toBe(mocks.pathname + '?' + mocks.search);
    const scroller = ui.container.querySelector('[data-page-scroll]')!;
    scroller.scrollTop = 188;
    const change = ui.container.querySelector<HTMLDetailsElement>('details[data-change-id]')!;
    change.open = false;
    ui.unmount();
    const again = render(<CommitHistoryPage projectId="proj_test" commitHash={selected.hash} />);
    await screen.findByRole('link', { name: /View State at/ });
    expect(screen.getByRole('combobox', { name: 'History branch filter' })).toHaveValue(
      'feature/docs'
    );
    expect(again.container.querySelector<HTMLDetailsElement>('details[data-change-id]')!.open).toBe(
      false
    );
    expect(again.container.querySelector('[data-page-scroll]')!.scrollTop).toBe(188);
    fireEvent.click(screen.getByRole('button', { name: 'Back to State' }));
    expect(mocks.routerPush).toHaveBeenCalledWith('/team/repo/commits/10');
  });
  it('distinguishes literal values, missing fields and array order in the commit diff', async () => {
    const parent = {
      ...root,
      content: {
        ...root.content,
        trees: [{ key: 'prd', slots: { status: 'null', removed: false }, children: [] }],
      },
    };
    const commit = {
      ...selected,
      message: '   ',
      content: {
        ...selected.content,
        trees: [
          {
            key: 'prd',
            slots: { status: null, reviewers: ['second', 'first'] },
            children: [{ key: 'empty', slots: {}, children: [] }],
          },
        ],
      },
    };
    mocks.loadCommits.mockResolvedValue([commit, parent]);
    render(<CommitHistoryPage projectId="proj_test" />);

    const list = screen.getByRole('region', { name: 'Commit list' });
    const card = await screen.findByRole('region', { name: 'Selected commit' });
    expect(
      await within(list).findByRole('button', { name: /^Prd/, expanded: true })
    ).toHaveAttribute('aria-expanded', 'true');
    expect(within(card).getByRole('heading', { name: 'Prd' })).toBeInTheDocument();
    const change = (name: string) => {
      const row = within(card)
        .getAllByRole('listitem')
        .find((item) => item.querySelector('summary strong')?.textContent === 'Prd › ' + name);
      return Array.from(row?.querySelectorAll('[data-kind]') ?? [], (line) => [
        line.getAttribute('data-kind'),
        (line.getAttribute('data-kind') === 'edited' ? line : line.lastElementChild)?.textContent,
      ]);
    };
    expect(change('Empty')).toEqual([['added', '{}']]);
    expect(change('Status')).toEqual([['edited', '~"null"→null']]);
    expect(change('Removed')).toEqual([['removed', 'false']]);
    expect(change('Reviewers')).toEqual([['added', 'secondfirst']]);
  });

  it('uses the exact committer and names the change when no commit message is available', async () => {
    mocks.loadCommits.mockResolvedValue([
      {
        ...selected,
        message: null,
        committed_by: { kind: 'agent', id: 'agent:editor' },
        decided_by: { kind: 'human', id: 'reviewer' },
        operation_count: 3,
      },
      root,
    ]);
    render(<CommitHistoryPage projectId="proj_test" />);
    const list = screen.getByRole('region', { name: 'Commit list' });
    const card = await screen.findByRole('region', { name: 'Selected commit' });
    expect(await within(list).findByRole('button', { name: /^Prd/, expanded: true })).toBeVisible();
    expect(within(card).getByRole('heading', { name: 'Prd' })).toBeVisible();
    expect(within(card).getByText('Committed by agent:editor')).toBeVisible();
    expect(within(card).queryByText(/reviewer/)).toBeNull();
  });

  it('never renders an unknown parent as an empty baseline', async () => {
    mocks.loadCommits.mockResolvedValue([selected]);
    mocks.loadCommit.mockRejectedValue(new Error('Parent unavailable'));
    render(<CommitHistoryPage projectId="proj_test" />);
    choose(await screen.findByRole('button', { name: /Update title/ }));
    await waitFor(() => expect(mocks.loadCommit).toHaveBeenCalledWith(root.hash, 'proj_test'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Comparison unavailable. Parent unavailable'
    );
    expect(screen.queryByLabelText('Structured state tree')).not.toBeInTheDocument();
    expect(screen.queryByText(/Empty state →/)).not.toBeInTheDocument();
  });

  it('retries only the unavailable commit and then only the first parent without leaving the revision', async () => {
    mocks.search = 'field=prd%2Ftitle';
    mocks.loadCommit
      .mockRejectedValueOnce(new Error('Commit read interrupted'))
      .mockResolvedValueOnce(selected)
      .mockRejectedValueOnce(new Error('Parent read interrupted'))
      .mockResolvedValueOnce({ ...root, project_id: 'wrong' })
      .mockResolvedValueOnce(root);
    render(<CommitHistoryPage projectId="proj_test" commitHash={selected.hash} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Commit read interrupted');
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load commit second.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry loading commit' }));
    expect(await screen.findByText(/Parent read interrupted/)).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Update title' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Retry comparison' }));
    expect(await screen.findByText(/does not match this historical revision/)).toBeVisible();
    expect(screen.queryByText('Revised')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry comparison' }));
    expect(await screen.findByText('Revised')).toBeVisible();
    expect(screen.getByText('Original')).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(mocks.loadCommit.mock.calls.map(([hash]) => hash)).toEqual([
      selected.hash,
      selected.hash,
      root.hash,
      root.hash,
      root.hash,
    ]);
    expect(mocks.routerPush).not.toHaveBeenCalled();
  });

  it('searches across pages, keeps filters and shares a verified boundary commit', async () => {
    const page = Array.from({ length: 100 }, (_, i) => ({
      ...root,
      hash: 'sha256:sample' + i,
      address_number: String(101 - i),
    }));
    const oldest = { ...root, message: 'Original decision', address_number: '1' };
    mocks.search = 'branch=archive&q=%231';
    mocks.loadCommits.mockResolvedValueOnce(page).mockResolvedValueOnce([page.at(-1), oldest]);
    render(<CommitHistoryPage projectId="proj_test" />);
    expect(await screen.findByText('No matches in the loaded commits.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Load older commits' }));
    expect(await screen.findByRole('button', { name: /Original decision/ })).toBeVisible();
    expect(mocks.loadCommits).toHaveBeenLastCalledWith(
      'proj_test',
      'archive',
      101,
      99,
      expect.any(AbortSignal)
    );
    expect(screen.getByText('1 match · 101 commits loaded')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Load older commits' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(document.querySelectorAll('[data-item-id]')).toHaveLength(101);
  });

  it('retains earlier results through retry and rejects shifted pagination boundaries', async () => {
    mocks.search = 'branch=shifting&q=Beta';
    const page = Array.from({ length: 100 }, (_, i) => ({
      ...root,
      hash: 'sha256:d' + i,
      message: i ? 'Other' : 'Beta',
    }));
    mocks.loadCommits
      .mockResolvedValueOnce(page)
      .mockRejectedValueOnce(new Error('Connection lost'))
      .mockResolvedValueOnce([page[98], root])
      .mockResolvedValueOnce([selected, root]);
    render(<CommitHistoryPage projectId="proj_test" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Load older commits' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Connection lost');
    expect(screen.getByRole('button', { name: /Beta/ })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Retry history' }));
    expect(await screen.findByRole('button', { name: 'Refresh history' })).toBeVisible();
    expect(document.querySelectorAll('[data-item-id]')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh history' }));
    expect(await screen.findByText('0 matches · 2 commits loaded')).toBeVisible();
    expect(screen.getByRole('searchbox')).toHaveValue('Beta');
  });

  it('loads the exact snapshot of an automatically selected summary-only entry', async () => {
    mocks.loadCommits.mockResolvedValue([
      { ...selected, contentUnavailable: true, content: { trees: [], relations: [] } },
      root,
    ]);
    render(<CommitHistoryPage projectId="proj_test" />);
    expect(await screen.findByText('Revised')).toBeInTheDocument();
    expect(mocks.loadCommit).toHaveBeenCalledExactlyOnceWith(selected.hash, 'proj_test');
  });

  it('intersects date, author and title filters and rejects reversed ranges', async () => {
    mocks.search = 'branch=dates&q=Update&author=Maya+Chen';
    render(<CommitHistoryPage projectId="proj_test" />);
    await screen.findByRole('button', { name: /Update title/ });
    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2026-08-01' } });
    fireEvent.change(screen.getByLabelText('To date'), { target: { value: '2026-07-01' } });
    expect(screen.getByRole('alert')).toHaveTextContent('end date');
    expect(screen.queryByRole('button', { name: /Update title/ })).toBeNull();
    fireEvent.change(screen.getByLabelText('To date'), { target: { value: '2026-09-05' } });
    expect(screen.getByRole('button', { name: /Update title/ })).toBeVisible();
    expect(mocks.search).toContain('from=2026-08-01&to=2026-09-05');
    expect(mocks.loadCommits).toHaveBeenCalledTimes(1);
  });

  it('cancels reads on a branch switch and ignores a late response', async () => {
    let finish!: (value: ApiCommit[]) => void;
    const delayed = new Promise<ApiCommit[]>((resolve) => {
      finish = resolve;
    });
    mocks.search = 'branch=waiting&view=list';
    mocks.loadCommits.mockReturnValueOnce(delayed).mockResolvedValueOnce([root]);
    render(<CommitHistoryPage projectId="proj_test" />);
    await waitFor(() => expect(mocks.loadCommits).toHaveBeenCalledTimes(1));
    const signal = mocks.loadCommits.mock.calls[0][4];
    act(() => navigate('/project/proj_test/history?branch=main&view=list'));
    expect(await screen.findByRole('button', { name: /Initial state/ })).toBeInTheDocument();
    expect(signal.aborted).toBe(true);
    await act(async () => {
      finish([selected]);
      await delayed;
    });
    expect(screen.queryByRole('button', { name: /Update title/ })).toBeNull();
  });

  it('restores a valid branch and participant on plain entry without changing focused lists', async () => {
    mocks.pathname = '/team/repo/history';
    mocks.search = '';
    const page = <CommitHistoryPage projectId="proj_test" />;
    const first = render(page);
    await screen.findByRole('button', { name: /Update title/ });
    fireEvent.change(screen.getByRole('combobox', { name: 'History branch filter' }), {
      target: { value: 'main' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    await screen.findByRole('option', { name: 'Maya Chen' });
    fireEvent.change(screen.getByRole('combobox', { name: 'Participant filter' }), {
      target: { value: 'Maya Chen' },
    });
    first.unmount();
    mocks.pathname = '/team/repo/history';
    mocks.search = 'q=Initial';
    const linked = render(page);
    expect(await screen.findByRole('button', { name: /Initial state/ })).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Participant filter' })).toHaveValue('all');
    linked.unmount();
    mocks.search = '';
    const returned = render(page);
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'History branch filter' })).toHaveValue('main')
    );
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Participant filter' })).toHaveValue('Maya Chen')
    );
    expect(screen.queryByRole('button', { name: /Initial state/ })).toBeNull();
    returned.unmount();
    mocks.pathname = '/team/repo/history';
    mocks.search = '';
    mocks.loadBranches.mockResolvedValue({ branches: [{ name: 'other' }] });
    render(page);
    await screen.findByRole('option', { name: 'other' });
    expect(screen.getByRole('combobox', { name: 'History branch filter' })).toHaveValue('all');
  });

  it('filters the list by search text and author', async () => {
    mocks.loadCommits.mockResolvedValue([selected, root]);
    render(<CommitHistoryPage projectId="proj_test" />);

    expect(screen.queryByRole('searchbox')).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Filters' }));
    const search = await screen.findByRole('searchbox', { name: 'Search commits' });
    fireEvent.change(search, { target: { value: 'Initial' } });
    expect(screen.getByRole('button', { name: /Initial state/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Update title/ })).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: '' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Participant filter' }), {
      target: { value: 'Maya Chen' },
    });
    expect(screen.getByRole('button', { name: /Update title/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Initial state/ })).not.toBeInTheDocument();

    expect(mocks.loadCommits).toHaveBeenCalledTimes(1);
  });

  it('keeps rapid search input immediate and updates its URL without a server navigation', async () => {
    render(<CommitHistoryPage projectId="proj_test" />);
    await screen.findByRole('button', { name: /Update title/ });
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    const search = screen.getByRole('searchbox', { name: 'Search commits' });
    // Keep URL propagation pending while the user types, as in a busy router.
    vi.mocked(window.history.replaceState).mockImplementation(() => {});
    for (const value of ['U', 'Up', 'Upd', 'Upda', 'Update']) {
      fireEvent.change(search, { target: { value } });
      expect(search).toHaveValue(value);
    }
    expect(window.history.replaceState).toHaveBeenLastCalledWith(
      null,
      '',
      '/project/proj_test/history?branch=main&view=list&filters=open&q=Update'
    );
    expect(mocks.routerReplace).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /Initial state/ })).not.toBeInTheDocument();
    act(() => navigate('/project/proj_test/history?branch=main&view=list&q=Initial'));
    expect(search).toHaveValue('Initial');
    expect(screen.queryByRole('button', { name: /Update title/ })).not.toBeInTheDocument();
  });

  it('restores filters from a permalink and preserves them when selecting a commit', async () => {
    mocks.search = new URLSearchParams({
      branch: 'main',
      view: 'list',
      author: 'Maya Chen',
      q: 'Update',
      returnTo: '/team/repo/community',
    }).toString();
    render(<CommitHistoryPage projectId="proj_test" />);
    choose(await screen.findByRole('button', { name: /Update title/ }));
    await screen.findByRole('heading', { name: 'Update title' });
    expect(new URLSearchParams(mocks.search).get('commit')).toBe(selected.hash);
    expect(
      screen.queryByRole('link', { name: 'View this version in State' })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search commits' })).toHaveValue('Update');
    expect(screen.getByRole('combobox', { name: 'Participant filter' })).toHaveValue('Maya Chen');
    expect(screen.queryByRole('button', { name: /Initial state/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to previous page' }));
    expect(mocks.routerPush).toHaveBeenLastCalledWith('/team/repo/community');
  });

  it('loads an exact permalink outside the fetched history window, including after refresh', async () => {
    mocks.search = `view=list&branch=main&commit=${encodeURIComponent(selected.hash)}`;
    mocks.loadCommits.mockResolvedValue([]);
    const first = render(<CommitHistoryPage projectId="proj_test" />);
    expect(await screen.findByText('Revised', { exact: true })).toBeInTheDocument();
    expect(mocks.loadCommit).toHaveBeenCalledWith(selected.hash, 'proj_test');
    expect(mocks.loadCommit).toHaveBeenCalledWith(root.hash, 'proj_test');
    first.unmount();
    render(<CommitHistoryPage projectId="proj_test" />);
    expect(await screen.findByText('Revised', { exact: true })).toBeInTheDocument();
  });

  it.each([
    ['missing', null],
    ['wrong project', { ...selected, project_id: 'another-project' }],
    ['wrong hash', { ...selected, hash: 'sha256:wrong' }],
  ])('does not substitute a %s revision with the current state', async (_case, response) => {
    mocks.search = `view=list&commit=${encodeURIComponent(selected.hash)}`;
    mocks.loadCommits.mockResolvedValue([]);
    if (response) mocks.loadCommit.mockResolvedValue(response);
    else mocks.loadCommit.mockRejectedValue(new Error('Revision not found'));
    render(<CommitHistoryPage projectId="proj_test" />);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Commit YAML' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to history' }));
    expect(await screen.findByText('No commits found')).toBeInTheDocument();
  });

  it('follows browser back and forward changes to the selected revision', async () => {
    render(<CommitHistoryPage projectId="proj_test" />);
    choose(await screen.findByRole('button', { name: /Update title/ }));
    await screen.findByRole('heading', { name: 'Update title' });
    const detail = `/project/proj_test/history?${mocks.search}`;
    act(() => navigate('/project/proj_test/history?branch=main&view=list'));
    expect(await screen.findByRole('button', { name: /Update title/ })).toBeInTheDocument();
    act(() => navigate(detail));
    expect(await screen.findByRole('region', { name: 'Selected commit' })).toHaveTextContent(
      'Revised'
    );
  });

  it('uses the History list for old canvas links and keeps the selected commit', async () => {
    mocks.search = new URLSearchParams({
      branch: 'main',
      view: 'canvas',
      commit: root.hash,
    }).toString();
    render(<CommitHistoryPage projectId="proj_test" />);

    expect(await screen.findByRole('heading', { name: 'Initial state' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Commit list' })).toBeInTheDocument();
    expect(screen.getByText('Empty base · initial commit')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'State evolution' })).not.toBeInTheDocument();
  });

  it('falls back to State for an unsafe return link and keeps branch filtering', async () => {
    mocks.search = 'view=list&returnTo=https%3A%2F%2Fexample.com';
    render(<CommitHistoryPage projectId="proj_test" />);
    await screen.findByRole('button', { name: /Update title/ });
    expect(mocks.loadCommits).toHaveBeenCalledWith(
      'proj_test',
      undefined,
      100,
      0,
      expect.any(AbortSignal)
    );
    fireEvent.click(screen.getByRole('button', { name: 'Back to State' }));
    expect(mocks.routerPush).toHaveBeenLastCalledWith(
      '/project/proj_test?view=overview&branch=main'
    );
    fireEvent.change(screen.getByRole('combobox', { name: 'History branch filter' }), {
      target: { value: 'main' },
    });
    await waitFor(() =>
      expect(mocks.loadCommits).toHaveBeenLastCalledWith(
        'proj_test',
        'main',
        100,
        0,
        expect.any(AbortSignal)
      )
    );
  });

  it('shows a branch read failure and retries it', async () => {
    mocks.search = 'branch=all';
    mocks.loadBranches
      .mockRejectedValueOnce(new Error('Branch service unavailable'))
      .mockResolvedValueOnce({ branches: [{ branch_id: 'feature', name: 'feature' }] });
    render(<CommitHistoryPage projectId="proj_test" />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Branch service unavailable');
    expect(
      await screen.findByRole('combobox', { name: 'History branch filter' })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry branches' }));
    expect(await screen.findByRole('option', { name: 'feature' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('switches numbered previews without a route navigation or reloading the history', async () => {
    mocks.pathname = '/team/repo/history';
    mocks.search = 'view=list';
    mocks.loadCommits.mockResolvedValue([
      { ...selected, address_number: '42' },
      { ...root, address_number: '41' },
    ]);
    const view = render(<CommitHistoryPage projectId="proj_test" />);
    const row = await screen.findByRole('button', { name: /Initial state/ });
    const list = screen.getByRole('region', { name: 'Commit list' });
    for (const number of ['41', '42']) {
      fireEvent.click(number === '41' ? row : screen.getByRole('button', { name: /Update title/ }));
      expect(window.history.pushState).toHaveBeenLastCalledWith(
        null,
        '',
        '/team/repo/history/' + number + '?view=list'
      );
      view.rerender(<CommitHistoryPage projectId="proj_test" previewNumber={number} />);
      expect(screen.getByRole('region', { name: 'Commit list' })).toBe(list);
      expect(
        screen.getByRole('heading', { name: number === '41' ? 'Initial state' : 'Update title' })
      ).toBeVisible();
    }
    fireEvent.click(screen.getByRole('button', { name: /Update title/ }));
    expect(window.history.pushState).toHaveBeenCalledTimes(2);
    expect(mocks.routerPush).not.toHaveBeenCalled();
    expect(mocks.routerReplace).not.toHaveBeenCalled();
    expect(mocks.loadCommits).toHaveBeenCalledTimes(1);
    expect(mocks.loadBranches).toHaveBeenCalledTimes(1);
    expect(mocks.resolveAddress).not.toHaveBeenCalled();
    expect(mocks.loadCommit).not.toHaveBeenCalled();
  });

  it('keeps a missing numbered preview pinned and retries its exact lookup without replacing the list', async () => {
    mocks.pathname = '/team/repo/history/41';
    mocks.search = 'view=list';
    mocks.loadCommits.mockResolvedValue([{ ...selected, address_number: '42' }]);
    mocks.resolveAddress
      .mockRejectedValueOnce(new Error('Commit unavailable'))
      .mockResolvedValueOnce({ number: '41', id: root.hash });
    render(<CommitHistoryPage projectId="proj_test" previewNumber="41" />);
    const list = screen.getByRole('region', { name: 'Commit list' });
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load commit #41');
    expect(mocks.resolveAddress).toHaveBeenCalledWith('proj_test', 'commit', '41');
    expect(mocks.archive).not.toHaveBeenCalled();
    expect(mocks.loadCommit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Retry loading commit' }));
    expect(await screen.findByRole('heading', { name: 'Initial state' })).toBeVisible();
    expect(mocks.loadCommit).toHaveBeenCalledWith(root.hash, 'proj_test');
    expect(screen.getByRole('region', { name: 'Commit list' })).toBe(list);
    expect(mocks.loadCommits).toHaveBeenCalledTimes(1);
  });

  it('drops the loaded history on access invalidation without automatically retrying a denied request', async () => {
    mocks.pathname = '/team/repo/history/42';
    mocks.search = 'view=list';
    mocks.loadCommits.mockResolvedValue([{ ...selected, address_number: '42' }, root]);
    render(<CommitHistoryPage projectId="proj_test" previewNumber="42" />);
    expect(await screen.findByRole('heading', { name: 'Update title' })).toBeVisible();
    act(() => invalidateSessionReads());
    expect(screen.queryByRole('region', { name: 'Commit list' })).toBeNull();
    expect(screen.queryByText('Update title')).toBeNull();
    expect(mocks.loadCommits).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Update title' })).toBeVisible();
    expect(mocks.loadCommits).toHaveBeenCalledTimes(2);
  });

  it('preserves a branch History source across numbered detail and back, and returns All to the repository list', async () => {
    mocks.pathname = '/team/repo/branches/feature%2Frelease/history';
    mocks.search = 'view=list&q=Update';
    mocks.loadCommits.mockResolvedValue([
      { ...selected, address_number: '42', branch: 'feature/release' },
    ]);
    mocks.loadBranches.mockResolvedValue({
      branches: [{ name: 'feature/release' }, { name: 'main' }],
    });
    const view = render(<CommitHistoryPage projectId="proj_test" />);
    choose(await screen.findByRole('button', { name: /Update title/ }));
    const url = new URL(mocks.pathname + '?' + mocks.search, 'http://local');
    expect(url.pathname).toBe('/team/repo/history/42');
    expect(url.searchParams.has('branch')).toBe(false);
    expect(url.searchParams.get('returnTo')).toBe(
      '/team/repo/branches/feature%2Frelease/history?view=list&q=Update'
    );
    view.rerender(<CommitHistoryPage projectId="proj_test" previewNumber="42" />);
    expect(await screen.findByRole('combobox', { name: 'History branch filter' })).toHaveValue(
      'feature/release'
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(window.history.replaceState).toHaveBeenLastCalledWith(
      null,
      '',
      '/team/repo/branches/feature%2Frelease/history?view=list&q=Update'
    );
    view.rerender(<CommitHistoryPage projectId="proj_test" />);
    fireEvent.change(screen.getByRole('combobox', { name: 'History branch filter' }), {
      target: { value: 'all' },
    });
    expect(mocks.routerReplace).toHaveBeenLastCalledWith('/team/repo/history?view=list&q=Update', {
      scroll: false,
    });
  });
});
