'use client';

import type { WorkspaceMove } from '@t3x-dev/api-client';
import type { TreeDiff } from '@t3x-dev/core';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Columns3,
  GitBranch,
  GitCompareArrows,
  ListTree,
  Loader2,
  PanelRight,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { CommitRangeList } from '@/components/history/CommitRangeList';
import { ChangeVersions } from '@/components/history/HistoryComparison';
import {
  FeatureTourOverlay,
  type FeatureTourStep,
} from '@/components/onboarding/FeatureTourOverlay';
import { JsonDocument } from '@/components/shared/JsonView';
import { TreeGraphView } from '@/components/tree-graph';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { committedStateDiff } from '@/domain/diff/committedStateDiff';
import { structuredChangeIndex } from '@/domain/diff/structuredStateDiff';
import { formatUserFacingError } from '@/domain/format/errors';
import { commitByline, historyTime, shortHash } from '@/domain/format/formatters';
import { commitActorIds, historyTitle, revisionLabel } from '@/domain/history/historySearch';
import { comparisonReturnLabel } from '@/domain/project/historyLocation';
import { historyCommitHref, stateVersionHref } from '@/domain/project/objectLocation';
import {
  getCanonicalRepositoryPath,
  getProjectIdHistoryPath,
  getProjectIdRepoPath,
  pullRequestsHref,
  repositoryBranch,
} from '@/domain/project/repoPath';
import { authoringSemanticContent } from '@/domain/workspaces/authoringReview';
import { useActorName } from '@/hooks/accounts/useActorLabel';
import { useCommitByHash } from '@/hooks/commits/useCommitByHash';
import { useHistoryPosition } from '@/hooks/commits/useHistoryPosition';
import { useMovesBetween } from '@/hooks/commits/useMovesBetween';
import { useIntroDemoCompletion } from '@/hooks/onboarding/useIntroDemoCompletion';
import { useIntroDemoQueryFlag } from '@/hooks/onboarding/useIntroDemoQueryFlag';
import { useTreeDiff } from '@/hooks/shared/useTreeDiff';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { useWorkspaceCommitChanges } from '@/hooks/workspaces/useWorkspaceCommitChanges';
import type { ApiCommit, DiffResponse } from '@/types/api';
import { buildReturnTo, safeInternalReturnTo, withReturnTo } from '@/utils/navigationReturn';
import { CommittedChanges } from './CommittedChanges';
import { TreeDiffIndex } from './DiffIndex';
import styles from './DiffPage.module.css';
import { DiffTreeOverview } from './DiffTreeOverview';
import { DiffYAMLSplitView } from './DiffYAMLSplitView';
import { DiffYAMLUnifiedView } from './DiffYAMLUnifiedView';

interface DiffPageProps {
  projectId: string;
  baseHash: string;
  targetHash: string;
}

const DIFF_TOUR_STEPS: FeatureTourStep[] = [
  {
    id: 'header',
    label: 'Range',
    title: 'Check commits',
    description: 'Confirm base and target.',
    target: 'diff-header',
    tone: 'commit',
    icon: GitCompareArrows,
  },
  {
    id: 'index',
    label: 'Index',
    title: 'Use tree index',
    description: 'Jump through changed paths.',
    target: 'diff-index',
    tone: 'extract',
    icon: ListTree,
  },
  {
    id: 'tabs',
    label: 'Views',
    title: 'Switch diff views',
    description: 'Review net changes, YAML, the target graph, or JSON.',
    target: 'diff-tabs',
    tone: 'commit',
    icon: Columns3,
  },
  {
    id: 'side',
    label: 'Pull requests',
    title: 'Open pull requests',
    description: 'Merge through a pull request after review.',
    target: 'diff-sidebar',
    tone: 'pending',
    icon: PanelRight,
  },
];

function DiffStatsBlock({ diff }: { diff: TreeDiff }) {
  const stats = [
    { label: 'Modified', count: diff.modified.length, color: 'var(--diff-modified-accent)' },
    { label: 'Added', count: diff.onlyInTarget.length, color: 'var(--diff-added-accent)' },
    { label: 'Removed', count: diff.onlyInSource.length, color: 'var(--diff-removed-accent)' },
    { label: 'Identical', count: diff.identical.length, color: 'var(--text-tertiary)' },
  ];

  return (
    <div className="space-y-2">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
        Tree Changes
      </div>
      <div className="space-y-1">
        {stats.map(
          (s) =>
            s.count > 0 && (
              <div key={s.label} className="flex items-center justify-between text-xs">
                <span style={{ color: s.color }}>{s.label}</span>
                <span className="font-mono text-[var(--text-secondary)]">{s.count}</span>
              </div>
            )
        )}
      </div>
    </div>
  );
}

// ============================================================================
// RelationChangesBlock — relation additions/removals in sidebar
// ============================================================================

function RelationChangesBlock({ diff }: { diff: TreeDiff }) {
  const added = diff.relationsAdded?.length ?? 0;
  const removed = diff.relationsRemoved?.length ?? 0;

  if (added === 0 && removed === 0) return null;

  return (
    <div className="space-y-2">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
        Relation Changes
      </div>
      <div className="space-y-1">
        {added > 0 && (
          <div className="flex items-center justify-between text-xs">
            <span style={{ color: 'var(--diff-added-accent)' }}>Added</span>
            <span className="font-mono text-[var(--text-secondary)]">{added}</span>
          </div>
        )}
        {removed > 0 && (
          <div className="flex items-center justify-between text-xs">
            <span style={{ color: 'var(--diff-removed-accent)' }}>Removed</span>
            <span className="font-mono text-[var(--text-secondary)]">{removed}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function Endpoint({
  label,
  commit,
  archive,
  repositoryPath,
  back,
}: {
  label: 'Base' | 'Target';
  commit: ApiCommit;
  archive: ReturnType<typeof useWorkspaceCommitChanges>;
  repositoryPath?: string;
  back: string;
}) {
  const title = useMemo(() => {
    const parent = authoringSemanticContent(archive.data?.base);
    return historyTitle(
      commit,
      parent ? structuredChangeIndex(parent, commit.content) : undefined,
      archive.data?.schemaReview
    );
  }, [archive.data, commit]);
  const actorName = useActorName(commitActorIds(commit), commit.project_id);
  const history = getProjectIdHistoryPath(commit.project_id, { repositoryPath, returnTo: back });
  return (
    <section className={styles.endpoint} aria-label={label + ' version'}>
      <div className={styles.line}>
        <strong>{label}</strong>
        <Link
          className={styles.revision}
          href={historyCommitHref(history, commit)}
          prefetch={false}
        >
          {commit.address_number ? '#' + commit.address_number : 'Open commit'}
        </Link>
        <code title={commit.hash}>{shortHash(commit.hash)}</code>
        {commit.branch && !commit.branchUnavailable && (
          <span>
            <GitBranch aria-hidden="true" size={13} />
            {commit.branch}
          </span>
        )}
        <Link
          prefetch={false}
          href={withReturnTo(stateVersionHref(repositoryPath, commit, 'structure'), back)}
        >
          View {label.toLowerCase()} State
        </Link>
      </div>
      <h2 title={commit.message ?? undefined}>{title}</h2>
      <div className={styles.line}>
        <span title={commitByline(commit)}>{commitByline(commit, actorName)}</span>
        <time dateTime={commit.committed_at} title={commit.committed_at}>
          {historyTime(commit.committed_at)}
        </time>
      </div>
    </section>
  );
}

const tabs = [
  { id: 'structure', label: 'Structure' },
  { id: 'tree', label: 'Tree' },
  { id: 'yaml', label: 'YAML' },
  { id: 'graph', label: 'Target graph' },
  { id: 'json', label: 'JSON' },
] as const;

type Comparison = {
  base: ApiCommit;
  target: ApiCommit;
  moves: WorkspaceMove[];
  frame: DiffResponse | null;
  frameError?: string;
};

export function DiffPage(props: DiffPageProps) {
  return (
    <ComparisonView
      key={JSON.stringify([props.projectId, props.baseHash, props.targetHash])}
      {...props}
    />
  );
}

function ComparisonView({ projectId, baseHash, targetHash }: DiffPageProps) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const repositoryPath = getCanonicalRepositoryPath(pathname);
  const repo = repositoryPath ?? getProjectIdRepoPath(projectId);
  const branch = repositoryBranch(pathname, params);
  const historyHref = getProjectIdHistoryPath(projectId, { repositoryPath, branch });
  const returnHref = safeInternalReturnTo(params.get('returnTo'), historyHref);
  const backLabel = comparisonReturnLabel(repo, returnHref);
  const address = buildReturnTo(pathname, params);
  const [choosing, setChoosing] = useState(false);
  const { loadCommit } = useCommitByHash();
  const { loadMoves } = useMovesBetween();
  const { loadDiff } = useTreeDiff();
  const intro = useIntroDemoQueryFlag();
  const { completeIntroDemo } = useIntroDemoCompletion(projectId);
  const [tourOpen, setTourOpen] = useState(false);
  const [data, setData] = useState<Comparison>();
  const baseSchema = useWorkspaceCommitChanges(projectId, data?.base.hash ?? null);
  const targetSchema = useWorkspaceCommitChanges(projectId, data?.target.hash ?? null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const format = useViewPreference({
    key: 't3x.diff.format',
    options: tabs.map((item) => item.id),
    defaultValue: 'structure',
  });
  const layout = useViewPreference({
    key: 't3x.diff.layout',
    options: ['unified', 'split'],
    defaultValue: 'split',
  });
  const unchanged = useViewPreference({
    key: 't3x.diff.identical',
    options: [true, false],
    defaultValue: false,
  });
  const tab =
    tabs.find((item) => item.id === params.get('format'))?.id ??
    (intro ? 'yaml' : params.has('node') ? 'structure' : format.value);
  const unified = (params.get('layout') ?? layout.value) === 'unified';
  const identical = params.has('identical') ? params.get('identical') === '1' : unchanged.value;
  const active = params.get('node');
  const position = useHistoryPosition(
    data
      ? JSON.stringify(
          tab === 'structure'
            ? [projectId, tab, ...[baseHash, targetHash].sort()]
            : [projectId, baseHash, targetHash, tab, unified, identical]
        )
      : null
  );
  const diff = useMemo(
    () => (data ? committedStateDiff(data.base.content, data.target.content, data.moves) : null),
    [data]
  );
  useEffect(() => {
    if (intro) setTourOpen(true);
  }, [intro]);
  useEffect(() => {
    let cancelled = false;
    setError('');
    setData(undefined);
    async function read() {
      const [base, target, moves, frame] = await Promise.all([
        loadCommit(baseHash, projectId),
        loadCommit(targetHash, projectId),
        // Without them, a moved item shows as removed and added.
        loadMoves(projectId, baseHash, targetHash).catch(() => []),
        loadDiff(baseHash, targetHash, projectId)
          .then((value) => ({ value, error: undefined }))
          .catch((cause: unknown) => ({
            value: null,
            error: formatUserFacingError(cause, 'Tree comparison unavailable.'),
          })),
      ]);
      if (cancelled) return;
      if (
        base.hash !== baseHash ||
        target.hash !== targetHash ||
        base.project_id !== projectId ||
        target.project_id !== projectId ||
        (frame.value &&
          (frame.value.base.digest !== baseHash || frame.value.target.digest !== targetHash))
      ) {
        throw new Error('Diff commits do not match the requested project and range.');
      }
      if (base.contentUnavailable || target.contentUnavailable)
        throw new Error(
          'State content is unavailable for ' +
            shortHash(base.contentUnavailable ? baseHash : targetHash) +
            '.'
        );
      setData({ base, target, moves, frame: frame.value, frameError: frame.error });
    }
    void read().catch((cause) => {
      if (!cancelled) setError(formatUserFacingError(cause, 'Failed to load diff.'));
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, baseHash, targetHash, loadDiff, loadCommit, loadMoves, retry]);
  function change(next: Record<string, string | null>, navigate = false) {
    const query = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      if (value === null) query.delete(key);
      else query.set(key, value);
    }
    const href = buildReturnTo(pathname, query);
    if (navigate) router.push(href, { scroll: false });
    else window.history.replaceState(null, '', href);
  }
  const frame = data?.frame?.diff;
  const selectNode = (id: string) =>
    change({
      node: id,
      ...(tab !== 'structure' ? { format: tab } : {}),
      ...(frame?.identical.includes(id) ? { identical: '1' } : {}),
    });
  const Yaml = unified ? DiffYAMLUnifiedView : DiffYAMLSplitView;
  return (
    <div className={styles.page} ref={position} data-diff-view="">
      <header className={styles.header} data-intro-target="diff-header">
        <div className={styles.line}>
          <h1>Compare versions</h1>
          <button
            type="button"
            aria-expanded={choosing}
            onClick={() => setChoosing((value) => !value)}
            className={styles.button}
          >
            <GitCompareArrows size={14} aria-hidden="true" />
            {choosing ? 'Cancel selection' : 'Change versions'}
          </button>
        </div>
        <div className={styles.line}>
          <Link href={repo} prefetch={false}>
            Repository
          </Link>
          {backLabel !== 'Back to History' && (
            <Link href={historyHref} prefetch={false}>
              History
            </Link>
          )}
          <button
            type="button"
            className={styles.button}
            onClick={() => router.replace(returnHref)}
          >
            <ArrowLeft size={14} aria-hidden="true" />
            {backLabel}
          </button>
        </div>
      </header>
      {choosing && (
        <ChangeVersions
          projectId={projectId}
          address={address}
          base={baseHash}
          target={targetHash}
        />
      )}
      {error ? (
        <section className={styles.feedback} role="alert">
          <h2>Comparison unavailable</h2>
          <code>
            {shortHash(baseHash)} → {shortHash(targetHash)}
          </code>
          <p>{error}</p>
          <button className={styles.button} type="button" onClick={() => setRetry((n) => n + 1)}>
            Retry
          </button>
        </section>
      ) : !data || !diff ? (
        <output className={styles.feedback}>
          <Loader2 size={18} aria-hidden="true" /> Loading versions…
        </output>
      ) : (
        <>
          {choosing ? (
            <p className={styles.currentRange}>
              Showing {revisionLabel(data.base)} → {revisionLabel(data.target)} until you apply the
              new comparison.
            </p>
          ) : (
            <div className={styles.range}>
              <Endpoint
                label="Base"
                archive={baseSchema}
                commit={data.base}
                repositoryPath={repositoryPath}
                back={address}
              />
              <div className={styles.direction}>
                <ArrowRight aria-label="to" size={20} />
                <button
                  type="button"
                  onClick={() => change({ base: targetHash, target: baseHash, node: null }, true)}
                  disabled={baseHash === targetHash}
                >
                  <ArrowLeftRight aria-hidden="true" size={15} />
                  Swap
                </button>
              </div>
              <Endpoint
                label="Target"
                archive={targetSchema}
                commit={data.target}
                repositoryPath={repositoryPath}
                back={address}
              />
            </div>
          )}
          <Tabs
            className={styles.panel}
            onValueChange={(value) => {
              const next = value as typeof tab;
              format.select(next);
              change({ format: next });
            }}
            value={tab}
          >
            <div className={styles.tabs} data-intro-target="diff-tabs">
              <TabsList aria-label="Comparison views">
                {tabs.map((item) => (
                  <TabsTrigger key={item.id} value={item.id}>
                    {item.label}
                  </TabsTrigger>
                ))}
              </TabsList>
              <button
                className={styles.openPr}
                data-intro-target="diff-sidebar"
                type="button"
                onClick={() =>
                  router.push(withReturnTo(pullRequestsHref(projectId, pathname), address))
                }
              >
                Open pull requests
              </button>
            </div>
            <TabsContent value={tab}>
              {data.frameError && (
                <p className={styles.warning} role="alert">
                  YAML and JSON unavailable. {data.frameError}{' '}
                  <button type="button" onClick={() => setRetry((n) => n + 1)}>
                    Retry
                  </button>
                </p>
              )}
              {(tab === 'structure' || tab === 'tree') && (
                <section className={styles.structure} aria-label="Net changes">
                  <p>
                    {diff.changes.length === 0 && diff.relations?.length === 0
                      ? 'No net changes to structure or relations. The versions may still have edits in between.'
                      : 'Net changes from base to target.'}
                  </p>
                  <CommittedChanges
                    diff={diff}
                    tree={tab === 'tree'}
                    before={data.base}
                    after={data.target}
                    repositoryPath={repositoryPath}
                    returnTo={address}
                    schema={{
                      before: baseSchema.data?.schemaReview?.draft,
                      after: targetSchema.data?.schemaReview?.draft,
                      loading: baseSchema.loading || targetSchema.loading,
                      error: baseSchema.error || targetSchema.error,
                      retry: () => {
                        if (baseSchema.error) baseSchema.retry();
                        if (targetSchema.error) targetSchema.retry();
                      },
                    }}
                  />
                  <CommitRangeList
                    base={data.base}
                    target={data.target}
                    repositoryPath={repositoryPath}
                    returnTo={address}
                  />
                </section>
              )}
              {tab === 'yaml' && frame && (
                <div className={styles.workbench}>
                  <TreeDiffIndex
                    diff={frame}
                    activeNodeId={active}
                    onSelectNode={selectNode}
                    showIdentical={identical}
                    onToggleIdentical={() => {
                      unchanged.select(!identical);
                      change({ identical: identical ? '0' : '1', node: null });
                    }}
                  />
                  <section className={styles.yaml} aria-label="YAML comparison">
                    <div className={styles.modes}>
                      <SegmentedControl
                        ariaLabel="Layout"
                        itemClassName="min-w-0 px-3"
                        items={[
                          { value: 'split', label: 'Split' },
                          { value: 'unified', label: 'Unified' },
                        ]}
                        onValueChange={(value) => {
                          layout.select(value);
                          change({ layout: value });
                        }}
                        value={unified ? 'unified' : 'split'}
                      />
                    </div>
                    <Yaml
                      diff={frame}
                      sourceContent={data.base.content}
                      targetContent={data.target.content}
                      activeNodeId={active}
                      onSelectNode={selectNode}
                      showIdentical={identical}
                    />
                  </section>
                  <aside data-history-scroll className={styles.stats} aria-label="Tree summary">
                    <DiffStatsBlock diff={frame} />
                    <RelationChangesBlock diff={frame} />
                    <DiffTreeOverview
                      diff={frame}
                      baseContent={data.base.content}
                      targetContent={data.target.content}
                    />
                  </aside>
                </div>
              )}
              {tab === 'graph' && (
                <section aria-label="Target graph">
                  <p className={styles.caption}>Target State · {shortHash(targetHash)}</p>
                  <div className={styles.graph}>
                    <TreeGraphView content={data.target.content} />
                  </div>
                </section>
              )}
              {tab === 'json' && frame && <JsonDocument className={styles.json} value={frame} />}
              <FeatureTourOverlay
                open={tourOpen}
                title="Diff"
                steps={DIFF_TOUR_STEPS}
                onClose={() => setTourOpen(false)}
                onDone={() => void completeIntroDemo()}
              />
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}
