'use client';

/**
 * CommitHistoryPage — git log style commit history view.
 *
 * Features:
 * - Fixed h-14 header matching other detail pages
 * - Branch filter dropdown
 * - Keyboard navigation (j/k/Enter/o/Esc)
 * - Timeline with DAG lines
 * - Diff stats inline
 * - Relative time + hover tooltip
 */

import {
  ArrowLeft,
  ChevronDown,
  GitBranch,
  GitCommit,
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
import { commitByline, commitTitle } from '@/domain/format/formatters';
import { historyLocation } from '@/domain/project/historyLocation';
import { historyCommitHref, stateVersionHref } from '@/domain/project/objectLocation';
import {
  getCanonicalRepositoryPath,
  getProjectIdRepoPath,
  repositoryBranchHref,
} from '@/domain/project/repoPath';
import { useCommitByHash } from '@/hooks/commits/useCommitByHash';
import { useCommitsList } from '@/hooks/commits/useCommitsList';
import { useIntroDemoCompletion } from '@/hooks/onboarding/useIntroDemoCompletion';
import { useIntroDemoQueryFlag } from '@/hooks/onboarding/useIntroDemoQueryFlag';
import { useBranchesList } from '@/hooks/shared/useBranchesList';
import { useDiffRaw } from '@/hooks/shared/useDiffRaw';
import { useKeyboardNavigation } from '@/hooks/shared/useKeyboardNavigation';
import type { ApiCommit, Branch } from '@/types/api';
import { buildReturnTo, withReturnTo } from '@/utils/navigationReturn';
import { CommitHistoryDiffCard } from './CommitHistoryDiffView';
import { CommitHistoryRow } from './CommitHistoryRow';
import styles from './HistoryList.module.css';
import { useHistoryPosition } from './useHistoryPosition';

// ============================================================================
// Types
// ============================================================================

interface CommitHistoryPageProps {
  projectId: string;
  commitHash?: string;
}

interface CommitWithDiffStats {
  commit: ApiCommit;
  diffStats?: {
    addedCount: number;
    modifiedCount: number;
    removedCount: number;
  } | null;
  nodeCount?: number;
}

const EMPTY_COMMITS: CommitWithDiffStats[] = [];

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
  const query = searchParams.toString();
  const queryRef = useRef(query);
  queryRef.current = query;
  const {
    branch: branchFromUrl,
    listPath,
    caller,
    returnHref,
    backLabel,
  } = historyLocation(basePath, pathname, query, !!commitHash);
  const selectedCommitHash = commitHash ?? (searchParams.get('commit')?.trim() || null);
  const authorFilter = searchParams.get('author') || 'all';
  const searchQuery = searchParams.get('q') || '';
  const [searchInput, setSearchInput] = useState(searchQuery);
  useEffect(() => setSearchInput(searchQuery), [searchQuery]);
  const introDemoRequested = useIntroDemoQueryFlag();
  const showList =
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
  const selectedBranch = branchFromUrl;
  const [listResult, setListResult] = useState<{
    projectId: string;
    branch: string;
    commits?: CommitWithDiffStats[];
    error?: string;
  } | null>(null);
  const currentList =
    listResult?.projectId === projectId && listResult.branch === selectedBranch ? listResult : null;
  const commits = currentList?.commits ?? EMPTY_COMMITS;
  const loading = showList && !currentList;
  const error = currentList?.error;
  const [tourOpen, setTourOpen] = useState(false);
  const [resolvedCommit, setResolvedCommit] = useState<{
    projectId: string;
    hash: string;
    commit?: ApiCommit;
    error?: string;
  } | null>(null);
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
  const { loadCommits } = useCommitsList();
  const { loadDiff } = useDiffRaw();
  const listedCommit = useMemo(
    () =>
      commits.find(
        (item) =>
          item.commit.hash === selectedCommitHash &&
          item.commit.project_id === projectId &&
          !item.commit.contentUnavailable
      )?.commit ?? null,
    [commits, projectId, selectedCommitHash]
  );
  const selectedResult =
    resolvedCommit?.projectId === projectId && resolvedCommit.hash === selectedCommitHash
      ? resolvedCommit
      : null;
  const authorOptions = useMemo(() => {
    const authors = new Set<string>();
    for (const item of commits) {
      authors.add(commitByline(item.commit));
    }
    return [...authors].sort((a, b) => a.localeCompare(b));
  }, [commits]);
  const visibleCommits = useMemo(() => {
    const query = searchInput.trim().toLocaleLowerCase();
    return commits.filter(({ commit }) => {
      const author = commitByline(commit);
      if (authorFilter !== 'all' && author !== authorFilter) return false;
      if (!query) return true;
      return [
        commitTitle(commit.message, commit.operation_count),
        commit.hash,
        commit.branch,
        author,
      ]
        .filter((value): value is string => Boolean(value))
        .some((value) => value.toLocaleLowerCase().includes(query));
    });
  }, [authorFilter, commits, searchInput]);
  const selectedCommit =
    listedCommit ??
    selectedResult?.commit ??
    (!selectedCommitHash && !loading ? visibleCommits[0]?.commit : null);
  const selectedError = selectedResult?.error;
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
    !showList || loading || error
      ? null
      : JSON.stringify([projectId, selectedBranch, authorFilter, searchQuery])
  );
  const pagePosition = useHistoryPosition(
    selectedCommit && (parentCommit || !parentHash)
      ? JSON.stringify([
          projectId,
          selectedBranch,
          selectedCommit.hash,
          searchParams.get('field'),
          searchParams.get('format'),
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
      updateQuery({ branch: branch === 'all' ? null : branch, commit: null });
    },
    [updateQuery]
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

  // A direct commit link need not load the entire list before showing the diff.
  useEffect(() => {
    if (!showList || currentList) return;
    let cancelled = false;
    const load = async () => {
      setListResult(null);
      const identity = { projectId, branch: selectedBranch };
      try {
        const branch = selectedBranch === 'all' ? undefined : selectedBranch;
        const commitList = [...(await loadCommits(projectId, branch, 100))];

        if (cancelled) return;
        if (commitList.some((commit) => commit.project_id !== projectId)) {
          throw new Error('History response does not match the selected project.');
        }

        // Sort by committed_at descending (newest first)
        commitList.sort(
          (a, b) => new Date(b.committed_at).getTime() - new Date(a.committed_at).getTime()
        );

        // Fetch diff stats for each commit (batched, max 10 concurrent)
        const results: CommitWithDiffStats[] = [];
        const BATCH_SIZE = 10;

        for (let i = 0; i < commitList.length; i += BATCH_SIZE) {
          if (cancelled) return;
          const batch = commitList.slice(i, i + BATCH_SIZE);
          const batchResults = await Promise.all(
            batch.map(async (commit) => {
              let diffStats: CommitWithDiffStats['diffStats'] = null;
              if ((commit.parents ?? []).length === 1) {
                try {
                  const diff = await loadDiff(commit.parents[0], commit.hash);
                  diffStats = {
                    addedCount: diff.stats.addedCount,
                    modifiedCount: diff.stats.modifiedCount,
                    removedCount: diff.stats.removedCount,
                  };
                } catch {
                  // Diff failure is non-critical
                }
              }
              const nodeCount =
                (commit as { content?: { trees?: unknown[] } })?.content?.trees?.length ?? 0;
              return { commit, diffStats, nodeCount };
            })
          );
          results.push(...batchResults);
        }

        if (!cancelled) setListResult({ ...identity, commits: results });
      } catch (err) {
        if (!cancelled)
          setListResult({
            ...identity,
            error: formatUserFacingError(err, 'Failed to load history.'),
          });
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [projectId, selectedBranch, loadCommits, loadDiff, showList, currentList]);

  // A permalink may point outside the latest 100 commits or the selected branch.
  // Resolve it by exact identity rather than silently returning to the list.
  useEffect(() => {
    if (!selectedCommitHash || listedCommit || loading) return;
    let cancelled = false;
    const identity = { projectId, hash: selectedCommitHash };
    setResolvedCommit(null);
    void loadCommit(selectedCommitHash, projectId)
      .then((commit) => {
        if (commit.hash !== selectedCommitHash || commit.project_id !== projectId)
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
  }, [listedCommit, loadCommit, loading, projectId, selectedCommitHash]);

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
  }, [listedParent, loadCommit, parentHash, projectId]);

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

  const branchFeedback = (
    <BranchLoadError
      error={currentBranches?.error ?? null}
      loading={currentBranches?.loading ?? true}
      onRetry={() => setBranchRetry((current) => current + 1)}
    />
  );

  return (
    <div className={styles.page} ref={pagePosition}>
      <header className={styles.header} data-intro-target="history-header">
        <div className={styles.heading}>
          <h1
            className={styles.title}
            data-intro-target="history-keyboard"
            title="j / k: navigate · o: open · Esc: deselect"
          >
            History
          </h1>
          {selectedCommitHash && (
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

      <div className={styles.split} data-single={!showList || undefined}>
        <section
          hidden={!showList}
          id="commit-history-list"
          aria-label="Commit list"
          className={styles.list}
          ref={listRef}
        >
          <h2 className={styles.listTitle}>Commits</h2>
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
                onChange={(event) =>
                  updateQuery({ author: event.target.value === 'all' ? null : event.target.value })
                }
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
                placeholder="Search commits..."
                type="search"
                value={searchInput}
                onChange={(event) => {
                  setSearchInput(event.target.value);
                  updateQuery({ q: event.target.value || null });
                }}
              />
            </label>
          </div>
          <div className={styles.content} ref={listPosition}>
            {/* Loading */}
            {loading && (
              <div className={styles.feedback}>
                <Loader2 className={styles.spinner} size={20} />
                Loading history...
              </div>
            )}

            {/* Error */}
            {error && !loading && (
              <div className={styles.feedback} role="alert">
                {error}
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
              !error &&
              commits.length > 0 &&
              (visibleCommits.length > 0 ? (
                <div className={styles.timeline} data-intro-target="history-timeline">
                  {visibleCommits.map((item, index) => (
                    <CommitHistoryRow
                      key={item.commit.hash}
                      hash={item.commit.hash}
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
                <div className={styles.feedback}>No commits match these filters.</div>
              ))}
          </div>
        </section>
        <section
          aria-label="Selected commit"
          className={styles.detail}
          ref={detailRef}
          tabIndex={-1}
        >
          {selectedCommitHash && !selectedCommit ? (
            <div className={styles.feedback}>
              <div>
                {selectedError ? (
                  <p role="alert">{selectedError}</p>
                ) : (
                  <output>Loading historical revision…</output>
                )}
                <button type="button" className={styles.textAction} onClick={closeCommit}>
                  Back to history
                </button>
              </div>
            </div>
          ) : selectedCommit ? (
            <CommitHistoryDiffCard
              key={selectedCommit.hash}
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
              mode={searchParams.get('format') === 'yaml' ? 'yaml' : 'structure'}
              onModeChange={(format) => updateQuery({ format: format === 'yaml' ? format : null })}
              parentCommit={parentCommit}
              parentError={parentError}
              onParentSelect={handleNavOpen}
              onListFocus={() => {
                const row =
                  listRef.current?.querySelector<HTMLButtonElement>('[aria-current="true"]');
                (row ?? listRef.current?.querySelector('select'))?.focus();
              }}
            />
          ) : (
            <p className={styles.feedback}>Select a commit to view its changes.</p>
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
