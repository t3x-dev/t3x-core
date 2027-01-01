'use client';

import { ArrowLeft, GitBranch, GitCommit, History, Keyboard, Loader2 } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ErrorMessage } from '@/components/layout/ApiStatus';
import {
  FeatureTourOverlay,
  type FeatureTourStep,
} from '@/components/onboarding/FeatureTourOverlay';
import { ItemList, PageTitle } from '@/components/page/PageLayout';
import { BranchLoadError } from '@/components/project/BranchLoadError';

import { Button } from '@/components/ui/button';
import { formatUserFacingError } from '@/domain/format/errors';
import { commitActor, commitByline, shortHash } from '@/domain/format/formatters';
import { commitActorIds, historyParticipants, revisionLabel } from '@/domain/history/historySearch';
import { historyTimeline } from '@/domain/history/historyTimeline';
import { comparisonHref, historyLocation } from '@/domain/project/historyLocation';
import { historyCommitHref, stateVersionHref } from '@/domain/project/objectLocation';
import { planEdit } from '@/domain/project/plannedEdit';
import {
  getCanonicalRepositoryPath,
  getProjectIdRepoPath,
  repositoryBranchHref,
} from '@/domain/project/repoPath';
import { useActorName } from '@/hooks/accounts/useActorLabel';
import { useCommitByHash } from '@/hooks/commits/useCommitByHash';
import { useCommitHistoryPages } from '@/hooks/commits/useCommitHistoryPages';
import { useHistoryPosition } from '@/hooks/commits/useHistoryPosition';
import { useIntroDemoCompletion } from '@/hooks/onboarding/useIntroDemoCompletion';
import { useIntroDemoQueryFlag } from '@/hooks/onboarding/useIntroDemoQueryFlag';
import { useRepositoryProjectDetail } from '@/hooks/projects/useProjectDetail';
import { useRepositoryObjectAddress } from '@/hooks/projects/useRepositoryObjectAddress';
import { type UseBranchesResult, useBranches } from '@/hooks/shared/useBranches';
import { useKeyboardNavigation } from '@/hooks/shared/useKeyboardNavigation';
import { useSessionReadEpoch } from '@/hooks/shared/useSession';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import type { ApiCommit } from '@/types/api';
import { buildReturnTo, withReturnTo } from '@/utils/navigationReturn';
import { CommitHistoryDiffCard } from './CommitHistoryDiffView';
import { CommitHistoryRow } from './CommitHistoryRow';
import { HistoryComparison } from './HistoryComparison';
import { HistoryFilters } from './HistoryFilters';
import styles from './HistoryList.module.css';

// ============================================================================
// Types
// ============================================================================

interface CommitHistoryPageProps {
  projectId: string;
  commitHash?: string;
  previewNumber?: string;
  historyBranches?: UseBranchesResult;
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
    description: 'Select a commit to see what changed.',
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

export function CommitHistoryPage(props: CommitHistoryPageProps) {
  const epoch = useSessionReadEpoch();
  const [historyEpoch, setHistoryEpoch] = useState(epoch);
  // A denied request invalidates the entire loaded list. Wait for an explicit
  // retry so another denial cannot start an automatic reload loop.
  if (historyEpoch !== epoch)
    return (
      <ErrorMessage
        error={new Error('Your access changed. Refresh to load this data.')}
        onRetry={() => {
          void props.historyBranches?.refresh();
          setHistoryEpoch(epoch);
        }}
      />
    );
  return <CommitHistoryContent {...props} />;
}

function CommitHistoryContent({
  projectId,
  commitHash,
  previewNumber,
  historyBranches,
}: CommitHistoryPageProps) {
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
  } = historyLocation(basePath, pathname, routeQuery, !!commitHash || !!previewNumber);
  const requestedHash = commitHash ?? (searchParams.get('commit')?.trim() || null);
  const hasSelection = !!previewNumber || !!requestedHash;
  const { project } = useRepositoryProjectDetail(projectId);
  const format = useViewPreference({
    key: 't3x.history.format',
    options: ['structure', 'tree', 'yaml'],
    defaultValue: 'structure',
  });

  const searchQuery = searchParams.get('q') || '';
  const [searchInput, setSearchInput] = useState(searchQuery);
  useEffect(() => setSearchInput(searchQuery), [searchQuery]);
  const introDemoRequested = useIntroDemoQueryFlag();
  const compareFrom = searchParams.get('compareFrom') ?? '';
  const compareTo = searchParams.get('compareTo') ?? '';
  const comparing = searchParams.has('compareFrom') || searchParams.has('compareTo');
  const showList =
    comparing ||
    !hasSelection ||
    introDemoRequested ||
    searchParams.get('view') === 'list' ||
    searchParams.get('view') === 'canvas';
  const mode =
    searchParams.get('format') ??
    (showList || searchParams.has('field') || searchParams.has('trace')
      ? 'structure'
      : format.value);
  const { completeIntroDemo } = useIntroDemoCompletion(projectId);

  // Project-ID links have no repository route supplying branch data.
  const localBranches = useBranches(projectId, showList && !historyBranches);
  const inventory = historyBranches ?? localBranches;
  const branchPreference = useViewPreference({
    key: 't3x.history.branch',
    scope: { projectId },
    options: ['all', ...inventory.branches],
    defaultValue: 'all',
  });
  // Only an unqualified entry can restore a branch filter. Keep the branch in the address.
  const restoreBranch =
    !routeQuery && !hasSelection && branchFromUrl === 'all' && branchPreference.value !== 'all';
  const selectedBranch = restoreBranch ? branchPreference.value : branchFromUrl;
  useEffect(() => {
    if (restoreBranch)
      router.replace(
        repositoryBranchHref(basePath, '/history', branchPreference.value, new URLSearchParams()),
        { scroll: false }
      );
  }, [basePath, branchPreference.value, restoreBranch, router]);
  const { commits, head, loading, loadingMore, hasMore, loadMore, error, changed, retry } =
    useCommitHistoryPages(projectId, selectedBranch, showList);
  // The project-scoped list already pairs immutable commit numbers with hashes.
  // A shared link outside these pages still needs an exact address lookup.
  const listedHash = previewNumber
    ? commits.find(
        ({ commit }) => commit.project_id === projectId && commit.address_number === previewNumber
      )?.commit.hash
    : undefined;
  const address = useRepositoryObjectAddress(
    projectId,
    'commit',
    !loading && !listedHash ? previewNumber : undefined
  );
  const selectedCommitHash = previewNumber
    ? (listedHash ?? (address.data?.number === previewNumber ? address.data.id : null))
    : requestedHash;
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
  const [collapsed, setCollapsed] = useState<string>();
  const { loadCommit } = useCommitByHash();
  const authorOptions = useMemo(() => {
    const authors = new Set<string>();
    for (const item of commits) {
      for (const person of historyParticipants(item.commit)) authors.add(person);
    }
    return [...authors].sort((a, b) => a.localeCompare(b));
  }, [commits]);
  const actorName = useActorName(
    commits.flatMap((item) => commitActorIds(item.commit)),
    projectId
  );
  const authorLabels = new Map(
    commits.flatMap(({ commit }) =>
      [commit, { decided_by: commit.decided_by }].map(
        (record) => [commitByline(record), commitByline(record, actorName)] as const
      )
    )
  );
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
    searchParams.get('author') || (explicitFilter || hasSelection ? 'all' : author.value);
  const effective = new URLSearchParams(routeQuery);
  if (authorFilter !== 'all') effective.set('author', authorFilter);
  const query = effective.toString();
  const queryRef = useRef(query);
  queryRef.current = query;
  const from = searchParams.get('from') || '';
  const to = searchParams.get('to') || '';
  const invalidRange = !!from && !!to && from > to;
  const filtered = !!(from || to || searchInput || authorFilter !== 'all');
  const filtersOpen = searchParams.has('filters')
    ? searchParams.get('filters') === 'open'
    : filtered;
  const includeMerged = searchParams.get('merged') === 'show';
  const timeline = useMemo(
    () =>
      historyTimeline(commits, head, includeMerged, {
        author: authorFilter,
        search: searchInput,
        from,
        to,
      }),
    [commits, head, includeMerged, authorFilter, searchInput, from, to]
  );
  const visibleCommits = timeline.rows;
  const targetHash = hasSelection ? selectedCommitHash : visibleCommits[0]?.commit.hash;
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
  const selectedError =
    previewNumber && !targetHash && !loading && !address.isLoading
      ? formatUserFacingError(address.error, 'Commit not found.')
      : selectedResult?.error;
  const listQuery = new URLSearchParams(query);
  if (showList) listQuery.set('view', 'list');
  const historyHref =
    selectedCommit && !selectedCommitHash
      ? historyCommitHref(buildReturnTo(pathname, listQuery), selectedCommit)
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

  const detailReady =
    selectedCommit &&
    !selectedCommit.contentUnavailable &&
    !parentCommit?.contentUnavailable &&
    (parentCommit || !parentHash);
  const pagePosition = useHistoryPosition(
    !detailReady || (showList && (loading || loadingMore))
      ? null
      : JSON.stringify([
          projectId,
          selectedBranch,
          showList,
          // Opening another row must not move the list.
          ...(showList
            ? [authorFilter, searchQuery, from, to, includeMerged]
            : [selectedCommit.hash, mode]),
          searchParams.get('field'),
          searchParams.get('trace'),
        ])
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
        params.delete('trace');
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
      if (changingBranch) router.replace(href, { scroll: false });
      else if (push && !showList) router.push(href, { scroll: false });
      else {
        // Keep the timeline mounted for row selections and rapid filter edits.
        // The numbered URL can include a branch return address added above.
        queryRef.current = new URL(href, window.location.origin).search.slice(1);
        if (push) window.history.pushState(null, '', href);
        else window.history.replaceState(null, '', href);
      }
    },
    [basePath, caller, listPath, pathname, router, showList]
  );
  const closeCommit = () => {
    if (searchParams.has('trace')) updateQuery({ trace: null });
    else if (!showList) updateQuery({ view: 'list', format: null });
    else updateQuery({ commit: null });
  };

  const handleBranchChange = useCallback(
    (branch: string) => {
      branchPreference.select(branch);
      updateQuery({ branch: branch === 'all' ? null : branch, commit: null, merged: null });
    },
    [branchPreference.select, updateQuery]
  );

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

  const commitHashes = useMemo(
    () => visibleCommits.map((item) => item.commit.hash),
    [visibleCommits]
  );

  /** Opens a commit, wherever it was asked for. */
  const selectCommit = useCallback(
    (hash: string) => {
      setCollapsed(undefined);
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
  const toggleRow = useCallback(
    (hash: string) => {
      if (hash === targetHash && collapsed !== hash) setCollapsed(hash);
      else selectCommit(hash);
    },
    [collapsed, selectCommit, targetHash]
  );

  useEffect(() => {
    if (introDemoRequested) setTourOpen(true);
  }, [introDemoRequested]);

  const { activeId: activeHash } = useKeyboardNavigation({
    ids: commitHashes,
    onSelect: (id) => {
      if (id) {
        const el = document.querySelector(`[data-item-id="${id}"]`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    },
    onAction: toggleRow,
    enabled: showList && !loading,
  });

  useEffect(() => {
    if (!hasSelection) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        !(event.target instanceof HTMLInputElement) &&
        !(event.target instanceof HTMLSelectElement)
      )
        closeCommit();
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [closeCommit, hasSelection]);

  // ─────────────────────────────────────────────────────────────────────────
  // Render
  // ─────────────────────────────────────────────────────────────────────────

  const comparisonReturn = new URL(historyHref, 'https://t3x.local');
  comparisonReturn.searchParams.delete('compareFrom');
  comparisonReturn.searchParams.delete('compareTo');
  const compareVersions = (base: string, target: string) =>
    comparisonHref(
      projectId,
      getCanonicalRepositoryPath(pathname),
      base,
      target,
      comparisonReturn.pathname + comparisonReturn.search,
      selectedBranch === 'all' ? undefined : selectedBranch
    );
  const branchFeedback = (
    <BranchLoadError
      error={inventory.error}
      loading={inventory.loading}
      onRetry={() => void inventory.refresh()}
    />
  );

  const inList = showList && visibleCommits.some((item) => item.commit.hash === targetHash);
  const detail =
    targetHash || previewNumber ? (
      <section aria-label="Selected commit" className={styles.detail}>
        {(targetHash || previewNumber) && !selectedCommit ? (
          <div className={styles.feedback}>
            <div>
              {selectedError ? (
                <div className={styles.readError}>
                  <p role="alert">
                    Could not load commit{' '}
                    <code>{targetHash ? shortHash(targetHash) : '#' + previewNumber}</code>.{' '}
                    {selectedError}
                  </p>
                  <button
                    type="button"
                    className={styles.textAction}
                    onClick={() =>
                      targetHash ? setCommitRetry((attempt) => attempt + 1) : address.refetch()
                    }
                  >
                    Retry loading commit
                  </button>
                </div>
              ) : (
                <output>Loading historical revision…</output>
              )}
              {hasSelection && (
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
            preview={showList}
            inline={inList}
            loaded={commits}
            mainHead={inventory.error || inventory.loading ? undefined : inventory.branchHeads.main}
            branch={selectedBranch === 'all' ? undefined : selectedBranch}
            branchHeads={
              // The page of one commit does not read the branches. Going back says if nothing differs.
              !showList
                ? {}
                : inventory.error || inventory.loading
                  ? undefined
                  : inventory.branchHeads
            }
            onGoBack={
              project?.canEdit
                ? (branch) => {
                    const restore = {
                      commit: selectedCommit.hash,
                      label: revisionLabel(selectedCommit),
                    };
                    planEdit({ projectId, branch, restore });
                    router.push(
                      repositoryBranchHref(
                        basePath,
                        '',
                        branch,
                        new URLSearchParams({ view: 'structure' })
                      )
                    );
                  }
                : undefined
            }
            onTrace={(path) => updateQuery({ trace: path })}
            commit={selectedCommit}
            historyHref={historyHref}
            repositoryPath={getCanonicalRepositoryPath(pathname)}
            structureHref={withReturnTo(
              stateVersionHref(
                getCanonicalRepositoryPath(pathname),
                selectedCommit,
                'structure',
                searchParams.get('trace') || searchParams.get('field') || undefined
              ),
              historyHref
            )}
            mode={mode === 'yaml' || mode === 'tree' ? mode : 'structure'}
            onModeChange={(next) => {
              format.select(next);
              updateQuery({ format: next });
            }}
            parentCommit={parentCommit}
            parentError={parentError}
            onRetryParent={() => setParentRetry((attempt) => attempt + 1)}
            onParentSelect={selectCommit}
          />
        ) : null}
      </section>
    ) : null;

  return (
    <div data-page-scroll className={styles.page} ref={pagePosition}>
      <div
        data-intro-target="history-header"
        title={showList ? 'j / k: navigate · o: open · Esc: deselect' : undefined}
      >
        <PageTitle
          title="History"
          action={
            (selectedCommit || comparing) && (
              <Button
                size="sm"
                aria-expanded={comparing}
                onClick={() =>
                  updateQuery(
                    comparing
                      ? { compareFrom: null, compareTo: null }
                      : { compareFrom: '', compareTo: selectedCommit?.hash ?? '' }
                  )
                }
              >
                {comparing ? 'Close comparison' : 'Compare versions'}
              </Button>
            )
          }
        >
          {!showList && (
            <button
              className={styles.backButton}
              type="button"
              aria-label="All commits"
              onClick={() => updateQuery({ view: 'list', format: null, trace: null }, true)}
            >
              <ArrowLeft size={15} aria-hidden="true" />
              <span>All commits</span>
            </button>
          )}
          {returnHref ? (
            <button
              className={styles.backButton}
              aria-label={backLabel}
              onClick={() => router.push(returnHref)}
              type="button"
            >
              <ArrowLeft size={15} aria-hidden="true" />
              <span>{backLabel}</span>
            </button>
          ) : null}
        </PageTitle>
      </div>

      {comparing && (
        <HistoryComparison
          commits={commits}
          base={compareFrom}
          target={compareTo}
          update={updateQuery}
          href={compareVersions}
        />
      )}
      <section hidden={!showList} id="commit-history-list" aria-label="Commit list">
        <HistoryFilters
          branch={selectedBranch}
          branches={inventory.branches}
          onBranch={handleBranchChange}
          author={authorFilter}
          authors={authorOptions}
          authorLabel={(value) => authorLabels.get(value) ?? value}
          onAuthor={(value) => {
            author.select(value);
            updateQuery({ author: value === 'all' ? null : value });
          }}
          search={searchInput}
          onSearch={(value) => {
            setSearchInput(value);
            updateQuery({ q: value || null });
          }}
          from={from}
          to={to}
          update={updateQuery}
          open={filtersOpen}
          active={filtered}
          onClear={() => {
            setSearchInput('');
            author.select('all');
            updateQuery({
              q: null,
              author: null,
              from: null,
              to: null,
              filters: filtersOpen ? 'open' : null,
            });
          }}
        />
        {branchFeedback}
        {timeline.hasMerge && !filtered && (
          <label className={styles.includeMerged}>
            <input
              type="checkbox"
              checked={includeMerged}
              onChange={(e) => updateQuery({ merged: e.target.checked ? 'show' : null })}
            />
            Include merged commits
          </label>
        )}
        {invalidRange && (
          <p className={styles.rangeError} role="alert">
            Choose an end date on or after the start date.
          </p>
        )}
        {!loading && commits.length > 0 && !invalidRange && (filtered || hasMore) && (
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
        {showList && !inList && !invalidRange && detail && (
          <div className={styles.outside}>{detail}</div>
        )}
        <div>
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
                    className="mt-2 text-xs text-[var(--action)] hover:underline"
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
              <div data-intro-target="history-timeline">
                <ItemList label="Commits" columns={['Name', 'Change', 'Branch', 'Who', 'Time']}>
                  {visibleCommits.map((item) => {
                    const { hash } = item.commit;
                    return (
                      <CommitHistoryRow
                        key={hash}
                        item={item}
                        who={commitActor(item.commit, actorName)}
                        isActive={activeHash === hash}
                        open={targetHash === hash && collapsed !== hash}
                        onOpen={toggleRow}
                      >
                        {inList && targetHash === hash ? detail : null}
                      </CommitHistoryRow>
                    );
                  })}
                </ItemList>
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
      {!showList && detail}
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
