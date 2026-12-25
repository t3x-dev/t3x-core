// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectDirectoryPage } from '@/components/project/ProjectDirectoryPage';
import { dispatchCommitCreated } from '@/hooks/commits/commitEvents';
import { checkRepositoryName, fetchDeletedProjects, resolveRepository } from '@/queries/projects';
import { useProjectStore } from '@/store/projectStore';
import { useSettingsStore } from '@/store/settingsStore';
import type { Project } from '@/types/api';

vi.mock('@/queries/projects', () => ({
  checkRepositoryName: vi.fn(),
  fetchDeletedProjects: vi.fn(),
  resolveRepository: vi.fn().mockResolvedValue({}),
}));

const routerPush = vi.fn();
const selectNamespace = vi.fn();
let namespaceAccounts: Array<{ namespace: { slug: string; namespace_id: string } }> = [];
vi.mock('@/hooks/accounts/useNamespaceAccounts', () => ({
  useNamespaceAccounts: () => ({
    accounts: namespaceAccounts,
    activeAccount: namespaceAccounts[0] ?? null,
    selectNamespace,
  }),
}));

function selectOption(label: string, option: string) {
  fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'Enter' });
  fireEvent.keyDown(screen.getByRole('option', { name: option, exact: true }), { key: 'Enter' });
}

function openActions(name = 'prd-workflow') {
  fireEvent.keyDown(screen.getByRole('button', { name: `Actions for ${name}` }), { key: 'Enter' });
}

const createProject = vi.fn();
const refreshProjects = vi.fn();
const loadMore = vi.fn();
const removeProject = vi.fn();
const renameProject = vi.fn();
const useProjectsArgs = vi.fn();
let hookError: string | null = null;
let hookLoading = false;
let hookHasMore = false;
let hookProjects: Project[] = [];
let countPage: Project[] | undefined;
let countError: string | null = null;
let currentPath = '/';
let currentQuery = '';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: routerPush }),
  usePathname: () => currentPath,
  useSearchParams: () => new URLSearchParams(currentQuery),
}));

const preloadHead = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/commits/useCommitsList', () => ({
  useCommitsList: () => ({ loadCommits: preloadHead }),
}));

vi.mock('next/link', () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({
    children,
    href,
    prefetch: _prefetch,
    scroll: _scroll,
    onNavigate,
    onClick,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    prefetch?: boolean;
    scroll?: boolean;
    onNavigate?: () => void;
  }) => (
    <a
      href={href}
      {...props}
      onClick={(event) => {
        onClick?.(event);
        if (
          onNavigate &&
          !event.defaultPrevented &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.altKey &&
          !event.shiftKey
        ) {
          event.preventDefault();
          onNavigate();
        }
      }}
    >
      {children}
    </a>
  ),
}));

vi.mock('@/hooks/projects/useProjects', () => ({
  useProjects: (
    ...args: [unknown, unknown, unknown, { enabled?: boolean; deferCounts?: boolean }]
  ) => {
    useProjectsArgs(...args);
    const counts = !args[3].deferCounts;
    return {
      create: createProject,
      error: counts ? countError : hookError,
      hasMore: hookHasMore,
      loadMore,
      loading: hookLoading,
      projects:
        args[3].enabled === false ? [] : counts ? (countPage ?? hookProjects) : hookProjects,
      refresh: refreshProjects,
      remove: removeProject,
      rename: renameProject,
    };
  },
}));

const projects: Project[] = [
  {
    project_id: 'proj_prd',
    name: 'prd-workflow',
    namespace: 't3x-dev',
    canonical_path: '/t3x-dev/prd-workflow',
    created_at: new Date(Date.now() - 12 * 60 * 1000).toISOString(),
    visibility: 'private',
    can_edit: true,
    can_delete: true,
    turns_count: 4,
    conversations_count: 1,
    commits_count: 1,
    branches_count: 1,
    outputs_count: 2,
    metadata: {
      description: 'PRD source review, YSchema validation, YOps commit, and output generation.',
    },
  },
  {
    project_id: 'proj_core',
    name: 't3x-core',
    namespace: 't3x-dev',
    canonical_path: '/t3x-dev/t3x-core',
    created_at: new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString(),
    visibility: 'private',
    can_edit: true,
    can_delete: true,
    turns_count: 12,
    conversations_count: 2,
    commits_count: 18,
    branches_count: 1,
    outputs_count: 0,
    metadata: {
      description: 'Version control for structured state.',
    },
  },
];

describe('ProjectDirectoryPage', () => {
  beforeEach(() => {
    vi.mocked(checkRepositoryName).mockReset();
    vi.mocked(fetchDeletedProjects)
      .mockReset()
      .mockResolvedValue({ projects: [], limit: 21, offset: 0 });
    currentPath = '/';
    currentQuery = '';
    routerPush.mockReset();
    selectNamespace.mockReset();
    namespaceAccounts = [];
    createProject.mockReset();
    refreshProjects.mockReset();
    loadMore.mockReset();
    removeProject.mockReset();
    renameProject.mockReset();
    useProjectsArgs.mockReset();
    window.localStorage.clear();
    hookError = null;
    hookLoading = false;
    hookHasMore = false;
    hookProjects = projects;
    countPage = undefined;
    countError = null;
    preloadHead.mockReset().mockResolvedValue([]);
    useProjectStore.setState({
      directoryStateEntry: null,
      error: null,
      initialized: true,
      loading: false,
      projects: [],
      details: {},
    });
  });

  it.each([
    ['design1', 'prd-workflow', '/t3x-dev/prd-workflow', '/project/proj_prd?branch=main'],
    [
      'design2',
      'Compose',
      '/t3x-dev/prd-workflow/workspace-shell',
      '/project/proj_prd?tab=workspace-shell',
    ],
    [
      'design2',
      'Review draft',
      '/t3x-dev/prd-workflow/workspace-shell?tool=review',
      '/project/proj_prd?tool=review&tab=workspace-shell',
    ],
    [
      'design3',
      'Pull requests',
      '/t3x-dev/prd-workflow/pull-requests',
      '/project/proj_prd?tab=pull-requests',
    ],
  ] as const)('opens the intended task for canonical and ID-only repositories in %s', async (design, label, canonical, legacy) => {
    useSettingsStore.setState({ designVariant: design });
    currentPath = '/t3x-dev';
    try {
      const view = render(<ProjectDirectoryPage />);
      const row = (await screen.findByRole('link', { name: 'prd-workflow', exact: true })).closest(
        'article'
      )!;
      expect(within(row).getByRole('link', { name: label })).toHaveAttribute('href', canonical);
      hookProjects = [{ ...projects[0], canonical_path: null }];
      view.rerender(<ProjectDirectoryPage />);
      expect(within(row).getByRole('link', { name: label })).toHaveAttribute('href', legacy);
    } finally {
      useSettingsStore.setState({ designVariant: 'design1' });
    }
  });

  it.each([
    true,
    false,
  ])('offers the same seven destinations in every layout (canonical=%s)', (canonical) => {
    hookProjects = [
      { ...projects[0], canonical_path: canonical ? projects[0].canonical_path : null },
    ];
    const base = canonical ? '/t3x-dev/prd-workflow' : '/project/proj_prd';
    const destinations = (links: HTMLElement[]) =>
      Object.fromEntries(
        links.map((link) => [link.textContent?.trim(), link.getAttribute('href')])
      );
    const card = render(<ProjectDirectoryPage scope="accessible" />);
    const trigger = screen.getByRole('button', { name: 'Shortcuts for prd-workflow' });
    fireEvent.keyDown(trigger, { key: 'Enter' });
    const menu = screen.getByRole('menu');
    const links = within(menu).getAllByRole('menuitem');
    const shortcuts = destinations(links);
    expect(links).toHaveLength(7);
    expect(shortcuts).toEqual({
      Structure: base + (canonical ? '?view=structure' : '?view=structure&branch=main'),
      History: expect.stringContaining(base + '/'),
      Compose: base + (canonical ? '/workspace-shell' : '?tab=workspace-shell'),
      Schema: base + (canonical ? '/branches/main/schemas' : '?tab=schemas'),
      'Review draft':
        base + (canonical ? '/workspace-shell?tool=review' : '?tool=review&tab=workspace-shell'),
      'Pull requests': base + (canonical ? '/pull-requests' : '?tab=pull-requests'),
      Runs: base + (canonical ? '/checks' : '?tab=checks'),
    });
    expect(shortcuts.History).toMatch(/\/history(?:\?|$)/);
    expect(preloadHead).not.toHaveBeenCalled();
    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    card.unmount();
    try {
      for (const designVariant of ['design2', 'design3'] as const) {
        useSettingsStore.setState({ designVariant });
        const board = render(<ProjectDirectoryPage scope="accessible" />);
        const row = screen.getByRole('article');
        const inline = within(row)
          .getAllByRole('link')
          .filter((link) => link.textContent !== 'prd-workflow');
        expect(destinations(inline)).toEqual(shortcuts);
        board.unmount();
      }
    } finally {
      useSettingsStore.setState({ designVariant: 'design1' });
    }
  });

  it('opens each card directly and reserves its menu for management actions', () => {
    render(<ProjectDirectoryPage scope="accessible" />);
    expect(screen.queryByRole('group', { name: 'Repository tasks' })).toBeNull();
    const link = screen.getByRole('link', { name: 't3x-core', exact: true });
    const card = within(link.closest('article')!);
    expect(card.getAllByRole('link')).toEqual([link]);
    expect(link).toHaveAttribute('href', '/t3x-dev/t3x-core');
    expect(card.queryByText('Compose')).toBeNull();
    openActions('t3x-core');
    const menu = within(screen.getByRole('menu'));
    expect(menu.getAllByRole('menuitem')).toHaveLength(3);
    expect(menu.getByRole('menuitem', { name: 'Rename repository t3x-core' })).toBeVisible();
    expect(menu.getByRole('menuitem', { name: 'Repository settings' })).toHaveAttribute(
      'href',
      '/t3x-dev/t3x-core/settings'
    );
    expect(menu.getByRole('menuitem', { name: 'Delete repository t3x-core' })).toBeVisible();
    expect(preloadHead).not.toHaveBeenCalled();
  });

  it.each([
    'design2',
    'design3',
  ] as const)('switches the selected repository in %s and preserves the filter context', async (design) => {
    currentPath = '/t3x-dev';
    useSettingsStore.setState({ designVariant: design });
    try {
      render(<ProjectDirectoryPage />);
      if (design === 'design2')
        fireEvent.click(
          within(screen.getByRole('navigation', { name: 'Repository index' })).getByRole('button', {
            name: 't3x-core',
          })
        );
      else
        fireEvent.change(screen.getByRole('combobox', { name: 'Repository', exact: true }), {
          target: { value: 'proj_core' },
        });
      const row = (await screen.findByRole('link', { name: 't3x-core', exact: true })).closest(
        'article'
      )!;
      expect(within(row).getByRole('link', { name: 'Pull requests' })).toHaveAttribute(
        'href',
        '/t3x-dev/t3x-core/pull-requests'
      );
      expect(preloadHead).not.toHaveBeenCalled();
      fireEvent.change(screen.getByRole('searchbox', { name: 'Find a repository' }), {
        target: { value: 'prd-workflow' },
      });
      await screen.findByRole('link', { name: 'prd-workflow', exact: true });
    } finally {
      useSettingsStore.setState({ designVariant: 'design1' });
    }
  });

  it('passes the selected repository and its first State read to the destination on navigation', async () => {
    currentPath = '/t3x-dev';
    render(<ProjectDirectoryPage />);
    const link = await screen.findByRole('link', { name: 'prd-workflow', exact: true });
    expect(preloadHead).not.toHaveBeenCalled();
    expect(resolveRepository).not.toHaveBeenCalled();
    fireEvent.click(link);
    expect(preloadHead).toHaveBeenCalledExactlyOnceWith('proj_prd', 'main', 1);
    const entry = useProjectStore.getState().directoryStateEntry;
    expect(entry?.project).toMatchObject({
      id: 'proj_prd',
      canonical_path: '/t3x-dev/prd-workflow',
    });
    expect(entry?.head).toBe(preloadHead.mock.results[0].value);
    expect(resolveRepository).toHaveBeenCalledExactlyOnceWith('t3x-dev', 'prd-workflow');
    expect(entry?.address).toBe(vi.mocked(resolveRepository).mock.results[0].value);
    dispatchCommitCreated({ projectId: 'other', branch: 'main', hash: 'unrelated' });
    dispatchCommitCreated({ projectId: 'proj_prd', branch: 'other', hash: 'unrelated' });
    expect(entry?.headValidity?.aborted).toBe(false);
    dispatchCommitCreated({ projectId: 'proj_prd', branch: 'main', hash: 'committed' });
    expect(entry?.headValidity?.aborted).toBe(true);
  });

  it('renders the organization-level repository directory as the app entrypoint', () => {
    currentPath = '/t3x-dev';
    render(<ProjectDirectoryPage />);

    expect(screen.getByText('t3x-dev').closest('a')).toHaveAttribute('href', '/t3x-dev');
    const banner = screen.getByRole('heading', { name: 'Repositories 2' }).closest('header')!;
    expect(banner.querySelector('svg[aria-hidden="true"] defs')).toBeInTheDocument();
    expect(
      within(banner)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href'))
    ).toEqual(['/t3x-dev/new', '/t3x-dev?view=deleted']);
    expect(screen.queryByRole('heading', { name: 'Recently opened' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Pinned repositories' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /^Repositories/ })).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Projects', current: 'page' })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'href',
      '/settings?namespace=t3x-dev&returnTo=%2Ft3x-dev'
    );
    expect(screen.queryByRole('link', { name: 'Docs' })).not.toBeInTheDocument();
    const header = within(screen.getByRole('link', { name: 'T3X home' }).closest('header')!);
    expect(header.getByRole('link', { name: 'Discover' })).toHaveAttribute('href', '/explore');
    expect(header.getByRole('link', { name: 'Browse' })).toHaveAttribute('href', '/explore/browse');
    expect(header.queryByRole('link', { name: 'New repository' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New repository' })).toHaveAttribute(
      'href',
      '/t3x-dev/new'
    );
    expect(screen.queryByText('hi@t3x.dev')).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /prd-workflow/i })[0]).toHaveAttribute(
      'href',
      '/t3x-dev/prd-workflow'
    );
    expect(screen.getByTitle('/t3x-dev/prd-workflow')).toHaveAttribute(
      'href',
      '/t3x-dev/prd-workflow'
    );
    expect(screen.queryByRole('link', { name: 'Chats' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Canvas' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open navigation' })).not.toBeInTheDocument();
    expect(screen.queryByText('Type / to search t3x-dev')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Overview' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Status' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Schema' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Sort' })).not.toBeInTheDocument();
    expect(screen.queryByText('Project-first workbench')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Reviews' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Community' })).not.toBeInTheDocument();
    expect(screen.queryByText('People')).not.toBeInTheDocument();
    expect(screen.queryByText('Topics')).not.toBeInTheDocument();
    expect(screen.queryByText('Outputs 2')).not.toBeInTheDocument();
    expect(screen.getByTitle('18 commits')).toHaveTextContent('18 commits');
    expect(screen.getAllByText(/^Created /).length).toBe(projects.length);
    expect(screen.queryByText(/^Updated /)).not.toBeInTheDocument();
    expect(screen.queryByText('3 members')).not.toBeInTheDocument();
    expect(screen.queryByText('Outputs 19')).not.toBeInTheDocument();
    expect(screen.queryByText('YSchema pending')).not.toBeInTheDocument();
    expect(screen.queryByText('YSchema 3')).not.toBeInTheDocument();
  });

  it('renders a personal namespace directory with owner-scoped links', () => {
    hookProjects = projects.map((project) => ({
      ...project,
      namespace: 'lqw905',
      canonical_path: `/lqw905/${project.name}`,
    }));
    currentPath = '/lqw905';
    render(<ProjectDirectoryPage ownerSlug="lqw905" />);

    expect(screen.getByText('lqw905').closest('a')).toHaveAttribute('href', '/lqw905');
    expect(screen.queryByText('3 members')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'href',
      '/settings?namespace=lqw905&returnTo=%2Flqw905'
    );
    expect(screen.getAllByRole('link', { name: /prd-workflow/i })[0]).toHaveAttribute(
      'href',
      '/lqw905/prd-workflow'
    );
    expect(screen.getByTitle('/lqw905/prd-workflow')).toHaveAttribute(
      'href',
      '/lqw905/prd-workflow'
    );
    for (const link of screen.getAllByRole('link', { name: /new repository/i })) {
      expect(link).toHaveAttribute('href', '/lqw905/new');
    }
  });

  it('aggregates repositories the current user owns or can access', () => {
    namespaceAccounts = [{ namespace: { slug: 'test-b3', namespace_id: 'b3-id' } }];
    hookProjects = [
      {
        ...projects[0],
        namespace: 'test-b3',
        canonical_path: '/test-b3/prd-workflow',
      },
      {
        ...projects[1],
        namespace: 'test-a3',
        canonical_path: '/test-a3/t3x-core',
        can_edit: true,
        can_delete: false,
      },
    ];

    render(<ProjectDirectoryPage scope="accessible" />);

    expect(useProjectsArgs).toHaveBeenCalledWith(20, undefined, 'on-demand', {
      directoryUserId: undefined,
      deferCounts: true,
      enabled: true,
    });
    expect(screen.getByRole('heading', { name: /^Your repositories/ })).toBeInTheDocument();
    expect(screen.getByText('test-a3', { exact: true })).toHaveTextContent('Owner: test-a3');
    expect(screen.getByText('Editor access')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 't3x-core' })).toHaveAttribute(
      'href',
      '/test-a3/t3x-core'
    );
    expect(screen.getByRole('link', { name: 'New repository' })).toHaveAttribute(
      'href',
      '/test-b3/new'
    );
    expect(screen.queryByRole('link', { name: 'Deleted repositories' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Namespace' })).not.toBeInTheDocument();
    expect(selectNamespace).not.toHaveBeenCalled();

    const globalNavigation = within(screen.getByRole('navigation', { name: 'Global' }));
    expect(globalNavigation.getByRole('link', { name: 'Your repositories' })).toHaveAttribute(
      'href',
      '/repositories'
    );
    expect(globalNavigation.getByRole('link', { name: 'Your repositories' })).toHaveAttribute(
      'aria-current',
      'page'
    );
  });

  it('shows recently opened repositories only from local recent-open state', () => {
    window.localStorage.setItem('t3x:recent-projects', JSON.stringify(['proj_core', 'proj_prd']));

    render(<ProjectDirectoryPage />);

    const recentSection = screen
      .getByRole('heading', { name: 'Recently opened' })
      .closest('section');
    expect(recentSection).not.toBeNull();

    const recentLinks = within(recentSection as HTMLElement).getAllByRole('link');
    expect(recentLinks[0]).toHaveAttribute('href', '/t3x-dev/t3x-core');
    expect(recentLinks[1]).toHaveAttribute('href', '/t3x-dev/prd-workflow');
    expect(recentSection?.compareDocumentPosition(screen.getByRole('searchbox'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    fireEvent.click(screen.getByRole('button', { name: 'Recently opened' }));
    expect(screen.getAllByRole('article')[0]).toHaveTextContent('t3x-core');
    expect(
      screen.queryByRole('region', { name: 'Recently opened repositories' })?.querySelector('a')
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'All repositories' }));
    expect(screen.getAllByRole('article')[0]).toHaveTextContent('prd-workflow');
  });

  it('keeps recent repositories beyond the loaded page reachable without an eager scan', async () => {
    window.localStorage.setItem('t3x:recent-projects', JSON.stringify(['proj_core']));
    hookHasMore = true;
    hookProjects = [projects[0]];
    loadMore.mockImplementation(async () => {
      hookHasMore = false;
      hookProjects = projects;
      view.rerender(<ProjectDirectoryPage />);
      return true;
    });
    const view = render(<ProjectDirectoryPage />);
    expect(loadMore).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Recently opened' }));
    expect(await screen.findByRole('article')).toHaveTextContent('t3x-core');
    expect(loadMore).toHaveBeenCalledOnce();
  });

  it('fills in card metrics by ID after the lean page, without delaying links or showing false zeros', () => {
    hookProjects = [];
    hookLoading = true;
    const view = render(<ProjectDirectoryPage />);
    expect(useProjectsArgs).not.toHaveBeenCalledWith(20, 't3x-dev', 'on-demand', {
      directoryUserId: undefined,
      enabled: true,
    });

    hookLoading = false;
    hookProjects = projects.map((item) => ({
      ...item,
      commits_count: undefined,
      branches_count: undefined,
    }));
    countPage = [];
    view.rerender(<ProjectDirectoryPage />);
    const card = screen.getByRole('link', { name: 't3x-core' }).closest('article')!;
    expect(card).not.toHaveTextContent('0 commits');
    expect(useProjectsArgs).toHaveBeenCalledWith(20, 't3x-dev', 'on-demand', {
      directoryUserId: undefined,
      enabled: true,
    });
    countPage = [{ ...projects[1], name: 'old-name', can_edit: false }, projects[0]];
    view.rerender(<ProjectDirectoryPage />);
    expect(within(card).getByTitle('18 commits')).toHaveTextContent('18 commits');
    expect(within(card).getByTitle('1 branch')).toHaveTextContent('1 branch');
    expect(within(card).getByRole('button', { name: 'Actions for t3x-core' })).toBeVisible();
    expect(loadMore).not.toHaveBeenCalled();
  });

  it.each([
    'design2',
    'design3',
  ] as const)('fills in first-page counts automatically for %s', (design) => {
    useSettingsStore.setState({ designVariant: design });
    try {
      hookProjects = [{ ...projects[1], commits_count: undefined, branches_count: undefined }];
      countPage = [projects[1]];
      render(<ProjectDirectoryPage />);
      expect(screen.queryByRole('button', { name: 'Show commit and branch counts' })).toBeNull();
      expect(screen.getByText('18 commits')).toBeVisible();
    } finally {
      useSettingsStore.setState({ designVariant: 'design1' });
    }
  });

  it.each([
    'design1',
    'design2',
    'design3',
  ] as const)('keeps %s usable when counts fail and offers a retry', (designVariant) => {
    useSettingsStore.setState({ designVariant });
    try {
      hookProjects = [{ ...projects[0], commits_count: undefined, branches_count: undefined }];
      countPage = [];
      countError = 'Could not load counts';
      render(<ProjectDirectoryPage />);
      expect(screen.getByRole('link', { name: 'prd-workflow' })).toBeVisible();
      expect(screen.getByRole('alert')).toHaveTextContent(countError);
      fireEvent.click(screen.getByRole('button', { name: 'Retry commit and branch counts' }));
      expect(refreshProjects).toHaveBeenCalledOnce();
    } finally {
      useSettingsStore.setState({ designVariant: 'design1' });
    }
  });

  it('filters project rows without leaving the directory', () => {
    render(<ProjectDirectoryPage />);

    const search = screen.getByRole('searchbox', { name: 'Find a repository' });
    fireEvent.change(search, { target: { value: 'core' } });

    expect(screen.getAllByRole('link', { name: /t3x-core/i })).toHaveLength(1);
    expect(screen.queryByRole('link', { name: /prd-workflow/i })).not.toBeInTheDocument();
  });

  it('links repository creation to the organization-scoped creation page', () => {
    render(<ProjectDirectoryPage />);

    const createLinks = screen.getAllByRole('link', { name: /new repository/i });

    expect(createLinks.length).toBeGreaterThan(0);
    for (const link of createLinks) {
      expect(link).toHaveAttribute('href', '/t3x-dev/new');
    }
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(createProject).not.toHaveBeenCalled();
  });

  it('combines visibility and tag filters, searches all pages, and resets pagination', () => {
    hookProjects = Array.from({ length: 22 }, (_, index) => ({
      ...projects[0],
      project_id: `repo-${index}`,
      name: `repo-${index}`,
      canonical_path: `/t3x-dev/repo-${index}`,
      visibility: index === 21 ? 'public' : 'private',
      repository_profile: { tags: index === 21 ? ['schema-kit'] : ['config'] },
    }));
    const page = render(<ProjectDirectoryPage />);
    expect(screen.getAllByRole('article')).toHaveLength(20);
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getAllByRole('article')).toHaveLength(2);
    selectOption('Filter by visibility', 'Public');
    fireEvent.click(screen.getByRole('button', { name: 'Filter by tags' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'schema-kit' }));
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Search tags' }), { key: 'Escape' });
    expect(screen.getByRole('link', { name: 'repo-21' })).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    page.unmount();
    render(<ProjectDirectoryPage />);
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'repo-21' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getAllByRole('article')).toHaveLength(20);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a repository' }), {
      target: { value: 'schema-kit' },
    });
    expect(screen.getByRole('link', { name: 'repo-21' })).toBeInTheDocument();
  });

  it('recovers from no matches without dropping the repository search or other filters', () => {
    hookProjects = [
      {
        ...projects[0],
        name: 'Volunteer-Check-in',
        visibility: 'private',
        repository_profile: { tags: ['events'] },
      },
      {
        ...projects[1],
        name: 'Game',
        visibility: 'public',
        repository_profile: { tags: ['games'] },
      },
    ];
    render(<ProjectDirectoryPage />);
    const input = screen.getByRole('searchbox', { name: 'Find a repository' });
    fireEvent.change(input, { target: { value: 'Volunteer' } });
    fireEvent.click(screen.getByRole('button', { name: 'Filter by tags' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'games' }));
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Search tags' }), { key: 'Escape' });
    selectOption('Filter by visibility', 'Public');
    expect(screen.queryAllByRole('article')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Public filter' }));
    expect(input).toHaveValue('Volunteer');
    expect(screen.queryAllByRole('article')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Clear tag filters' }));
    expect(input).toHaveValue('Volunteer');
    expect(screen.getByRole('link', { name: 'Volunteer-Check-in' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Game' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(input).toHaveValue('');
    expect(screen.getAllByRole('article')).toHaveLength(2);
  });

  it('counts a tag once per repository and toggles its filter across spellings', () => {
    hookProjects = projects.map((project, index) => ({
      ...project,
      repository_profile: { tags: index ? ['dev'] : ['Dev', 'DEV'] },
    }));
    render(<ProjectDirectoryPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Filter by tags' }));
    const available = within(screen.getByRole('group', { name: 'Available tags' }));
    expect(available.getAllByRole('checkbox')).toHaveLength(1);
    expect(available.getByTitle('2 repositories')).toHaveTextContent('2');
    fireEvent.click(available.getByRole('checkbox', { name: 'Dev' }));
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Search tags' }), { key: 'Escape' });
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'DEV' })).not.toBeInTheDocument();
    const alternate = screen.getByRole('button', { name: 'dev' });
    expect(alternate).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(alternate);
    expect(screen.queryByRole('group', { name: 'Active tag filters' })).not.toBeInTheDocument();
  });

  it('searches and selects multiple exact tags using any-match filtering', () => {
    hookProjects = projects.map((project, index) => ({
      ...project,
      repository_profile: { tags: index ? ['#中文', 'device'] : ['Dev', 'dev'] },
    }));
    render(<ProjectDirectoryPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Filter by tags' }));
    const search = screen.getByRole('searchbox', { name: 'Search tags' });
    fireEvent.change(search, { target: { value: 'DE' } });
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    expect(screen.getByRole('checkbox', { name: 'device', exact: true })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Dev', exact: true }));
    expect(screen.getAllByRole('article')).toHaveLength(1);
    fireEvent.change(search, { target: { value: '中文' } });
    fireEvent.click(screen.getByRole('checkbox', { name: '#中文', exact: true }));
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(screen.getByText('Matches any selected tag.')).toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'missing' } });
    expect(screen.getByText('No matching tags.')).toBeInTheDocument();
    fireEvent.keyDown(search, { key: 'Escape' });
    const active = within(screen.getByRole('group', { name: 'Active tag filters' }));
    fireEvent.click(active.getByRole('button', { name: 'Remove tag Dev' }));
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 't3x-core' })).toBeInTheDocument();
    fireEvent.click(active.getByRole('button', { name: 'Remove tag #中文' }));
    expect(screen.getAllByRole('article')).toHaveLength(2);
  });

  it('pages the board selector and its task links together', () => {
    useSettingsStore.setState({ designVariant: 'design3' });
    try {
      hookProjects = Array.from({ length: 21 }, (_, index) => ({
        ...projects[0],
        project_id: `repo-${index}`,
        name: `repo-${index}`,
        canonical_path: `/team/repo-${index}`,
      }));
      render(<ProjectDirectoryPage />);
      const selector = screen.getByRole('combobox', { name: 'Repository', exact: true });
      const picker = within(selector.parentElement!);
      expect(picker.getByText('1–20 of 21 repositories')).toBeVisible();
      fireEvent.click(picker.getByRole('button', { name: 'Next page' }));
      expect(selector).toHaveValue('repo-20');
      expect(picker.getByText('21–21 of 21 repositories')).toBeVisible();
      expect(picker.getByRole('button', { name: 'Next page' })).toBeDisabled();
      expect(screen.getByRole('link', { name: 'Compose' })).toHaveAttribute(
        'href',
        '/team/repo-20/workspace-shell'
      );
      fireEvent.click(picker.getByRole('button', { name: 'Previous page' }));
      expect(selector).toHaveValue('repo-0');
    } finally {
      useSettingsStore.setState({ designVariant: 'design1' });
    }
  });

  it('paginates in fixed groups of 20 with the correct final page', () => {
    hookProjects = Array.from({ length: 42 }, (_, index) => ({
      ...projects[0],
      project_id: `repo-${index}`,
      name: `repo-${index}`,
    }));
    render(<ProjectDirectoryPage />);
    expect(
      screen.queryByRole('combobox', { name: 'Repositories per page' })
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(20);
    expect(screen.getByText('1–20 of 42 repositories')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(20);
    expect(screen.getByText('21–40 of 42 repositories')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(screen.getByText('41–42 of 42 repositories')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
  });

  it('renders the first page without requesting the next and searches later pages on demand', async () => {
    hookHasMore = true;
    loadMore.mockImplementation(async () => {
      hookHasMore = false;
      hookProjects = [
        ...projects,
        { ...projects[0], project_id: 'older-id', name: 'older-repository' },
      ];
      rerender(<ProjectDirectoryPage />);
      return true;
    });
    const { rerender } = render(<ProjectDirectoryPage />);
    expect(screen.getByRole('link', { name: 'prd-workflow' })).toBeInTheDocument();
    expect(loadMore).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a repository' }), {
      target: { value: 'older-repository' },
    });
    expect(await screen.findByRole('link', { name: 'older-repository' })).toBeInTheDocument();
    expect(loadMore).toHaveBeenCalledTimes(1);
  });

  it.each([
    false,
    undefined,
  ])('keeps the card link and hides the empty menu without management permissions (%s)', (permission) => {
    hookProjects = [{ ...projects[0], can_edit: permission, can_delete: permission }];
    render(<ProjectDirectoryPage />);
    expect(screen.getByRole('link', { name: 'prd-workflow', exact: true })).toHaveAttribute(
      'href',
      '/t3x-dev/prd-workflow'
    );
    expect(screen.queryByRole('button', { name: 'Actions for prd-workflow' })).toBeNull();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Shortcuts for prd-workflow' }), {
      key: 'Enter',
    });
    expect(screen.getByRole('menuitem', { name: 'Workspace' })).toHaveAttribute(
      'href',
      '/t3x-dev/prd-workflow/workspace-shell'
    );
    expect(screen.queryByRole('menuitem', { name: 'Compose' })).toBeNull();
    expect(
      screen.queryByRole('menuitem', { name: /Rename|Delete|Repository settings/ })
    ).toBeNull();
  });

  it('allows editors to rename without offering deletion', () => {
    hookProjects = [{ ...projects[0], can_delete: false }];
    render(<ProjectDirectoryPage />);
    openActions();
    expect(screen.getByRole('menuitem', { name: /Rename/ })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /Delete repository/ })).not.toBeInTheDocument();
  });

  it('routes to an available namespace and synchronizes the selected account after navigation', () => {
    namespaceAccounts = [
      { namespace: { slug: 't3x-dev', namespace_id: 'team-id' } },
      { namespace: { slug: 'alice', namespace_id: 'alice-id' } },
    ];
    const { rerender } = render(<ProjectDirectoryPage />);
    selectOption('Namespace', 'alice');
    expect(routerPush).toHaveBeenCalledWith('/alice');
    rerender(<ProjectDirectoryPage ownerSlug="alice" />);
    expect(selectNamespace).toHaveBeenCalledWith('alice-id');
    expect(screen.getByRole('link', { name: 'New repository' })).toHaveAttribute(
      'href',
      '/alice/new'
    );
  });

  it('renders a recoverable load failure without claiming the organization is empty', () => {
    hookError = 'Network request failed. Check your connection and try again.';
    hookProjects = [];

    render(<ProjectDirectoryPage />);

    expect(screen.getByRole('heading', { name: "Couldn't load repositories" })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'No repositories yet' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Repositories' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Recently opened' })).not.toBeInTheDocument();
  });

  it('retries a failed initial repository load from the failure state', () => {
    hookError = 'Network request failed. Check your connection and try again.';
    hookProjects = [];

    render(<ProjectDirectoryPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(refreshProjects).toHaveBeenCalledTimes(1);
  });

  it('previews and saves the backend-confirmed name through the shared project hook', async () => {
    vi.mocked(checkRepositoryName).mockResolvedValue({
      name: 'Renamed-PRD',
      changed: true,
      valid: true,
      available: true,
      code: null,
      message: null,
      namespace: 't3x-dev',
      canonical_path: '/t3x-dev/Renamed-PRD',
    });
    renameProject.mockResolvedValueOnce({
      ...projects[0],
      name: 'Renamed-PRD',
      canonical_path: '/t3x-dev/Renamed-PRD',
    } satisfies Project);

    render(<ProjectDirectoryPage />);

    openActions();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename repository prd-workflow' }));
    fireEvent.change(screen.getByLabelText('Repository name'), {
      target: { value: 'Renamed PRD' },
    });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
    expect(screen.getByText('/t3x-dev/Renamed-PRD')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(renameProject).toHaveBeenCalledWith('proj_prd', 'Renamed-PRD'));
  });

  it('deletes a backend project through the shared project hook', async () => {
    removeProject.mockResolvedValueOnce(undefined);

    render(<ProjectDirectoryPage />);

    openActions();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete repository prd-workflow' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(removeProject).toHaveBeenCalledWith('proj_prd'));
    expect(
      await screen.findByRole('link', { name: 'Manage deleted repositories' })
    ).toHaveAttribute('href', '/?view=deleted');
  });

  it.each(['empty', 'error'])('keeps a toolbar entry when the active list is %s', (state) => {
    hookProjects = [];
    if (state === 'error') hookError = 'Offline';
    currentPath = '/alice';
    render(<ProjectDirectoryPage ownerSlug="alice" />);
    const entry = screen.getByRole('link', { name: 'Deleted repositories' });
    expect(screen.getByRole('button', { name: 'Refresh repositories' })).toBeInTheDocument();
    expect(entry).toHaveAttribute('href', '/alice?view=deleted');
  });

  it('opens the URL-selected deleted view and preserves the active filter on return', async () => {
    const { rerender } = render(<ProjectDirectoryPage />);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a repository' }), {
      target: { value: 'core' },
    });
    currentQuery = 'view=deleted';
    rerender(<ProjectDirectoryPage />);
    expect(
      await screen.findByText('No deleted repositories to manage in this namespace.')
    ).toBeInTheDocument();
    expect(fetchDeletedProjects).toHaveBeenCalledWith(21, 0, 't3x-dev');
    expect(screen.getByRole('link', { name: 'Back to repositories' })).toHaveAttribute('href', '/');
    currentQuery = '';
    rerender(<ProjectDirectoryPage />);
    expect(screen.getByRole('searchbox', { name: 'Find a repository' })).toHaveValue('core');
  });

  it('keeps an unconfirmed delete in the dialog and asks for a refresh', async () => {
    removeProject.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    render(<ProjectDirectoryPage />);
    openActions();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete repository prd-workflow' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Its data and all names stay reserved');
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be confirmed');
    expect(
      screen.queryByRole('link', { name: 'Manage deleted repositories' })
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh list' }));
    expect(refreshProjects).toHaveBeenCalledOnce();
  });
});
