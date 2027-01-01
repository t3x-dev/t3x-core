'use client';

import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Plus,
  RotateCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ItemList, PageNumbers, PageTitle } from '@/components/page/PageLayout';
import { NamespaceHeader, RepositoriesHeader } from '@/components/project/NamespaceHeader';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { DEFAULT_PROJECT_NAME } from '@/domain/project/defaults';
import { DEFAULT_OWNER_SLUG, getProjectRepoPath } from '@/domain/project/repoPath';
import {
  repositoryTagKey,
  repositoryTagOptions,
  toggleRepositoryTag,
} from '@/domain/project/repositoryTags';
import { type ProjectReviewNeed, REVIEW_NEEDS } from '@/domain/project/reviews';
import { namespaceSettingsHref } from '@/domain/settingsLocation';
import { useNamespaceAccounts } from '@/hooks/accounts/useNamespaceAccounts';
import { useOwnerAccess } from '@/hooks/accounts/useOwnerAccess';
import { subscribeProjectCommits } from '@/hooks/commits/commitEvents';
import { useCommitsList } from '@/hooks/commits/useCommitsList';
import { REPOSITORY_DIRECTORY_PAGE_SIZE } from '@/hooks/projects/repositoryDirectory';
import { repositoryMutationError } from '@/hooks/projects/useDeletedProjects';
import { useOpenReviews, useWaitingReviews } from '@/hooks/projects/useOpenReviews';
import { useProjects } from '@/hooks/projects/useProjects';
import { prefetchDirectoryRepositoryAddress } from '@/hooks/projects/useRepositoryAddress';
import { useRepositoryName } from '@/hooks/projects/useRepositoryName';
import { useDocumentTitle } from '@/hooks/shared/useDocumentTitle';
import { useSessionReadEpoch, useSessionUserId } from '@/hooks/shared/useSession';
import { useFilterSelection, useViewPreference } from '@/hooks/shared/useViewPreference';
import { apiProjectToSummary, type ProjectSummary, useProjectStore } from '@/store/projectStore';
import palette from '@/styles/management-palette.module.css';
import { cn } from '@/utils/cn';
import { buildReturnTo } from '@/utils/navigationReturn';
import { beginNavigationTiming, markNavigationTiming } from '@/utils/navigationTiming';
import {
  orderProjectsByRecentOpen,
  readRecentProjectIds,
  recordRecentProjectOpen,
} from '@/utils/recentProjects';
import { DeletedRepositoriesView } from './DeletedRepositoriesView';
import styles from './ProjectDirectoryPage.module.css';
import { RepositoryMark, RepositoryTag, visibilityOptions } from './RepositoryIdentity';
import management from './RepositoryManagement.module.css';
import { RepositoryNameFeedback } from './RepositoryNameFeedback';
import { RepositoryRow } from './RepositoryRow';
import { RepositorySelect } from './RepositorySelect';
import { RepositoryTagPicker } from './RepositoryTagPicker';
import { SharedProjectsPage } from './SharedProjectsPage';
import { WaitingReviews } from './WaitingReviews';

const REPOSITORIES_PER_PAGE = REPOSITORY_DIRECTORY_PAGE_SIZE;

function useOpenDirectoryRepository() {
  const userId = useSessionUserId();
  const readEpoch = useSessionReadEpoch();
  const { loadCommits } = useCommitsList();
  return (project: ProjectSummary) => {
    beginNavigationTiming('state');
    const { details, cacheProject } = useProjectStore.getState();
    if (!details[project.id]) cacheProject(project);
    recordRecentProjectOpen(project.id);
    if (project.canonical_path && project.path_status !== 'pending_migration') {
      const ttl = 15_000;
      const changed = new AbortController();
      const headValidity = AbortSignal.any([changed.signal, AbortSignal.timeout(ttl)]);
      subscribeProjectCommits(
        project.id,
        (branch) => {
          if (branch === 'main') changed.abort();
        },
        headValidity
      );
      const head = loadCommits(project.id, 'main', 1);
      const address = prefetchDirectoryRepositoryAddress(project.canonical_path);
      // The destination may never mount, or the address may resolve to another project.
      void head.catch(() => {});
      void address?.catch(() => {});
      useProjectStore.setState({
        directoryStateEntry: {
          project,
          userId,
          readEpoch,
          expiresAt: Date.now() + ttl,
          head,
          headValidity,
          address,
        },
      });
    }
  };
}

export function ProjectDirectoryPage({
  ownerSlug = DEFAULT_OWNER_SLUG,
  scope = 'namespace',
}: {
  ownerSlug?: string;
  scope?: 'namespace' | 'accessible';
}) {
  const userId = useSessionUserId();
  const directoryUserId = userId ?? undefined;
  const access = useOwnerAccess(ownerSlug, scope === 'namespace');
  if (access === 'unknown') return null;
  if (access === 'guest') return <SharedProjectsPage owner={ownerSlug} />;
  return (
    <Suspense fallback={null}>
      <ProjectDirectoryContent
        key={JSON.stringify([scope, ownerSlug, userId])}
        ownerSlug={ownerSlug}
        scope={scope}
        directoryUserId={directoryUserId}
      />
    </Suspense>
  );
}

function ProjectDirectoryContent({
  ownerSlug,
  scope,
  directoryUserId,
}: {
  ownerSlug: string;
  scope: 'namespace' | 'accessible';
  directoryUserId?: string;
}) {
  const accessible = scope === 'accessible';
  const openDirectoryRepository = useOpenDirectoryRepository();
  useDocumentTitle(accessible ? null : `${ownerSlug} · T3X`);
  const pathname = usePathname();
  const router = useRouter();
  const { accounts, activeAccount, selectNamespace } = useNamespaceAccounts();
  const currentAccount = accounts.find((account) => account.namespace.slug === ownerSlug);
  const namespaceOptions = Array.from(
    new Set([ownerSlug, ...accounts.map((account) => account.namespace.slug)])
  );
  useEffect(() => {
    if (
      !accessible &&
      currentAccount &&
      currentAccount.namespace.namespace_id !== activeAccount?.namespace.namespace_id
    ) {
      selectNamespace(currentAccount.namespace.namespace_id);
    }
  }, [accessible, currentAccount, activeAccount?.namespace.namespace_id, selectNamespace]);
  const searchParams = useSearchParams();
  const deletedView = !accessible && searchParams.get('view') === 'deleted';
  const pageRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (pageRef.current) pageRef.current.scrollTop = 0;
  }, [deletedView]);
  const asked = searchParams.get('need') ?? '';
  const need = Object.hasOwn(REVIEW_NEEDS, asked) ? (asked as ProjectReviewNeed) : undefined;
  const deletedParams = new URLSearchParams(searchParams.toString());
  deletedParams.set('view', 'deleted');
  const deletedHref = `${pathname}?${deletedParams.toString()}`;
  const activeParams = new URLSearchParams(searchParams.toString());
  activeParams.delete('view');
  const activeHref = `${pathname}${activeParams.size ? `?${activeParams.toString()}` : ''}`;
  const projectStoreRemove = useProjectStore((state) => state.removeProject);
  const projectStoreUpdate = useProjectStore((state) => state.updateProject);
  const [query, setQuery] = useState('');
  const directoryScope = accessible ? 'user' : { namespaceId: ownerSlug };
  const { value: visibility, select: setVisibility } = useViewPreference({
    key: 't3x.directory.visibility',
    scope: directoryScope,
    options: ['all', ...visibilityOptions.map((option) => option.value)],
    defaultValue: 'all',
  });
  const { value: sort, select: setSort } = useViewPreference({
    key: 't3x.directory.sort',
    scope: directoryScope,
    options: ['updated', 'opened', 'name'],
    defaultValue: 'updated',
  });
  const { value: selectedTags, select: setSelectedTags } = useFilterSelection({
    key: 't3x.directory.tags',
    scope: directoryScope,
  });
  const hasFilter = Boolean(query.trim() || selectedTags.length || visibility !== 'all');
  const narrowed = hasFilter || need !== undefined;
  const serverFiltersAvailable = Boolean(directoryUserId && sort !== 'opened');
  const serverFiltering = serverFiltersAvailable && hasFilter;
  const namespace = accessible ? undefined : ownerSlug;
  const filters = serverFiltering
    ? {
        search: query.trim(),
        visibility: visibility === 'all' ? undefined : visibility,
        tags: selectedTags,
      }
    : {};
  const {
    error,
    hasMore,
    loadMore,
    loading,
    projects,
    refresh: refreshProjects,
    remove: removeProject,
    rename: renameProject,
  } = useProjects(REPOSITORIES_PER_PAGE, namespace, 'on-demand', {
    directoryUserId,
    deferCounts: true,
    enabled: !deletedView,
    sort: 'updated',
    ...filters,
  });
  // Keep the prefetched first page usable at once. Later pages already say what changed last.
  const lean = projects
    .slice(0, REPOSITORIES_PER_PAGE)
    .some((item) => item.last_change === undefined);
  const details = useProjects(REPOSITORIES_PER_PAGE, namespace, 'on-demand', {
    directoryUserId,
    enabled: !deletedView && lean,
    sort: 'updated',
    ...filters,
  });
  const reviews = useOpenReviews(namespace, !deletedView);
  const waiting = useWaitingReviews(namespace, !deletedView);
  const openReviews = useMemo(
    () => new Map(reviews.data?.projects.map((item) => [item.project_id, item])),
    [reviews.data]
  );

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [tagPickerOpen, setTagPickerOpen] = useState(false);
  const [page, setPage] = useState(1);
  useEffect(() => {
    if (pageRef.current) pageRef.current.scrollTop = 0;
  }, [page]);
  const [renameTarget, setRenameTarget] = useState<ProjectSummary | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const nameCheck = useRepositoryName(renameTarget?.namespace, renameValue, renameTarget?.id);
  const [deleteTarget, setDeleteTarget] = useState<ProjectSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<ReturnType<typeof repositoryMutationError> | null>(
    null
  );
  const [notice, setNotice] = useState<{ message: string; deleted?: boolean } | null>(null);
  const [recentProjectIds] = useState(() => readRecentProjectIds());
  const isPersonalNamespace = ownerSlug !== DEFAULT_OWNER_SLUG;
  const authDisabled = process.env.NEXT_PUBLIC_AUTH_DISABLED?.toLowerCase() === 'true';
  const newRepositoryOwner = accessible
    ? (activeAccount?.namespace.slug ?? (authDisabled ? DEFAULT_OWNER_SLUG : null))
    : ownerSlug;
  const newRepositoryPath = newRepositoryOwner
    ? `/${newRepositoryOwner}/new`
    : '/onboarding/namespace';

  const projectSummaries = useMemo(() => {
    const changed = new Map(details.projects.map((item) => [item.project_id, item.last_change]));
    return projects.map((item) =>
      apiProjectToSummary({
        ...item,
        last_change:
          item.last_change === undefined ? changed.get(item.project_id) : item.last_change,
      })
    );
  }, [projects, details.projects]);
  const refreshDetails = details.refresh;
  const refetchReviews = reviews.refetch;
  const refetchWaiting = waiting.refetch;
  const refreshReviews = useCallback(() => {
    refetchReviews();
    refetchWaiting();
  }, [refetchReviews, refetchWaiting]);

  const handleRefreshProjects = useCallback(async () => {
    setPage(1);
    refreshReviews();
    await Promise.all([refreshProjects(), lean ? refreshDetails() : undefined]);
  }, [refreshProjects, refreshDetails, refreshReviews, lean]);

  const openRenameDialog = useCallback((project: ProjectSummary) => {
    setRenameTarget(project);
    setRenameValue(project.name);
    setRenameError(null);
  }, []);

  const handleRenameDialogOpenChange = useCallback(
    (open: boolean) => {
      if (renaming) return;
      if (!open) {
        setRenameTarget(null);
        setRenameValue('');
        setRenameError(null);
      }
    },
    [renaming]
  );

  const handleRenameProject = useCallback(
    async (event?: FormEvent<HTMLFormElement>) => {
      event?.preventDefault();
      if (!renameTarget || renaming) return;
      if (!nameCheck.canSubmit || !nameCheck.result) return;
      const nextName = nameCheck.result.name;
      if (nextName === renameTarget.name.trim()) {
        handleRenameDialogOpenChange(false);
        return;
      }

      setRenaming(true);
      setRenameError(null);
      try {
        const project = await renameProject(renameTarget.id, nextName);
        projectStoreUpdate(renameTarget.id, apiProjectToSummary(project));
        setNotice({ message: `${renameTarget.name} was renamed to ${project.name}.` });
        setRenameTarget(null);
        setRenameValue('');
      } catch (cause) {
        setRenameError(cause instanceof Error ? cause.message : 'Failed to rename repository');
      } finally {
        setRenaming(false);
      }
    },
    [
      handleRenameDialogOpenChange,
      projectStoreUpdate,
      renameProject,
      renameTarget,
      nameCheck.canSubmit,
      nameCheck.result,
      renaming,
    ]
  );

  const handleConfirmDeleteProject = useCallback(async () => {
    if (!deleteTarget || deleting || deleteError?.refreshRequired) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await removeProject(deleteTarget.id);
      projectStoreRemove(deleteTarget.id);
      refreshReviews();
      setNotice({
        message: `${deleteTarget.name} was deleted. Its data and names are kept.`,
        deleted: true,
      });
      setDeleteTarget(null);
    } catch (cause) {
      setDeleteError(repositoryMutationError(cause));
    } finally {
      setDeleting(false);
    }
  }, [deleteTarget, deleting, deleteError, projectStoreRemove, refreshReviews, removeProject]);

  const openDeleteDialog = useCallback((project: ProjectSummary) => {
    setDeleteError(null);
    setDeleteTarget(project);
  }, []);

  const tags = useMemo(() => repositoryTagOptions(projects), [projects]);
  const text = query.trim().toLowerCase();
  const filteredProjects = useMemo(() => {
    const selectedKeys = new Set(selectedTags.map(repositoryTagKey));
    const filtered = projectSummaries.filter(
      (project) =>
        (!text ||
          `${project.namespace ?? ''} ${project.name} ${project.description} ${(project.repositoryProfile?.tags ?? []).join(' ')}`
            .toLowerCase()
            .includes(text)) &&
        (visibility === 'all' || project.visibility === visibility) &&
        (!need || Boolean(openReviews.get(project.id)?.[need])) &&
        (!selectedKeys.size ||
          project.repositoryProfile?.tags.some((tag) => selectedKeys.has(repositoryTagKey(tag))))
    );
    if (sort === 'name') return filtered.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === 'updated') return filtered;
    const opened = orderProjectsByRecentOpen(filtered, recentProjectIds);
    const ids = new Set(opened.map((project) => project.id));
    return [...opened, ...filtered.filter((project) => !ids.has(project.id))];
  }, [projectSummaries, recentProjectIds, text, visibility, need, openReviews, selectedTags, sort]);
  const totalPages = Math.max(1, Math.ceil(filteredProjects.length / REPOSITORIES_PER_PAGE));
  const currentPage = Math.min(page, totalPages);
  const displayed = filteredProjects.slice(
    (currentPage - 1) * REPOSITORIES_PER_PAGE,
    currentPage * REPOSITORIES_PER_PAGE
  );
  const hasLoadedProjects = projectSummaries.length > 0;
  const needsCompleteList = (!serverFiltering && hasFilter) || Boolean(need) || sort !== 'updated';
  const pending =
    (loading && !hasLoadedProjects) ||
    (needsCompleteList && hasMore && !error) ||
    Boolean(need && !reviews.data && !reviews.error);
  useEffect(() => {
    if (deletedView) return;
    markNavigationTiming('repositories', 'shell');
    if (!error && (displayed.length > 0 || !loading)) {
      markNavigationTiming('repositories', 'data');
      const frame = requestAnimationFrame(() => markNavigationTiming('repositories', 'ready'));
      return () => cancelAnimationFrame(frame);
    }
  }, [deletedView, displayed.length, error, loading]);
  useEffect(() => {
    if (
      !deletedView &&
      (needsCompleteList || (tagPickerOpen && !serverFiltersAvailable)) &&
      hasMore &&
      !loading &&
      !error
    ) {
      void loadMore();
    }
  }, [
    deletedView,
    error,
    hasMore,
    loadMore,
    loading,
    needsCompleteList,
    serverFiltersAvailable,
    tagPickerOpen,
  ]);

  async function nextPage() {
    const targetPage = currentPage + 1;
    setPage(targetPage);
    if (currentPage >= totalPages && !(await loadMore())) {
      setPage((requested) => (requested === targetPage ? currentPage : requested));
    }
  }
  function needHref(next?: ProjectReviewNeed) {
    const params = new URLSearchParams(searchParams.toString());
    params.delete('need');
    if (next) params.set('need', next);
    return `${pathname}${params.size ? `?${params}` : ''}`;
  }
  function clearFilters() {
    setQuery('');
    setSelectedTags([]);
    setVisibility('all');
    setPage(1);
    if (need) router.push(needHref(), { scroll: false });
  }

  const empty = !pending && !error && !hasLoadedProjects && !narrowed;
  const total = narrowed ? undefined : reviews.data?.total;
  const found = total ?? `${filteredProjects.length}${hasMore ? '+' : ''}`;
  const refreshButton = (
    <Button
      aria-label="Refresh repositories"
      title="Refresh repositories"
      disabled={loading}
      onClick={handleRefreshProjects}
      size="sm"
      variant="ghost"
    >
      <RotateCw
        aria-hidden="true"
        size={14}
        className={loading ? 'animate-spin motion-reduce:animate-none' : undefined}
      />
    </Button>
  );
  const createLink = (
    <Button asChild size="sm">
      <Link href={newRepositoryPath}>
        <Plus aria-hidden="true" size={16} />
        New project
      </Link>
    </Button>
  );
  // Any address with one word is read as an account, also a mistyped one.
  const missingOwner = !accessible && !hasLoadedProjects && error === 'Namespace not found';
  const incomplete = !error && Boolean(details.error || reviews.error || waiting.error);

  return (
    <div className={cn(palette.scope, management.shell)}>
      {accessible ? (
        <RepositoriesHeader />
      ) : (
        <NamespaceHeader
          owner={ownerSlug}
          activeTab="repositories"
          settingsHref={namespaceSettingsHref(ownerSlug, buildReturnTo(pathname, searchParams))}
          kind={isPersonalNamespace ? 'Personal' : 'Organization'}
        />
      )}

      <div data-page-scroll className={management.content} ref={pageRef}>
        <main data-page-frame="directory" className={cn(management.scope, styles.page)}>
          {deletedView ? (
            <DeletedRepositoriesView namespace={ownerSlug} backHref={activeHref} />
          ) : (
            <>
              <PageTitle
                title="Repositories"
                action={
                  <>
                    {refreshButton}
                    {!empty && !missingOwner && createLink}
                  </>
                }
              >
                {!accessible && namespaceOptions.length > 1 && (
                  <RepositorySelect
                    label="Namespace"
                    value={ownerSlug}
                    onValueChange={(value) => router.push(`/${encodeURIComponent(value)}`)}
                    options={namespaceOptions.map((slug) => ({ value: slug, label: slug }))}
                  />
                )}
              </PageTitle>
              {notice && (
                <div className={cn(management.notice, management.successNotice, styles.notice)}>
                  <CheckCircle2 aria-hidden="true" className="size-4" />
                  <output>
                    {notice.message}{' '}
                    {notice.deleted && (
                      <Link href={deletedHref} scroll={false}>
                        Manage deleted repositories
                      </Link>
                    )}
                  </output>
                </div>
              )}
              {!narrowed && waiting.data?.reviews.length ? (
                <WaitingReviews
                  waiting={waiting.data}
                  namespace={accessible ? activeAccount?.namespace.slug : ownerSlug}
                  returnTo={pathname}
                />
              ) : null}
              {!empty && reviews.data && (
                <PageNumbers
                  items={[
                    { label: 'Repositories', value: reviews.data.total, href: needHref() },
                    ...(Object.keys(REVIEW_NEEDS) as ProjectReviewNeed[]).map((id) => ({
                      label: REVIEW_NEEDS[id],
                      value: reviews.data?.projects.filter((item) => item[id] > 0).length ?? 0,
                      // Pressing the chosen number again shows every repository.
                      href: needHref(need === id ? undefined : id),
                      current: need === id,
                    })),
                  ]}
                />
              )}
              {!empty && !missingOwner && (
                <div className={styles.toolbar}>
                  <label className={styles.search} htmlFor="directory-search">
                    <span className="sr-only">Find a repository</span>
                    <Search aria-hidden="true" size={16} />
                    <Input
                      id="directory-search"
                      type="search"
                      maxLength={200}
                      aria-controls="repository-list"
                      onChange={(event) => {
                        setQuery(event.target.value);
                        setPage(1);
                      }}
                      placeholder="Find a repository"
                      value={query}
                    />
                  </label>
                  <Button
                    type="button"
                    variant="outline"
                    className={styles.filterToggle}
                    aria-expanded={filtersOpen}
                    aria-controls="directory-filters"
                    onClick={() => setFiltersOpen(!filtersOpen)}
                  >
                    <SlidersHorizontal size={15} aria-hidden="true" /> Filters
                    {(visibility !== 'all' || selectedTags.length > 0 || sort !== 'updated') && (
                      <>
                        <span aria-hidden="true">•</span>
                        <span className="sr-only">Active filters</span>
                      </>
                    )}
                  </Button>
                  <div
                    id="directory-filters"
                    className={styles.filters}
                    data-open={filtersOpen || undefined}
                  >
                    <RepositorySelect
                      label="Filter by visibility"
                      value={visibility}
                      onValueChange={(value) => {
                        setVisibility(
                          visibilityOptions.find((option) => option.value === value)?.value ?? 'all'
                        );
                        setPage(1);
                      }}
                      options={[{ value: 'all', label: 'All visibility' }, ...visibilityOptions]}
                    />
                    <RepositoryTagPicker
                      onOpenChange={setTagPickerOpen}
                      loading={!serverFiltersAvailable && hasMore && !error}
                      remoteSearch={serverFiltersAvailable}
                      selected={selectedTags}
                      onChange={(values) => {
                        setSelectedTags(values);
                        setPage(1);
                      }}
                      options={tags}
                    />
                    <RepositorySelect
                      label="Sort repositories"
                      value={sort}
                      onValueChange={(value) => {
                        setSort(value === 'name' || value === 'opened' ? value : 'updated');
                        setPage(1);
                      }}
                      options={[
                        { value: 'updated', label: 'Recently updated' },
                        { value: 'opened', label: 'Recently opened' },
                        { value: 'name', label: 'Name A–Z' },
                      ]}
                    />
                  </div>
                </div>
              )}
              {hasFilter && (
                <div className={styles.matches}>
                  {selectedTags.length > 0 && (
                    <fieldset aria-label="Active tag filters">
                      <span>Any of</span>
                      {selectedTags.map((tag) => (
                        <RepositoryTag
                          key={tag}
                          name={tag}
                          onRemove={() => {
                            setSelectedTags(toggleRepositoryTag(selectedTags, tag));
                            setPage(1);
                          }}
                        />
                      ))}
                    </fieldset>
                  )}
                  {displayed.length > 0 && (
                    <button type="button" onClick={clearFilters}>
                      Clear filters
                    </button>
                  )}
                </div>
              )}
              {((error && hasLoadedProjects) || incomplete) && (
                <div className={cn(management.notice, styles.notice)} role="alert">
                  <span>
                    {error
                      ? "Couldn't refresh repositories. Showing the last loaded data."
                      : "Couldn't load the latest changes and open reviews."}
                  </span>
                  <Button
                    disabled={loading || details.loading || reviews.isLoading || waiting.isLoading}
                    onClick={handleRefreshProjects}
                    size="sm"
                    variant="outline"
                  >
                    Retry
                  </Button>
                </div>
              )}
              <output aria-live="polite" className="sr-only">
                {pending
                  ? 'Loading repositories…'
                  : error && !hasLoadedProjects
                    ? 'List unavailable'
                    : `${found} ${narrowed ? 'matching ' : ''}repositories`}
              </output>
              {missingOwner ? (
                <div className={styles.empty} role="alert">
                  <h2>Page not found</h2>
                  <p>Nobody on T3X is called {ownerSlug}, or you cannot see their projects.</p>
                  <Button asChild variant="outline">
                    <Link href="/repositories">Your repositories</Link>
                  </Button>
                </div>
              ) : error && !hasLoadedProjects ? (
                <div className={styles.empty} role="alert">
                  <h2>Couldn&apos;t load repositories</h2>
                  <p>{error}</p>
                  <Button disabled={loading} onClick={handleRefreshProjects} variant="outline">
                    {loading ? 'Retrying...' : 'Retry'}
                  </Button>
                </div>
              ) : pending ? (
                <div className={styles.empty}>Loading repositories…</div>
              ) : empty ? (
                <div className={styles.empty}>
                  <RepositoryMark />
                  <h2>No repositories yet</h2>
                  <p>
                    A repository keeps what your team agreed. Every change says who made it, when
                    and from which words.
                  </p>
                  <div className={styles.starts}>
                    {createLink}
                    <Button asChild size="sm" variant="outline">
                      <Link href="/explore">Start from an example</Link>
                    </Button>
                  </div>
                </div>
              ) : displayed.length ? (
                <div id="repository-list" aria-busy={loading}>
                  <ItemList
                    label="Repositories"
                    columns={['Repository', 'Last change', 'Visibility', 'Status', 'Updated']}
                  >
                    {displayed.map((project) => (
                      <RepositoryRow
                        key={project.id}
                        project={project}
                        reviews={openReviews.get(project.id)}
                        need={need}
                        query={text}
                        // A repository of someone else says whose it is.
                        owner={
                          accessible &&
                          activeAccount &&
                          project.namespace !== activeAccount.namespace.slug
                            ? project.namespace
                            : undefined
                        }
                        onDelete={openDeleteDialog}
                        onOpen={openDirectoryRepository}
                        onRename={openRenameDialog}
                      />
                    ))}
                  </ItemList>
                </div>
              ) : hasMore && error ? null : (
                <div className={styles.empty}>
                  <h2>
                    {need && !hasFilter
                      ? `No repository has the status ${REVIEW_NEEDS[need]}`
                      : 'No repositories match'}
                  </h2>
                  <Button variant="outline" onClick={clearFilters}>
                    Show all repositories
                  </Button>
                </div>
              )}
              <footer className={styles.footer}>
                {displayed.length > 0 &&
                  !pending &&
                  (currentPage > 1 || totalPages > 1 || hasMore) && (
                    <nav aria-label="Repository pagination">
                      <Button
                        aria-label="Previous page"
                        disabled={loading || currentPage === 1}
                        variant="outline"
                        size="icon-sm"
                        onClick={() => setPage(currentPage - 1)}
                      >
                        <ChevronLeft aria-hidden="true" size={16} />
                      </Button>
                      <span>
                        {(currentPage - 1) * REPOSITORIES_PER_PAGE + 1}–
                        {(currentPage - 1) * REPOSITORIES_PER_PAGE + displayed.length} of {found}
                      </span>
                      <Button
                        aria-label="Next page"
                        disabled={loading || (currentPage >= totalPages && !hasMore)}
                        variant="outline"
                        size="icon-sm"
                        onClick={() => void nextPage()}
                      >
                        <ChevronRight aria-hidden="true" size={16} />
                      </Button>
                    </nav>
                  )}
                {!accessible && !missingOwner && (
                  <Link href={deletedHref} scroll={false}>
                    Deleted repositories
                  </Link>
                )}
              </footer>
            </>
          )}
        </main>
      </div>

      <Dialog open={Boolean(renameTarget)} onOpenChange={handleRenameDialogOpenChange}>
        <DialogContent
          className={cn(palette.scope, management.scope, management.dialog, 'sm:max-w-[480px]')}
          showCloseButton={!renaming}
        >
          <form className="grid gap-4" onSubmit={handleRenameProject}>
            <DialogHeader>
              <DialogTitle>Rename Repository</DialogTitle>
              <DialogDescription>
                Rename {renameTarget ? getProjectRepoPath(renameTarget) : 'this repository'}.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-2">
              <label
                className="text-sm font-medium text-[var(--text-primary)]"
                htmlFor="directory-rename-project-name"
              >
                Repository name
              </label>
              <Input
                aria-describedby={renameError ? 'directory-rename-project-error' : undefined}
                aria-invalid={renameError ? 'true' : undefined}
                disabled={renaming}
                id="directory-rename-project-name"
                onChange={(event) => {
                  setRenameValue(event.target.value);
                  if (renameError) setRenameError(null);
                }}
                placeholder={DEFAULT_PROJECT_NAME}
                value={renameValue}
              />
              <RepositoryNameFeedback check={nameCheck} />
              <p className="text-xs text-[var(--text-secondary)]">
                Previous addresses stay reserved and redirect to the new address.
              </p>
              {renameError && (
                <p
                  role="alert"
                  className="text-xs text-[var(--status-error)]"
                  id="directory-rename-project-error"
                >
                  {renameError}
                </p>
              )}
            </div>
            <DialogFooter>
              <Button
                disabled={renaming}
                onClick={() => handleRenameDialogOpenChange(false)}
                type="button"
                variant="outline"
              >
                Cancel
              </Button>
              <Button disabled={renaming || !nameCheck.canSubmit} type="submit" variant="outline">
                {renaming ? 'Saving...' : 'Save'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
      >
        <DialogContent
          className={cn(palette.scope, management.scope, management.dialog, 'sm:max-w-[480px]')}
          showCloseButton={!deleting}
        >
          <DialogHeader>
            <DialogTitle>Delete repository?</DialogTitle>
            <DialogDescription className="break-words">
              Delete "{deleteTarget?.name ?? DEFAULT_PROJECT_NAME}"? Collaborators lose access. Its
              data and all names stay reserved. Use Deleted repositories to restore it or
              permanently delete it and release its names.
            </DialogDescription>
          </DialogHeader>
          {deleteError && (
            <p role="alert" className="text-sm text-[var(--status-error)]">
              {deleteError.message}
            </p>
          )}
          <DialogFooter>
            <Button
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
              type="button"
              variant="outline"
            >
              Cancel
            </Button>
            {deleteError?.refreshRequired ? (
              <Button
                variant="canvas-outline"
                onClick={() => {
                  setDeleteTarget(null);
                  void refreshProjects();
                }}
              >
                Refresh list
              </Button>
            ) : (
              <Button
                disabled={deleting}
                onClick={handleConfirmDeleteProject}
                type="button"
                variant="destructive"
              >
                {deleting ? 'Deleting...' : 'Delete'}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
