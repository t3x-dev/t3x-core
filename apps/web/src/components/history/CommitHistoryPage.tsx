'use client';

import {
  ArrowLeft,
  ChevronDown,
  GitBranch,
  GitCommit,
  GitCompareArrows,
  History,
  Keyboard,
  Loader2,
  Search,
  UserRound,
} from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FeatureTourOverlay,
  type FeatureTourStep,
} from '@/components/onboarding/FeatureTourOverlay';
import { BranchLoadError } from '@/components/project/BranchLoadError';
import { formatUserFacingError } from '@/domain/format/errors';
import { commitByline, shortHash } from '@/domain/format/formatters';
import { matchesHistory } from '@/domain/history/historySearch';
import { comparisonHref, historyLocation } from '@/domain/project/historyLocation';
import { historyCommitHref, stateVersionHref } from '@/domain/project/objectLocation';
import {
  getCanonicalRepositoryPath,
  getProjectIdRepoPath,
  repositoryBranchHref,
} from '@/domain/project/repoPath';
import { useCommitByHash } from '@/hooks/commits/useCommitByHash';
import { useCommitHistoryPages } from '@/hooks/commits/useCommitHistoryPages';
import { useHistoryPosition } from '@/hooks/commits/useHistoryPosition';
import { useIntroDemoCompletion } from '@/hooks/onboarding/useIntroDemoCompletion';
import { useIntroDemoQueryFlag } from '@/hooks/onboarding/useIntroDemoQueryFlag';
import { useBranchesList } from '@/hooks/shared/useBranchesList';
import { useKeyboardNavigation } from '@/hooks/shared/useKeyboardNavigation';
// List links support discovery. Direct links keep the requested revision pinned.
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import type { ApiCommit, Branch } from '@/types/api';
import { buildReturnTo, withReturnTo } from '@/utils/navigationReturn';
import { CommitHistoryDiffCard } from './CommitHistoryDiffView';
import { CommitHistoryRow } from './CommitHistoryRow';
import { HistoryComparison } from './HistoryComparison';
import styles from './HistoryList.module.css';

// ============================================================================
// Types
// ============================================================================

interface CommitHistoryPageProps {
  projectId: string;
  commitHash?: string;
}

const HISTORY_TOUR_STEPS: FeatureTourStep[] = [
  {
    id: 'header',
    label: 'Tools',
    title: 'Use timeline',
    description: 'Review project commits in order.',
    target: 'history-header',
    tone: 'commit',
    icon: History,
  },
  {
    id: 'filter',
    label: 'Filter',
    title: 'Filter history',
    description: 'Filter by a recorded participant or search the timeline.',
    target: 'history-branch-filter',
    tone: 'pending',
    icon: GitBranch,
  },
  {
    id: 'timeline',
    label: 'Rows',
    title: 'Open commit row',
    description: 'See hash, branch, and diff stats.',
    target: 'history-timeline',
    tone: 'extract',
    icon: GitCommit,
  },
  {
    id: 'keyboard',
    label: 'Keys',
    title: 'Use keyboard shortcuts',
    description: 'Navigate with j/k and open.',
    target: 'history-keyboard',
    tone: 'success',
    icon: Keyboard,
  },
];

// ============================================================================
// Component
// ============================================================================

export function CommitHistoryPage({ projectId, commitHash }: CommitHistoryPageProps) {
  const router = useRouter();
  const pathname = usePathname();
  const basePath = getCanonicalRepositoryPath(pathname) ?? getProjectIdRepoPath(projectId);
  const searchParams = useSearchParams();
  const routeQuery = searchParams.toString();
  const {
    branch: branchFromUrl,
    listPath,
    caller,
    returnHref,
    backLabel,
  } = historyLocation(basePath, pathname, routeQuery, !!commitHash);
  const selectedCommitHash = commitHash ?? (searchParams.get('commit')?.trim() || null);
  const format = useViewPreference({
    key: 't3x.history.format',
    options: ['structure', 'yaml'],
    defaultValue: 'structure',
  });
  const mode =
    searchParams.get('format') ?? (searchParams.has('field') ? 'structure' : format.value);
  const searchQuery = searchParams.get('q') || '';
  const [searchInput, setSearchInput] = useState(searchQuery);
  useEffect(() => setSearchInput(searchQuery), [searchQuery]);
  const introDemoRequested = useIntroDemoQueryFlag();
  const compareFrom = searchParams.get('compareFrom') ?? '';
  const compareTo = searchParams.get('compareTo') ?? '';
  const comparing = searchParams.has('compareFrom') || searchParams.has('compareTo');
  const showList =
    comparing ||
    !selectedCommitHash ||
    introDemoRequested ||
    searchParams.get('view') === 'list' ||
    searchParams.get('view') === 'canvas';
  const { completeIntroDemo } = useIntroDemoCompletion(projectId);

  // State
  const [branchResult, setBranchResult] = useState<{
    projectId: string;
    branches: Branch[];
    error: string | null;
    loading: boolean;
  }>();
  const [branchRetry, setBranchRetry] = useState(0);
  const currentBranches = branchResult?.projectId === projectId ? branchResult : undefined;
  const branches = currentBranches?.branches ?? [];
  const branchPreference = useViewPreference({
    key: 't3x.history.branch',
    scope: { projectId },
    options: ['all', ...branches.map((branch) => branch.name)],
    defaultValue: 'all',
  });
  // Only an unqualified entry can restore a branch filter. Keep the branch in the address.
  const restoreBranch =
    !routeQuery && !commitHash && branchFromUrl === 'all' && branchPreference.value !== 'all';
  const selectedBranch = restoreBranch ? branchPreference.value : branchFromUrl;
  useEffect(() => {
    if (restoreBranch)
      router.replace(
        repositoryBranchHref(basePath, '/history', branchPreference.value, new URLSearchParams()),
        { scroll: false }
      );
  }, [basePath, branchPreference.value, restoreBranch, router]);
  const { commits, loading, loadingMore, hasMore, loadMore, error, changed, retry } =
    useCommitHistoryPages(projectId, selectedBranch, showList);
  const [tourOpen, setTourOpen] = useState(false);
  const [resolvedCommit, setResolvedCommit] = useState<{
    projectId: string;
    hash: string;
    commit?: ApiCommit;
    error?: string;
  } | null>(null);
  const [commitRetry, setCommitRetry] = useState(0);
  const [parentRetry, setParentRetry] = useState(0);
  const [parentResult, setParentResult] = useState<{
    projectId: string;
    hash: string;
    commit?: ApiCommit;
    error?: string;
  } | null>(null);
  const listRef = useRef<HTMLElement>(null);
  const detailRef = useRef<HTMLElement>(null);
  const focusDetail = useRef(false);
  const { loadBranches } = useBranchesList();
  const { loadCommit } = useCommitByHash();
  const authorOptions = useMemo(() => {
    const authors = new Set<string>();
    for (const item of commits) {
      authors.add(commitByline(item.commit));
    }
    return [...authors].sort((a, b) => a.localeCompare(b));
  }, [commits]);
  const author = useViewPreference({
    key: 't3x.history.author',
    scope: { projectId },
    options: ['all', ...authorOptions],
    defaultValue: 'all',
  });
  const explicitFilter = ['q', 'from', 'to', 'compareFrom', 'compareTo', 'field', 'returnTo'].some(
    (key) => searchParams.has(key)
  );
  const authorFilter =
    searchParams.get('author') || (explicitFilter || selectedCommitHash ? 'all' : author.value);
  const effective = new URLSearchParams(routeQuery);
  if (authorFilter !== 'all') effective.set('author', authorFilter);
  const query = effective.toString();
  const queryRef = useRef(query);
  queryRef.current = query;
  const from = searchParams.get('from') || '';
  const to = searchParams.get('to') || '';
  const invalidRange = !!from && !!to && from > to;
  const filtered = !!(from || to || searchInput || authorFilter !== 'all');
  const visibleCommits = useMemo(
    () =>
      commits.filter(({ commit }) =>
        matchesHistory(commit, { author: authorFilter, search: searchInput, from, to })
      ),
    [authorFilter, commits, searchInput, from, to]
  );
  const targetHash = selectedCommitHash ?? visibleCommits[0]?.commit.hash;
  const listedCommit = useMemo(
    () =>
      commits.find(
        (item) =>
          item.commit.hash === targetHash &&
          item.commit.project_id === projectId &&
          !item.commit.contentUnavailable
      )?.commit ?? null,
    [commits, projectId, targetHash]
  );
  const selectedResult =
    resolvedCommit?.projectId === projectId && resolvedCommit.hash === targetHash
      ? resolvedCommit
      : null;
  const selectedCommit = listedCommit ?? selectedResult?.commit;
  const selectedError = selectedResult?.error;
  const emptyDetail = loading
    ? 'Loading commits…'
    : invalidRange
      ? 'Correct the date range to see matching commits.'
      : error
        ? 'History is incomplete. Retry the list to continue.'
        : !commits.length
          ? 'There are no commits to compare here.'
          : hasMore
            ? 'Load older commits or adjust the filters to find a version.'
            : 'Adjust the filters to find a commit.';
  const historyHref =
    selectedCommit && !selectedCommitHash
      ? historyCommitHref(buildReturnTo(pathname, query), selectedCommit)
      : buildReturnTo(pathname, query);
  const parentHash = selectedCommit?.parents[0];
  const listedParent = commits.find(
    ({ commit }) =>
      commit.hash === parentHash && commit.project_id === projectId && !commit.contentUnavailable
  )?.commit;
  const resolvedParent =
    parentResult?.projectId === projectId && parentResult.hash === parentHash ? parentResult : null;
  const parentCommit = listedParent ?? resolvedParent?.commit ?? null;
  const parentError = !listedParent ? resolvedParent?.error : undefined;

  const listPosition = useHistoryPosition(
    !showList || loading || loadingMore
      ? null
      : JSON.stringify([projectId, selectedBranch, authorFilter, searchQuery, from, to])
  );
  const pagePosition = useHistoryPosition(
    selectedCommit &&
      !selectedCommit.contentUnavailable &&
      !parentCommit?.contentUnavailable &&
      (parentCommit || !parentHash)
      ? JSON.stringify([
          projectId,
          selectedBranch,
          selectedCommit.hash,
          searchParams.get('field'),
          mode,
        ])
      : null
  );

  const updateQuery = useCallback(
    (changes: Record<string, string | null>, push = false, addressNumber?: string) => {
      const params = new URLSearchParams(queryRef.current);
      for (const [key, value] of Object.entries(changes)) {
        if (value === null) params.delete(key);
        else params.set(key, value);
      }
      const changingCommit = Object.hasOwn(changes, 'commit');
      const changingBranch = Object.hasOwn(changes, 'branch');
      if (changingCommit) {
        params.delete('field');
        params.delete('format');
        if (caller) params.set('returnTo', caller);
        else params.delete('returnTo');
      }
      if (changes.commit && push && showList) params.set('view', 'list');
      const target = changingCommit ? listPath : pathname;
      let href = changingBranch
        ? repositoryBranchHref(basePath, '/history', changes.branch, params)
        : buildReturnTo(target, params);
      if (addressNumber && changes.commit) {
        params.delete('commit');
        href = historyCommitHref(buildReturnTo(listPath, params), {
          hash: changes.commit,
          address_number: addressNumber,
        });
      }
      if (push) router.push(href, { scroll: false });
      else if (target !== pathname || changingBranch) router.replace(href, { scroll: false });
      else {
        // Keep rapid filter edits local and avoid losing a keystroke on a router round trip.
        queryRef.current = params.toString();
        window.history.replaceState(null, '', href);
      }
    },
    [basePath, caller, listPath, pathname, router, showList]
  );
  const closeCommit = () => updateQuery({ commit: null });

  const handleBranchChange = useCallback(
    (branch: string) => {
      branchPreference.select(branch);
      updateQuery({ branch: branch === 'all' ? null : branch, commit: null });
    },
    [branchPreference.select, updateQuery]
  );

  useEffect(() => {
    if (!showList) return;
    let cancelled = false;
    setBranchResult((current) => ({
      projectId,
      branches: current?.projectId === projectId ? current.branches : [],
      error: current?.projectId === projectId ? current.error : null,
      loading: true,
    }));
    const load = async () => {
      try {
        const data = await loadBranches(projectId);
        if (!cancelled) {
          setBranchResult({ projectId, branches: data.branches, error: null, loading: false });
        }
      } catch (cause) {
        if (!cancelled) {
          setBranchResult((current) => ({
            projectId,
            branches: current?.projectId === projectId ? current.branches : [],
            error: formatUserFacingError(cause, 'Could not load branches.'),
            loading: false,
          }));
        }
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [projectId, loadBranches, branchRetry, showList]);

  // A permalink may point outside the latest 100 commits or the selected branch.
  // Resolve it by exact identity rather than silently returning to the list.
  useEffect(() => {
    if (!targetHash || listedCommit || loading) return;
    let cancelled = false;
    const identity = { projectId, hash: targetHash };
    setResolvedCommit(null);
    void loadCommit(targetHash, projectId)
      .then((commit) => {
        if (commit.hash !== targetHash || commit.project_id !== projectId)
          throw new Error('Commit response does not match the requested historical revision.');
        if (!cancelled) setResolvedCommit({ ...identity, commit });
      })
      .catch((err) => {
        if (!cancelled)
          setResolvedCommit({
            ...identity,
            error: formatUserFacingError(err, 'Failed to load this historical revision.'),
          });
      });
    return () => {
      cancelled = true;
    };
  }, [listedCommit, loadCommit, loading, projectId, targetHash, commitRetry]);

  // A non-root comparison requires the exact first parent, even across branches.
  useEffect(() => {
    if (!parentHash || listedParent) return;
    let cancelled = false;
    setParentResult(null);
    void loadCommit(parentHash, projectId)
      .then((commit) => {
        if (commit.hash !== parentHash || commit.project_id !== projectId) {
          throw new Error('Parent commit response does not match this historical revision.');
        }
        if (!cancelled) setParentResult({ projectId, hash: parentHash, commit });
      })
      .catch((err) => {
        if (!cancelled)
          setParentResult({
            projectId,
            hash: parentHash,
            error: formatUserFacingError(err, 'Failed to load the parent commit.'),
          });
      });
    return () => {
      cancelled = true;
    };
  }, [listedParent, loadCommit, parentHash, projectId, parentRetry]);

  // Narrow layouts stack the panes. Move focus after the new selection renders.
  useEffect(() => {
    if (!focusDetail.current) return;
    focusDetail.current = false;
    detailRef.current?.focus();
  }, [selectedCommitHash]);

  const commitHashes = useMemo(
    () => visibleCommits.map((item) => item.commit.hash),
    [visibleCommits]
  );

  const handleNavOpen = useCallback(
    (hash: string) => {
      if (window.matchMedia?.('(max-width: 760px)').matches) {
        if (hash === selectedCommitHash) detailRef.current?.focus();
        else focusDetail.current = true;
      }
      if (hash !== selectedCommitHash) {
        const address = commits.find(({ commit }) => commit.hash === hash)?.commit.address_number;
        updateQuery(
          { commit: hash },
          true,
          address && !listPath.startsWith('/project/') ? address : undefined
        );
      }
      setTourOpen(false);
    },
    [commits, listPath, selectedCommitHash, updateQuery]
  );

  useEffect(() => {
    if (introDemoRequested) setTourOpen(true);
  }, [introDemoRequested]);

  const { activeId: activeHash } = useKeyboardNavigation({
    ids: commitHashes,
    onSelect: (id) => {
      if (id) {
        const el = document.querySelector(`[data-commit-hash="${id}"]`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    },
    onAction: handleNavOpen,
    enabled: showList && !loading,
  });

  useEffect(() => {
    if (!selectedCommitHash) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeCommit();
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [closeCommit, selectedCommitHash]);

  // ─────────────────────────────────────────────────────────────────────────
  // Render
  // ─────────────────────────────────────────────────────────────────────────

  const comparisonLink = comparisonHref(
    projectId,
    getCanonicalRepositoryPath(pathname),
    compareFrom,
    compareTo,
    buildReturnTo(pathname, query),
    selectedBranch === 'all' ? undefined : selectedBranch
  );
  const branchFeedback = (
    <BranchLoadError
      error={currentBranches?.error ?? null}
      loading={currentBranches?.loading ?? true}
      onRetry={() => setBranchRetry((current) => current + 1)}
    />
  );

  return (
    <div data-page-scroll className={styles.page} ref={pagePosition}>
      <header className={styles.header} data-intro-target="history-header">
        <div className={styles.heading}>
          <h1
            className={styles.title}
            data-intro-target="history-keyboard"
            title="j / k: navigate · o: open · Esc: deselect"
          >
            History
          </h1>
          {selectedCommitHash && !comparing && (
            <button
              className={styles.backButton}
              type="button"
              aria-expanded={showList}
              aria-controls="commit-history-list"
              onClick={() => updateQuery({ view: showList ? null : 'list' })}
            >
              <History size={15} aria-hidden="true" />
              {showList ? 'Hide commit list' : 'Show commit list'}
            </button>
          )}
          {(selectedCommit || comparing) && (
            <button
              type="button"
              className={styles.backButton}
              aria-expanded={comparing}
              onClick={() => {
                updateQuery(
                  comparing
                    ? { compareFrom: null, compareTo: null }
                    : {
                        compareFrom: selectedCommit?.parents[0] ?? '',
                        compareTo: selectedCommit?.hash ?? '',
                      }
                );
              }}
            >
              <GitCompareArrows aria-hidden="true" size={15} />
              {comparing ? 'Close comparison' : 'Compare versions'}
            </button>
          )}
        </div>
        {returnHref ? (
          <button
            className={styles.backButton}
            onClick={() => router.push(returnHref)}
            type="button"
          >
            <ArrowLeft size={15} strokeWidth={2} />
            <span>{backLabel}</span>
          </button>
        ) : null}
      </header>

      {comparing && (
        <HistoryComparison
          commits={visibleCommits.map((item) => item.commit)}
          base={compareFrom}
          target={compareTo}
          update={updateQuery}
          href={comparisonLink}
        />
      )}
      <div className={styles.split} data-single={!showList || undefined}>
        <section
          hidden={!showList}
          id="commit-history-list"
          aria-label="Commit list"
          className={styles.list}
          ref={listRef}
        >
          <div className={styles.listTitle}>
            <h2>Commits</h2>
            {filtered && (
              <button
                type="button"
                className={styles.textAction}
                onClick={() => {
                  setSearchInput('');
                  author.select('all');
                  updateQuery({ q: null, author: null, from: null, to: null });
                }}
              >
                Clear filters
              </button>
            )}
          </div>
          {branchFeedback}
          <div className={styles.controls}>
            <label className={styles.filterControl}>
              <GitBranch size={15} strokeWidth={2} />
              <select
                aria-label="History branch filter"
                value={selectedBranch}
                onChange={(event) => handleBranchChange(event.target.value)}
              >
                <option value="all">All branches</option>
                {Array.from(
                  new Set([
                    ...branches.map((branch) => branch.name),
                    ...(selectedBranch === 'all' ? [] : [selectedBranch]),
                  ])
                ).map((branch) => (
                  <option key={branch} value={branch}>
                    {branch}
                  </option>
                ))}
              </select>
              <ChevronDown className={styles.filterChevron} size={13} strokeWidth={2} />
            </label>
            <label className={styles.filterControl} data-intro-target="history-branch-filter">
              <UserRound size={15} strokeWidth={2} />
              <select
                aria-label="Participant filter"
                value={authorFilter}
                onChange={(event) => {
                  author.select(event.target.value);
                  updateQuery({ author: event.target.value === 'all' ? null : event.target.value });
                }}
              >
                <option value="all">All participants</option>
                {Array.from(
                  new Set([...authorOptions, ...(authorFilter === 'all' ? [] : [authorFilter])])
                ).map((author) => (
                  <option key={author} value={author}>
                    {author}
                  </option>
                ))}
              </select>
              <ChevronDown className={styles.filterChevron} size={13} strokeWidth={2} />
            </label>

            <label className={styles.searchControl}>
              <Search size={16} strokeWidth={2} />
              <input
                aria-label="Search commits"
                placeholder="Title, #number, hash or author"
                type="search"
                value={searchInput}
                onChange={(event) => {
                  setSearchInput(event.target.value);
                  updateQuery({ q: event.target.value || null });
                }}
              />
            </label>
            <label className={styles.filterControl}>
              From
              <input
                aria-label="From date"
                type="date"
                value={from}
                onChange={(e) => updateQuery({ from: e.target.value || null })}
              />
            </label>
            <label className={styles.filterControl}>
              To
              <input
                aria-label="To date"
                type="date"
                value={to}
                onChange={(e) => updateQuery({ to: e.target.value || null })}
              />
            </label>
          </div>
          {invalidRange && (
            <p className={styles.rangeError} role="alert">
              Choose an end date on or after the start date.
            </p>
          )}
          {!loading && commits.length > 0 && !invalidRange && (
            <div className={styles.loaded}>
              <output>
                {filtered
                  ? `${visibleCommits.length} ${visibleCommits.length === 1 ? 'match' : 'matches'} · `
                  : ''}
                {commits.length} {commits.length === 1 ? 'commit' : 'commits'} loaded
              </output>
              {hasMore && !error && (
                <button
                  className={styles.textAction}
                  type="button"
                  disabled={loadingMore}
                  onClick={loadMore}
                >
                  {loadingMore ? 'Loading older commits…' : 'Load older commits'}
                </button>
              )}
            </div>
          )}
          {error && !loading && (
            <p role="alert" className={styles.rangeError}>
              {error}{' '}
              <button type="button" className={styles.textAction} onClick={retry}>
                {changed ? 'Refresh history' : 'Retry history'}
              </button>
            </p>
          )}
          {selectedCommitHash &&
            selectedCommit &&
            !loading &&
            !invalidRange &&
            !visibleCommits.some((item) => item.commit.hash === selectedCommitHash) && (
              <p className={styles.scopeNote}>The selected commit is outside this list.</p>
            )}
          <div className={styles.content} ref={listPosition}>
            {/* Loading */}
            {loading && (
              <div className={styles.feedback}>
                <Loader2 className={styles.spinner} size={20} />
                Loading history...
              </div>
            )}

            {/* Empty state */}
            {!loading && !error && commits.length === 0 && (
              <div className={styles.feedback}>
                <div>
                  <History size={28} strokeWidth={1.5} />
                  <p>No commits found</p>
                  {selectedBranch !== 'all' && (
                    <button
                      type="button"
                      onClick={() => handleBranchChange('all')}
                      className="mt-2 text-xs text-[var(--status-info)] hover:underline"
                    >
                      Show all branches
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Commit timeline */}
            {!loading &&
              !invalidRange &&
              commits.length > 0 &&
              (visibleCommits.length > 0 ? (
                <div className={styles.timeline} data-intro-target="history-timeline">
                  {visibleCommits.map((item, index) => (
                    <CommitHistoryRow
                      key={item.commit.hash}
                      hash={item.commit.hash}
                      addressNumber={item.commit.address_number}
                      message={item.commit.message}
                      byline={commitByline(item.commit)}
                      operationCount={item.commit.operation_count}
                      committedAt={item.commit.committed_at}
                      branch={item.commit.branch}
                      parentCount={(item.commit.parents ?? []).length}
                      diffStats={item.diffStats}
                      nodeCount={item.nodeCount}
                      isFirst={index === 0}
                      isLast={index === visibleCommits.length - 1}
                      isActive={activeHash === item.commit.hash}
                      isSelected={selectedCommit?.hash === item.commit.hash}
                      onOpen={handleNavOpen}
                    />
                  ))}
                </div>
              ) : (
                <div className={styles.feedback}>
                  {hasMore || error
                    ? 'No matches in the loaded commits.'
                    : 'No commits match these filters.'}
                </div>
              ))}
          </div>
        </section>
        <section
          aria-label="Selected commit"
          className={styles.detail}
          ref={detailRef}
          tabIndex={-1}
        >
          {targetHash && !selectedCommit ? (
            <div className={styles.feedback}>
              <div>
                {selectedError ? (
                  <div className={styles.readError}>
                    <p role="alert">
                      Could not load commit <code>{shortHash(targetHash)}</code>. {selectedError}
                    </p>
                    <button
                      type="button"
                      className={styles.textAction}
                      onClick={() => setCommitRetry((attempt) => attempt + 1)}
                    >
                      Retry loading commit
                    </button>
                  </div>
                ) : (
                  <output>Loading historical revision…</output>
                )}
                {selectedCommitHash && (
                  <button type="button" className={styles.textAction} onClick={closeCommit}>
                    Back to history
                  </button>
                )}
              </div>
            </div>
          ) : selectedCommit ? (
            <CommitHistoryDiffCard
              key={selectedCommit.hash}
              comparing={comparing}
              commit={selectedCommit}
              historyHref={historyHref}
              repositoryPath={getCanonicalRepositoryPath(pathname)}
              structureHref={withReturnTo(
                stateVersionHref(
                  getCanonicalRepositoryPath(pathname),
                  selectedCommit,
                  'structure',
                  searchParams.get('field') || undefined
                ),
                historyHref
              )}
              mode={mode === 'yaml' ? 'yaml' : 'structure'}
              onModeChange={(next) => {
                format.select(next);
                updateQuery({ format: next });
              }}
              parentCommit={parentCommit}
              parentError={parentError}
              onRetryParent={() => setParentRetry((attempt) => attempt + 1)}
              onParentSelect={handleNavOpen}
              onListFocus={() => {
                const row =
                  listRef.current?.querySelector<HTMLButtonElement>('[aria-current="true"]');
                (row ?? listRef.current?.querySelector('select'))?.focus();
              }}
            />
          ) : (
            <p className={styles.feedback}>{emptyDetail}</p>
          )}
        </section>
      </div>
      <FeatureTourOverlay
        open={tourOpen}
        title="History"
        steps={HISTORY_TOUR_STEPS}
        onClose={() => setTourOpen(false)}
        onDone={() => void completeIntroDemo()}
      />
    </div>
  );
}
