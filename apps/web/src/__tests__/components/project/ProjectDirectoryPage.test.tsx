// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectDirectoryPage } from '@/components/project/ProjectDirectoryPage';
import type { OpenReviews } from '@/domain/project/reviews';
import { dispatchCommitCreated } from '@/hooks/commits/commitEvents';
import { checkRepositoryName, fetchDeletedProjects, resolveRepository } from '@/queries/projects';
import { fetchOpenReviews, fetchWaitingReviews } from '@/queries/reviews';
import { useProjectStore } from '@/store/projectStore';
import type { Project } from '@/types/api';

vi.mock('@/queries/projects', () => ({
  checkRepositoryName: vi.fn(),
  fetchDeletedProjects: vi.fn(),
  resolveRepository: vi.fn().mockResolvedValue({}),
}));

const nothingOpen: OpenReviews = { total: 0, projects: [] };
let openReviews = nothingOpen;
let session = 0;
vi.mock('@/queries/reviews', () => ({
  fetchOpenReviews: vi.fn(),
  fetchWaitingReviews: vi.fn(),
}));
// A new account for each test, so that no answer is remembered from the test before.
vi.mock('@/hooks/projects/useOpenReviews', async () => {
  const { useQuery } = await import('@/hooks/shared/useQuery');
  const { fetchOpenReviews, fetchWaitingReviews } = await import('@/queries/reviews');
  return {
    useOpenReviews: (namespace: string | undefined, enabled: boolean) =>
      useQuery({
        queryKey: ['open-reviews', session, namespace],
        enabled,
        queryFn: () => fetchOpenReviews(namespace),
      }),
    useWaitingReviews: (namespace: string | undefined, enabled: boolean) =>
      useQuery({
        queryKey: ['waiting-reviews', session, namespace],
        enabled,
        queryFn: () => fetchWaitingReviews(namespace),
      }),
  };
});

const routerPush = vi.fn();
const selectNamespace = vi.fn();
let namespaceAccounts: Array<{ namespace: { slug: string; namespace_id: string } }> = [];
const { access } = vi.hoisted(() => ({ access: { of: 'member' } }));
vi.mock('@/hooks/accounts/useOwnerAccess', () => ({ useOwnerAccess: () => access.of }));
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

const rows = () => within(screen.getByRole('list', { name: 'Repositories' })).getAllByRole('link');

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
    session += 1;
    openReviews = nothingOpen;
    vi.mocked(fetchOpenReviews)
      .mockReset()
      .mockImplementation(async () => openReviews);
    vi.mocked(fetchWaitingReviews).mockReset().mockResolvedValue({ total: 0, reviews: [] });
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

  it('opens each repository directly and keeps management in its menu', () => {
    render(<ProjectDirectoryPage scope="accessible" />);
    const row = within(screen.getByRole('link', { name: /^t3x-core/ }).closest('li')!);
    expect(row.getAllByRole('link')).toHaveLength(1);
    expect(row.getByRole('link')).toHaveAttribute('href', '/t3x-dev/t3x-core');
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

  it('opens a repository that has no address yet by its ID', () => {
    hookProjects = [{ ...projects[0], canonical_path: null }];
    render(<ProjectDirectoryPage />);
    expect(rows()[0]).toHaveAttribute('href', '/project/proj_prd?branch=main');
  });

  it('says what changed last, what needs a person and when, in one row', async () => {
    const at = new Date(Date.now() - 5 * 60_000).toISOString();
    hookProjects = [
      { ...projects[0], last_change: { message: 'Raise the budget\n\nWhy', at } },
      { ...projects[1], last_change: null },
    ];
    openReviews = {
      total: 9,
      projects: [{ project_id: 'proj_prd', needs_decision: 2, blocked: 1, ready: 0 }],
    };
    const view = render(<ProjectDirectoryPage />);
    // The numbers count every repository, not only the page on screen.
    expect(await screen.findByRole('link', { name: 'Needs decision' })).toHaveAttribute(
      'href',
      '/?need=needs_decision'
    );
    const strip = screen.getByRole('link', { name: 'Ready' }).closest('dl')!;
    expect(
      within(strip)
        .getAllByRole('definition')
        .map((cell) => cell.textContent)
    ).toEqual(['9', '1', '1', '0']);
    expect(rows().map((row) => row.textContent)).toEqual([
      'prd-workflow Raise the budget Private Needs decision 5m ago',
      't3x-core No changes yet Private  5h ago',
    ]);
    openActions();
    expect(screen.getByRole('menuitem', { name: 'Open reviews' })).toHaveAttribute(
      'href',
      '/t3x-dev/prd-workflow/reviews'
    );
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });

    currentQuery = 'need=blocked';
    view.rerender(<ProjectDirectoryPage />);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toHaveTextContent('Blocked');
    expect(screen.getByRole('link', { name: 'Blocked' })).toHaveAttribute('href', '/');

    currentQuery = 'need=ready';
    view.rerender(<ProjectDirectoryPage />);
    expect(
      screen.getByRole('heading', { name: 'No repository has the status Ready' })
    ).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Show all repositories' }));
    expect(routerPush).toHaveBeenCalledWith('/', { scroll: false });
  });

  it('passes the selected repository and its first State read to the destination on navigation', async () => {
    currentPath = '/t3x-dev';
    render(<ProjectDirectoryPage />);
    const link = await screen.findByRole('link', { name: /^prd-workflow/ });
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
    expect(screen.getByRole('heading', { name: 'Repositories' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Deleted repositories' })).toHaveAttribute(
      'href',
      '/t3x-dev?view=deleted'
    );
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'href',
      '/settings?namespace=t3x-dev&returnTo=%2Ft3x-dev'
    );
    expect(screen.queryByRole('link', { name: 'Docs' })).not.toBeInTheDocument();
    const header = within(screen.getByRole('link', { name: 'T3X home' }).closest('header')!);
    expect(header.getByRole('link', { name: 'Discover' })).toHaveAttribute('href', '/explore');
    expect(header.queryByRole('link', { name: 'New project' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New project' })).toHaveAttribute(
      'href',
      '/t3x-dev/new'
    );
    expect(screen.queryByText('hi@t3x.dev')).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /prd-workflow/i })[0]).toHaveAttribute(
      'href',
      '/t3x-dev/prd-workflow'
    );
    // The numbers of a card say little about a repository.
    expect(screen.queryByText(/18 commits|^Created /)).not.toBeInTheDocument();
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
    for (const link of screen.getAllByRole('link', { name: /new project/i })) {
      expect(link).toHaveAttribute('href', '/lqw905/new');
    }
  });

  it('shows an invited person the projects of the owner that they can open', () => {
    access.of = 'guest';
    hookProjects = projects.map((project, index) => ({
      ...project,
      namespace: index ? 'maya' : 'someone-else',
      canonical_path: `/${index ? 'maya' : 'someone-else'}/${project.name}`,
    }));
    render(<ProjectDirectoryPage ownerSlug="maya" />);
    access.of = 'member';
    expect(screen.getByRole('heading', { name: 'maya' })).toBeVisible();
    const list = screen.getByRole('list', { name: 'Projects of maya' });
    expect(list.querySelectorAll('li')).toHaveLength(projects.length - 1);
    // Their settings and new projects are not for a guest.
    expect(screen.queryByRole('link', { name: 'Settings' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'New project' })).toBeNull();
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
      sort: 'updated',
    });
    // Only a repository of someone else says whose it is.
    expect(rows()[0]).toHaveTextContent(/^prd-workflow/);
    expect(screen.getByRole('link', { name: /^test-a3\/t3x-core/ })).toHaveAttribute(
      'href',
      '/test-a3/t3x-core'
    );
    expect(screen.getByRole('link', { name: 'New project' })).toHaveAttribute(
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

  it('puts the repositories opened on this browser first, from every page', async () => {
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
    selectOption('Sort repositories', 'Recently opened');
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(rows()[0]).toHaveTextContent('t3x-core');
    expect(loadMore).toHaveBeenCalledOnce();
  });

  it('fills in the last change after the lean page, without claiming that there is none', () => {
    hookProjects = [];
    hookLoading = true;
    const view = render(<ProjectDirectoryPage />);
    const second = { directoryUserId: undefined, enabled: true, sort: 'updated' };
    expect(useProjectsArgs).not.toHaveBeenCalledWith(20, 't3x-dev', 'on-demand', second);

    hookLoading = false;
    hookProjects = projects;
    countPage = [];
    view.rerender(<ProjectDirectoryPage />);
    const row = screen.getByRole('link', { name: /^t3x-core/ });
    expect(row).not.toHaveTextContent('No changes yet');
    expect(useProjectsArgs).toHaveBeenCalledWith(20, 't3x-dev', 'on-demand', second);
    countPage = [
      {
        ...projects[1],
        name: 'old-name',
        can_edit: false,
        last_change: { message: 'Raise the budget', at: new Date().toISOString() },
      },
    ];
    view.rerender(<ProjectDirectoryPage />);
    expect(row).toHaveTextContent('t3x-core Raise the budget');
    expect(screen.getByRole('button', { name: 'Actions for t3x-core' })).toBeVisible();
    expect(loadMore).not.toHaveBeenCalled();
  });

  it('stays usable when the last changes or open reviews fail, and offers a retry', async () => {
    countPage = [];
    countError = 'Offline';
    render(<ProjectDirectoryPage />);
    expect(rows()).toHaveLength(2);
    expect(screen.getByRole('alert')).toHaveTextContent(
      "Couldn't load the latest changes and open reviews."
    );
    const retry = screen.getByRole('button', { name: 'Retry' });
    await waitFor(() => expect(retry).toBeEnabled());
    fireEvent.click(retry);
    expect(refreshProjects).toHaveBeenCalledTimes(2);
  });

  it('does not say that nothing waits when open reviews could not be read', async () => {
    vi.mocked(fetchOpenReviews).mockRejectedValue(new Error('Offline'));
    hookProjects = projects.map((project) => ({ ...project, last_change: null }));
    render(<ProjectDirectoryPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('open reviews');
    expect(screen.queryByRole('link', { name: 'Needs decision' })).toBeNull();
  });

  it('puts what waits for a decision first and opens it directly', async () => {
    const review = {
      kind: 'draft' as const,
      title: null,
      operation: null,
      blocked: false,
      branch: 'main',
      source_branch: null,
      actor_id: 'human:local-user',
      delegator_id: null,
      updated_at: '2026-12-30T00:00:00Z',
    };
    vi.mocked(fetchWaitingReviews).mockResolvedValue({
      total: 7,
      reviews: [
        {
          ...review,
          id: 'draft:1',
          number: '4',
          status: 'waiting',
          change: { before: { shop: { port: 80 } }, after: { shop: { port: 90 } } },
          workspace_id: 'one',
          project_id: 'proj_other',
          project_name: 'shop',
          project_path: '/acme/shop',
        },
      ],
    });
    hookProjects = projects;
    render(<ProjectDirectoryPage />);
    const list = await screen.findByRole('region', { name: 'Waiting for your decision' });
    const row = within(list).getByRole('link');
    expect(row).toHaveTextContent('acme/shop');
    expect(row).toHaveTextContent('90');
    expect(row).toHaveTextContent('You');
    expect(row).toHaveTextContent('Needs decision');
    expect(row).toHaveAttribute('href', expect.stringContaining('/acme/shop/'));
    expect(list).toHaveTextContent('6 more in the repositories below');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'demo' } });
    expect(screen.queryByRole('region', { name: 'Waiting for your decision' })).toBeNull();
  });

  it('says where a search matched when the row does not show it', () => {
    hookProjects = [projects[0], { ...projects[1], repository_profile: { tags: ['yschema-kit'] } }];
    render(<ProjectDirectoryPage />);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a repository' }), {
      target: { value: 'YSchema' },
    });
    expect(screen.getByText(projects[0].metadata!.description as string)).toBeVisible();
    expect(screen.getByText('Tag: yschema-kit')).toBeVisible();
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

    const createLinks = screen.getAllByRole('link', { name: /new project/i });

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
    expect(rows()).toHaveLength(20);
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(rows()).toHaveLength(2);
    selectOption('Filter by visibility', 'Public');
    fireEvent.click(screen.getByRole('button', { name: 'Filter by tags' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'schema-kit' }));
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Search tags' }), { key: 'Escape' });
    expect(screen.getByRole('link', { name: /^repo-21/ })).toBeInTheDocument();
    expect(rows()).toHaveLength(1);
    expect(screen.queryByRole('navigation', { name: 'Repository pagination' })).toBeNull();
    page.unmount();
    render(<ProjectDirectoryPage />);
    expect(rows()).toHaveLength(1);
    expect(screen.getByRole('link', { name: /^repo-21/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(rows()).toHaveLength(20);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a repository' }), {
      target: { value: 'schema-kit' },
    });
    expect(screen.getByRole('link', { name: /^repo-21/ })).toBeInTheDocument();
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
    expect(screen.queryByRole('list', { name: 'Repositories' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remove tag games' }));
    selectOption('Filter by visibility', 'All visibility');
    expect(input).toHaveValue('Volunteer');
    expect(rows()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(input).toHaveValue('');
    expect(rows()).toHaveLength(2);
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
    expect(rows()).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Remove tag Dev' }));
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
    expect(rows()).toHaveLength(1);
    fireEvent.change(search, { target: { value: '中文' } });
    fireEvent.click(screen.getByRole('checkbox', { name: '#中文', exact: true }));
    expect(rows()).toHaveLength(2);
    expect(screen.getByText('Matches any selected tag.')).toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'missing' } });
    expect(screen.getByText('No matching tags.')).toBeInTheDocument();
    fireEvent.keyDown(search, { key: 'Escape' });
    const active = within(screen.getByRole('group', { name: 'Active tag filters' }));
    fireEvent.click(active.getByRole('button', { name: 'Remove tag Dev' }));
    expect(rows()).toHaveLength(1);
    expect(screen.getByRole('link', { name: /^t3x-core/ })).toBeInTheDocument();
    fireEvent.click(active.getByRole('button', { name: 'Remove tag #中文' }));
    expect(rows()).toHaveLength(2);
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
    expect(rows()).toHaveLength(20);
    expect(screen.getByText('1–20 of 42')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(rows()).toHaveLength(20);
    expect(screen.getByText('21–40 of 42')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(rows()).toHaveLength(2);
    expect(screen.getByText('41–42 of 42')).toBeInTheDocument();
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
    expect(screen.getByRole('link', { name: /^prd-workflow/ })).toBeInTheDocument();
    expect(loadMore).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a repository' }), {
      target: { value: 'older-repository' },
    });
    expect(await screen.findByRole('link', { name: /^older-repository/ })).toBeInTheDocument();
    expect(loadMore).toHaveBeenCalledTimes(1);
  });

  it.each([
    false,
    undefined,
  ])('keeps the link and has no empty menu without management permissions (%s)', (permission) => {
    hookProjects = [{ ...projects[0], can_edit: permission, can_delete: permission }];
    render(<ProjectDirectoryPage />);
    expect(rows()[0]).toHaveAttribute('href', '/t3x-dev/prd-workflow');
    expect(screen.queryByRole('button', { name: 'Actions for prd-workflow' })).toBeNull();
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
    expect(screen.getByRole('link', { name: 'New project' })).toHaveAttribute('href', '/alice/new');
  });

  it('renders a recoverable load failure without claiming the organization is empty', () => {
    hookError = 'Network request failed. Check your connection and try again.';
    hookProjects = [];

    render(<ProjectDirectoryPage />);

    expect(screen.getByRole('heading', { name: "Couldn't load repositories" })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'No repositories yet' })).not.toBeInTheDocument();
  });

  it('answers an address that nobody has with a page that was not found', () => {
    hookError = 'Namespace not found';
    hookProjects = [];
    render(<ProjectDirectoryPage ownerSlug="mistyped" />);
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    const answer = screen.getByRole('alert');
    expect(within(answer).getByRole('link', { name: 'Your repositories' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'New project' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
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

  it.each([
    'empty',
    'error',
  ])('keeps the way to deleted repositories when the active list is %s', (state) => {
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
    expect(await screen.findByRole('heading', { name: 'No deleted repositories' })).toBeVisible();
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
