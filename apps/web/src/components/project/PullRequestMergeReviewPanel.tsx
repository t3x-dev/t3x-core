'use client';

import { CheckCircle as PhCheckCircle, Tilde as PhTilde } from '@phosphor-icons/react';
import type { MergeSchemaResolution, MergeWorkspaceDecision } from '@t3x-dev/api-client';
import type { MergeDecision } from '@t3x-dev/core';
import { ChevronLeft, ChevronRight, Copy, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChangeValues } from '@/components/diff/ChangeValues';
import { formatChangeValue } from '@/domain/diff/structuredStateDiff';
import { shortHash } from '@/domain/format/formatters';
import {
  type ApiPullRequestMergeReview,
  type ApiPullRequestMergeReviewNode,
  type ApiPullRequestMergeReviewSlot,
  buildMergeReviewDecision,
  changedSlots,
  choicesFromDecision,
  chooseSideForRemaining,
  chosenSlotValue,
  formatSlotValue,
  isNodeResolved,
  isPresenceConflict,
  type MergeChoices,
  type MergeNodeChoice,
  type MergeRelationEndpoint,
  type MergeSlotChoice,
  summarizeMergeReview,
} from '@/domain/project/pullRequestMergeReview';
import type { PullRequestReading } from '@/hooks/projects/usePullRequestReading';
import { cn } from '@/utils/cn';
import { MergeSchemaEditor } from './MergeSchemaEditor';
import detailStyles from './ProjectReviewsDetail.module.css';
import styles from './PullRequestMergeReview.module.css';

export interface MergeResolutionProgress {
  total: number;
  unresolved: number;
  requiresRecheck?: boolean;
  unresolvedPaths?: readonly string[];
}

export interface MergeReviewLoadState {
  review: ApiPullRequestMergeReview | null;
  loading: boolean;
  error: string | null;
  requiredAction?: { kind: 'schema_migration'; branch: string } | null;
}
export type MergeDecisionSaveState = 'idle' | 'saving' | 'saved' | 'error';

export interface PullRequestMergeReviewPanelProps {
  reading?: PullRequestReading;
  active?: boolean;
  projectId: string;
  pullRequest: {
    number: number;
    mergeDraftId?: string;
    sourceBranch: string;
    targetBranch: string;
    sourceCommitId: string;
    targetBaseCommitId: string;
  };
  fetchMergeReview: (projectId: string, number: number) => Promise<ApiPullRequestMergeReview>;
  saveMergeDecision: (
    projectId: string,
    number: number,
    draftId: string,
    decisions: MergeDecision,
    expectedRevision: number
  ) => Promise<number>;
  onResolutionChange: (decision: MergeDecision | null, progress: MergeResolutionProgress) => void;
  onReviewChange?: (state: MergeReviewLoadState) => void;
  onSaveStateChange?: (state: MergeDecisionSaveState) => void;
  readOnly?: boolean;
  onRerun: () => void;
  rerunning: boolean;
}

function statusLabel(
  status: ApiPullRequestMergeReviewNode['status'],
  sourceBranch: string,
  targetBranch: string
) {
  if (status === 'conflict') return 'Conflict';
  if (status === 'source_only') return `Added in ${sourceBranch}`;
  if (status === 'target_only') return `Only in ${targetBranch}`;
  return 'Auto-merged';
}

function focusReadingPosition(table: HTMLElement | null) {
  const focus = table?.querySelector<HTMLButtonElement>('[data-reading-position]');
  if (!focus) return;
  (focus.closest('tr') ?? focus).scrollIntoView?.({ block: 'nearest' });
  focus.focus({ preventScroll: true });
}

const displayPath = (path: string) => path.replaceAll('/', '.');

export function PullRequestMergeReviewPanel({
  reading,
  active = true,
  projectId,
  pullRequest,
  fetchMergeReview,
  saveMergeDecision,
  onResolutionChange,
  onReviewChange,
  onSaveStateChange,
  readOnly = false,
  onRerun,
  rerunning,
}: PullRequestMergeReviewPanelProps) {
  const [review, setReview] = useState<ApiPullRequestMergeReview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [requiredAction, setRequiredAction] =
    useState<MergeReviewLoadState['requiredAction']>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [choices, setChoices] = useState<MergeChoices>({});
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [conflictsOnly, setConflictsOnly] = useState(false);
  const [copied, setCopied] = useState(false);
  const [saveState, setSaveState] = useState<MergeDecisionSaveState>('idle');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saveAttempt, setSaveAttempt] = useState(0);
  const inspectorRef = useRef<HTMLElement>(null);
  const tableRef = useRef<HTMLElement>(null);
  const editVersion = useRef(0);
  const [schemaResolution, setSchemaResolution] = useState<MergeSchemaResolution>({
    choices: {},
    commands: [],
  });
  const [schemaInputValid, setSchemaInputValid] = useState(true);
  const [localChanges, setLocalChanges] = useState(false);
  const [checking, setChecking] = useState(false);
  const saveTimer = useRef<number | undefined>(undefined);
  const revision = useRef(0);
  const dirty = useRef(false);
  const saving = useRef<Promise<unknown>>(Promise.resolve());

  const lastRead = reading?.position;
  const returning = useRef(true);
  useEffect(() => {
    if (!active) {
      returning.current = true;
      return;
    }
    if (!review || !reading?.ready) return;
    const restore = returning.current;
    returning.current = false;
    if (!lastRead) return;
    setSelectedPath(lastRead.path);
    if (inspectorRef.current) inspectorRef.current.scrollTop = 0;
    if (!restore) return;
    setConflictsOnly(false);
    const frame = window.requestAnimationFrame?.(() => {
      focusReadingPosition(tableRef.current);
    });
    return () => {
      if (frame !== undefined) window.cancelAnimationFrame(frame);
    };
  }, [lastRead, active, review, reading?.ready]);

  const draftId = pullRequest.mergeDraftId;
  useEffect(() => {
    if (!draftId) return;
    let cancelled = false;
    setLoadError(null);
    setRequiredAction(null);
    setReview(null);
    fetchMergeReview(projectId, pullRequest.number)
      .then((loaded) => {
        if (cancelled) return;
        if (
          loaded.draft_id !== draftId ||
          loaded.source_commit_id !== pullRequest.sourceCommitId ||
          loaded.target_commit_id !== pullRequest.targetBaseCommitId
        )
          throw new Error(
            'The comparison does not match the reviewed branch versions. Rerun readiness.'
          );
        const restored = choicesFromDecision(loaded, loaded.decisions);
        revision.current = loaded.decision_revision;
        dirty.current = false;
        setReview(loaded);
        setSchemaResolution(loaded.decisions?.schemaResolution ?? { choices: {}, commands: [] });
        setChoices(restored);
        setSelectedPath(
          loaded.nodes.find(
            (node) => node.status === 'conflict' && !isNodeResolved(node, restored[node.path])
          )?.path ??
            loaded.nodes[0]?.path ??
            null
        );
      })
      .catch((error) => {
        if (!cancelled) {
          const details =
            error && typeof error === 'object' && 'details' in error ? error.details : null;
          const branch =
            details && typeof details === 'object' && 'branch' in details ? details.branch : null;
          setRequiredAction(
            error &&
              typeof error === 'object' &&
              'code' in error &&
              error.code === 'SCHEMA_MIGRATION_REQUIRED' &&
              typeof branch === 'string'
              ? { kind: 'schema_migration', branch }
              : null
          );
          setLoadError(error instanceof Error ? error.message : 'Could not load the merge review.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    draftId,
    fetchMergeReview,
    projectId,
    pullRequest.number,
    pullRequest.sourceCommitId,
    pullRequest.targetBaseCommitId,
    loadAttempt,
  ]);

  useEffect(() => {
    onReviewChange?.({
      review,
      loading: Boolean(draftId && !review && !loadError),
      error: loadError,
      requiredAction,
    });
  }, [draftId, review, loadError, requiredAction, onReviewChange]);
  useEffect(() => {
    onSaveStateChange?.(saveState);
  }, [saveState, onSaveStateChange]);

  const conflicts = useMemo(
    () => review?.nodes.filter((node) => node.status === 'conflict') ?? [],
    [review]
  );
  const outcome = useMemo(() => {
    if (!review) return null;
    const content = buildMergeReviewDecision(review, choices);
    const decision: MergeWorkspaceDecision = {
      ...content.decision,
      ...(review.schema_merge ? { schemaResolution } : {}),
    };
    return { ...content, decision };
  }, [choices, review, schemaResolution]);
  const schemaOpen =
    (review?.schema_merge?.unresolved?.length ?? 0) +
    (review?.schema_merge?.definition_error || review?.schema_merge?.issues?.length ? 1 : 0);
  const needsRecheck = Boolean(review?.schema_merge && (localChanges || !schemaInputValid));

  useEffect(() => {
    if (!outcome) return;
    onResolutionChange(
      conflicts.length > 0 && outcome.unresolved.length === 0 && !schemaOpen && !needsRecheck
        ? outcome.decision
        : null,
      {
        total: Math.max(
          conflicts.length + (review?.schema_merge?.conflicts?.length ?? 0),
          outcome.unresolved.length + schemaOpen,
          needsRecheck ? 1 : 0
        ),
        unresolved: Math.max(outcome.unresolved.length + schemaOpen, needsRecheck ? 1 : 0),
        ...(outcome.unresolved.length ? { unresolvedPaths: outcome.unresolved } : {}),
        ...(needsRecheck ? { requiresRecheck: true } : {}),
      }
    );
  }, [conflicts.length, onResolutionChange, outcome, schemaOpen, needsRecheck, review]);

  useEffect(() => {
    if (!outcome || !draftId || !dirty.current || readOnly || !schemaInputValid || checking) return;
    const version = editVersion.current;
    const timer = window.setTimeout(() => {
      saving.current = saving.current
        .then(() =>
          saveMergeDecision(
            projectId,
            pullRequest.number,
            draftId,
            outcome.decision,
            revision.current
          )
        )
        .then((next) => {
          revision.current = next;
          if (version !== editVersion.current) return;
          dirty.current = false;
          setSaveError(null);
          setSaveState('saved');
        })
        .catch((error) => {
          if (version !== editVersion.current) return;
          setSaveError(
            error instanceof Error ? error.message : 'Could not save the conflict decisions.'
          );
          setSaveState('error');
        });
    }, 400);
    saveTimer.current = timer;
    return () => window.clearTimeout(timer);
  }, [
    projectId,
    pullRequest.number,
    draftId,
    outcome,
    readOnly,
    saveAttempt,
    saveMergeDecision,
    schemaInputValid,
    checking,
  ]);

  const updateChoices = (next: MergeChoices) => {
    if (readOnly) return;
    dirty.current = true;
    editVersion.current += 1;
    setSaveError(null);
    setSaveState('saving');
    setLocalChanges(true);
    setChoices(next);
  };
  const selectNode = (path: string, field?: string) => {
    setSelectedPath(path);
    reading?.select({ path, field });
    if (window.matchMedia?.('(max-width: 1050px)').matches) {
      window.requestAnimationFrame(() => {
        inspectorRef.current?.scrollIntoView({ block: 'start' });
        inspectorRef.current?.focus({ preventScroll: true });
      });
    }
  };
  async function saveAndRecheck() {
    if (!outcome || !draftId || readOnly || !schemaInputValid || checking) return;
    window.clearTimeout(saveTimer.current);
    const version = editVersion.current;
    dirty.current = true;
    setChecking(true);
    setSaveState('saving');
    try {
      await saving.current;
      revision.current = await saveMergeDecision(
        projectId,
        pullRequest.number,
        draftId,
        outcome.decision,
        revision.current
      );
      if (version !== editVersion.current) return;
      dirty.current = false;
      setSaveState('saved');
      setSaveError(null);
      onRerun();
    } catch (error) {
      if (version !== editVersion.current) return;
      setSaveState('error');
      setSaveError(error instanceof Error ? error.message : 'Could not save merge edits.');
    } finally {
      setChecking(false);
    }
  }
  const updateNode = (path: string, update: (current: MergeNodeChoice) => MergeNodeChoice) =>
    updateChoices({ ...choices, [path]: update(choices[path] ?? { slots: {} }) });

  if (!draftId) {
    return (
      <div className={styles.emptyState}>
        <p>The merge has not been prepared for these commits yet.</p>
        {!readOnly ? (
          <button
            className={styles.primaryButton}
            disabled={rerunning}
            onClick={onRerun}
            type="button"
          >
            <RefreshCw aria-hidden="true" className={rerunning ? 'animate-spin' : undefined} />
            {rerunning ? 'Preparing…' : 'Prepare merge'}
          </button>
        ) : null}
      </div>
    );
  }
  if (loadError)
    return (
      <div className={styles.emptyState}>
        <p role="alert">{loadError}</p>
        <button
          className={styles.secondaryButton}
          onClick={() => setLoadAttempt((value) => value + 1)}
          type="button"
        >
          Retry comparison
        </button>
      </div>
    );
  if (!review || !outcome) return <div className={styles.emptyState}>Loading merge review…</div>;
  if (review.nodes.length === 0 && !review.schema_merge) {
    if (review.relations?.length)
      return <MergeRelations relations={review.relations} branches={pullRequest} />;
    return <div className={styles.emptyState}>These commits merge without any field changes.</div>;
  }

  const visibleNodes = conflictsOnly ? conflicts : review.nodes;
  const selected = visibleNodes.find((node) => node.path === selectedPath) ?? visibleNodes[0];
  const unresolved = new Set(outcome.unresolved);
  const selectedField = lastRead?.path === selected?.path ? lastRead?.field : undefined;
  const slot = selected?.slots.find((item) => item.key === selectedField);
  const fieldDetail =
    selected && slot && !slot.conflict && !isPresenceConflict(selected) ? slot : undefined;
  const showConflict = selected?.status === 'conflict' && !fieldDetail;
  const selectedLabel = selected
    ? displayPath(selected.path) + (selectedField !== undefined ? `.${selectedField}` : '')
    : '';
  const conflictIndex = selected ? conflicts.findIndex((node) => node.path === selected.path) : -1;
  const summary = summarizeMergeReview(review);

  const goToConflict = (direction: 1 | -1) => {
    if (conflicts.length === 0) return;
    const start = conflictIndex === -1 ? (direction === 1 ? -1 : 0) : conflictIndex;
    const next = conflicts[(start + direction + conflicts.length) % conflicts.length];
    if (next) {
      selectNode(next.path);
      window.requestAnimationFrame?.(() => focusReadingPosition(tableRef.current));
    }
  };

  return (
    <div className={detailStyles.changesLayout}>
      <section className={cn(detailStyles.diffPanel, styles.reviewPanel)}>
        <div className={cn(detailStyles.diffToolbar, styles.toolbar)}>
          <div>
            <span className={detailStyles.addedCount}>＋ {summary.added} added</span>
            <span className={detailStyles.modifiedCount}>∿ {summary.autoMerged} auto-merged</span>
            <span className={detailStyles.conflictCount}>
              ! {conflicts.length} conflict{conflicts.length === 1 ? '' : 's'}
              {conflicts.length > 0 ? ` · ${unresolved.size} open` : ''}
            </span>
          </div>
          <div className={detailStyles.viewSwitch}>
            <button
              aria-pressed={!conflictsOnly}
              className={!conflictsOnly ? detailStyles.viewActive : undefined}
              onClick={() => setConflictsOnly(false)}
              type="button"
            >
              All
            </button>
            <button
              aria-pressed={conflictsOnly}
              className={conflictsOnly ? detailStyles.viewActive : undefined}
              disabled={conflicts.length === 0}
              onClick={() => setConflictsOnly(true)}
              type="button"
            >
              Conflicts
            </button>
          </div>
        </div>
        {conflicts.length > 0 && !readOnly ? (
          <div className={styles.bulkActions}>
            <span>
              {unresolved.size
                ? `Apply to ${unresolved.size} unresolved object${unresolved.size === 1 ? '' : 's'}`
                : 'All conflicts decided'}
            </span>
            <button
              disabled={unresolved.size === 0}
              onClick={() => updateChoices(chooseSideForRemaining(review, choices, 'target'))}
              type="button"
            >
              Keep {pullRequest.targetBranch}
            </button>
            <button
              disabled={unresolved.size === 0}
              onClick={() => updateChoices(chooseSideForRemaining(review, choices, 'source'))}
              type="button"
            >
              Use {pullRequest.sourceBranch}
            </button>
            <button
              disabled={Object.keys(choices).length === 0}
              onClick={() => updateChoices({})}
              type="button"
            >
              Reset
            </button>
          </div>
        ) : null}
        <section
          aria-label="Changes comparison"
          className={cn(detailStyles.treeWrap, styles.reviewTable)}
          ref={tableRef}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users must be able to focus and scroll this comparison region.
          tabIndex={0}
        >
          {saveError ? (
            <div className={styles.saveError} role="alert">
              <p>{saveError}</p>
              <button
                className={styles.secondaryButton}
                onClick={() => {
                  setSaveError(null);
                  setSaveState('saving');
                  setSaveAttempt((value) => value + 1);
                }}
                type="button"
              >
                Retry saving
              </button>
            </div>
          ) : null}
          {review.relations?.length && !conflictsOnly ? (
            <MergeRelations relations={review.relations} branches={pullRequest} />
          ) : null}
          {review.schema_merge ? (
            <section className={styles.schemaChanges} aria-label="Schema changes">
              <header>
                <strong>Schema changes · {review.schema_merge.changes.length}</strong>
                <code title={review.schema_merge.schema_hash}>
                  {shortHash(review.schema_merge.schema_hash)}
                </code>
              </header>
              <p>Combined Schema · not yet merged</p>
              <ul>
                {review.schema_merge.changes.map((change) => (
                  <li key={change.path} title={change.summary}>
                    <span>
                      {change.kind === 'ADD' ? '+' : change.kind === 'REMOVE' ? '−' : '~'}
                    </span>
                    <code>{change.path}</code>
                  </li>
                ))}
              </ul>
              {!readOnly ? (
                <>
                  <MergeSchemaEditor
                    stale={localChanges}
                    review={review.schema_merge}
                    resolution={schemaResolution}
                    sourceBranch={pullRequest.sourceBranch}
                    targetBranch={pullRequest.targetBranch}
                    onChange={(next, valid) => {
                      dirty.current = true;
                      editVersion.current += 1;
                      setSaveError(null);
                      setSaveState(valid ? 'saving' : 'idle');
                      setLocalChanges(true);
                      setSchemaInputValid(valid);
                      setSchemaResolution(next);
                    }}
                  />
                  <button
                    type="button"
                    className={styles.primaryButton}
                    disabled={
                      checking || rerunning || !schemaInputValid || outcome.unresolved.length > 0
                    }
                    onClick={() => void saveAndRecheck()}
                  >
                    {checking || rerunning ? 'Checking…' : 'Save & recheck Schema and content'}
                  </button>
                </>
              ) : null}
            </section>
          ) : null}
          <table className={detailStyles.tree}>
            <colgroup>
              {reading && <col className={styles.readColumn} />}
              <col className={detailStyles.pathColumn} />
              <col />
              <col />
              <col />
            </colgroup>
            <thead>
              <tr>
                {reading && (
                  <th title="Personal marks for these versions in this tab only">Read</th>
                )}
                <th>Path</th>
                <th>
                  {pullRequest.targetBranch}
                  <code>@ {shortHash(pullRequest.targetBaseCommitId)}</code>
                </th>
                <th>
                  {pullRequest.sourceBranch}
                  <code>@ {shortHash(pullRequest.sourceCommitId)}</code>
                </th>
                <th>Merged result</th>
              </tr>
            </thead>
            <tbody>
              {visibleNodes.map((node) => (
                <MergeNodeRows
                  reading={reading}
                  choice={choices[node.path]}
                  key={node.path}
                  node={node}
                  onSelect={(field) => selectNode(node.path, field)}
                  position={lastRead?.path === node.path ? lastRead : null}
                  selected={node.path === selected?.path}
                  sourceBranch={pullRequest.sourceBranch}
                  targetBranch={pullRequest.targetBranch}
                  unresolved={unresolved.has(node.path)}
                />
              ))}
            </tbody>
          </table>
        </section>
      </section>

      <aside
        aria-label="Change inspector"
        className={detailStyles.inspector}
        ref={inspectorRef}
        tabIndex={-1}
      >
        {selected ? (
          <section className={detailStyles.inspectorCard}>
            <button
              className={styles.backToChanges}
              onClick={() => {
                tableRef.current?.scrollIntoView({ block: 'start' });
                tableRef.current
                  ?.querySelector<HTMLButtonElement>(
                    '[data-reading-position],button[aria-pressed="true"]'
                  )
                  ?.focus({ preventScroll: true });
              }}
              type="button"
            >
              <ChevronLeft aria-hidden="true" />
              Back to changes
            </button>
            {reading && reading.total > 0 ? (
              <div className={styles.progress}>
                <div>
                  <output>
                    {reading.count} of {reading.total} {reading.unit} read
                  </output>
                  <p>This tab · current comparison</p>
                </div>
                <button
                  type="button"
                  disabled={!reading.nextUnread}
                  onClick={() => {
                    const next = reading.nextUnread;
                    if (!next) return;
                    setConflictsOnly(false);
                    selectNode(next.path, next.field);
                    window.requestAnimationFrame?.(() => focusReadingPosition(tableRef.current));
                  }}
                >
                  Next unread <ChevronRight aria-hidden="true" size={14} />
                </button>
              </div>
            ) : null}
            <div className={detailStyles.inspectorHeader}>
              <h2>
                {showConflict
                  ? readOnly
                    ? 'Recorded decision'
                    : 'Resolve conflict'
                  : 'Selected change'}
              </h2>
              <button
                onClick={() => {
                  void navigator.clipboard?.writeText(selectedLabel);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1200);
                }}
                type="button"
              >
                <Copy aria-hidden="true" />
                {copied ? 'Copied' : 'Copy path'}
              </button>
            </div>
            <div className={detailStyles.inspectorBody}>
              <code className={detailStyles.selectedPath}>{selectedLabel}</code>
              <span
                className={showConflict ? detailStyles.decisionBadge : detailStyles.changeBadge}
              >
                <PhTilde aria-hidden="true" />
                {showConflict
                  ? unresolved.has(selected.path)
                    ? readOnly
                      ? 'No recorded decision'
                      : 'Needs decision'
                    : readOnly
                      ? 'Recorded'
                      : 'Decided'
                  : statusLabel(
                      fieldDetail && selected.status === 'conflict' ? 'auto' : selected.status,
                      pullRequest.sourceBranch,
                      pullRequest.targetBranch
                    )}
              </span>
              {fieldDetail ? (
                <FieldChange
                  key={selectedLabel}
                  slot={fieldDetail}
                  ancestor={review.merge_base_commit_id}
                  source={pullRequest.sourceBranch}
                  target={pullRequest.targetBranch}
                />
              ) : selected.status === 'conflict' ? (
                <div>
                  <ConflictEditor
                    choice={choices[selected.path] ?? { slots: {} }}
                    node={selected}
                    readOnly={readOnly}
                    onChange={(update) => updateNode(selected.path, update)}
                    sourceBranch={pullRequest.sourceBranch}
                    targetBranch={pullRequest.targetBranch}
                  />
                </div>
              ) : (
                <AutoMergedFields
                  node={selected}
                  sourceBranch={pullRequest.sourceBranch}
                  targetBranch={pullRequest.targetBranch}
                />
              )}
              {conflicts.length > 0 ? (
                <div className={styles.conflictNav}>
                  <button onClick={() => goToConflict(-1)} type="button">
                    <ChevronLeft aria-hidden="true" />
                    Previous conflict
                  </button>
                  <span>
                    {conflicts.length - unresolved.size} of {conflicts.length} decided
                  </span>
                  <button onClick={() => goToConflict(1)} type="button">
                    Next conflict
                    <ChevronRight aria-hidden="true" />
                  </button>
                </div>
              ) : null}
            </div>
          </section>
        ) : null}
      </aside>
    </div>
  );
}

function RelationEndpoint({ endpoint }: { endpoint: MergeRelationEndpoint }) {
  if (endpoint.status === 'local') return <code>{endpoint.path}</code>;
  return (
    <span>
      <code>
        {endpoint.project_id}/{endpoint.path}
      </code>{' '}
      · {endpoint.status === 'verified' ? 'Verified on main' : <strong>Unverified</strong>}
    </span>
  );
}

function MergeRelations({
  relations,
  branches,
}: {
  branches: Pick<PullRequestMergeReviewPanelProps['pullRequest'], 'sourceBranch' | 'targetBranch'>;
  relations: NonNullable<ApiPullRequestMergeReview['relations']>;
}) {
  const unverified = relations.some(
    (r) => r.from.status === 'unverified' || r.to.status === 'unverified'
  );
  return (
    <section aria-label="Merge relations" className={cn(styles.schemaChanges, styles.relations)}>
      <header>
        <strong>Relations to keep · {relations.length}</strong>
      </header>
      {unverified ? (
        <p>
          Unverified external references will be kept. Check the project and path before merging.
        </p>
      ) : null}
      <ul>
        {relations.map(({ from, to, type, origin }) => (
          <li key={JSON.stringify([from.project_id, from.path, type, to.project_id, to.path])}>
            <code>
              {origin === 'both'
                ? 'Both branches'
                : origin === 'source'
                  ? branches.sourceBranch
                  : branches.targetBranch}
            </code>
            <span>
              <RelationEndpoint endpoint={from} /> → <RelationEndpoint endpoint={to} /> · {type}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function MergeNodeRows({
  reading,
  position,
  choice,
  node,
  onSelect,
  selected,
  sourceBranch,
  targetBranch,
  unresolved,
}: {
  choice: MergeNodeChoice | undefined;
  node: ApiPullRequestMergeReviewNode;
  onSelect: (field?: string) => void;
  position: PullRequestReading['position'];
  reading?: PullRequestReading;
  selected: boolean;
  sourceBranch: string;
  targetBranch: string;
  unresolved: boolean;
}) {
  const slots = changedSlots(node);
  const presence = isPresenceConflict(node);
  const mark = (field?: string) => {
    if (!reading) return null;
    const item = { path: node.path, field };
    return (
      <td className={styles.readCell}>
        {field !== undefined || !slots.length ? (
          <input
            type="checkbox"
            aria-label={`Mark ${displayPath(node.path)}${field === undefined ? '' : '.' + field} as read`}
            checked={reading.isRead(item)}
            onClick={(event) => event.stopPropagation()}
            onChange={() => reading.toggle(item)}
          />
        ) : null}
      </td>
    );
  };
  const nodeValue = (present: boolean) =>
    present ? '' : node.presence.base ? 'node removed' : 'not on this branch';
  return (
    <>
      <tr
        className={cn(
          styles.nodeRow,
          selected && position?.field === undefined && detailStyles.treeSelected,
          unresolved && detailStyles.treeConflict
        )}
        onClick={() => onSelect()}
      >
        {mark()}
        <td>
          <span className={detailStyles.treeField}>
            <span className={detailStyles.typeIcon} data-type="object">
              {'{ }'}
            </span>
            <button
              aria-label={`Inspect ${displayPath(node.path)}`}
              aria-pressed={selected && position?.field === undefined}
              data-reading-position={position && position.field === undefined ? true : undefined}
              className={styles.nodeButton}
              type="button"
            >
              {displayPath(node.path)}
            </button>
          </span>
        </td>
        <td className={styles.muted}>{nodeValue(node.presence.target)}</td>
        <td className={styles.muted}>{nodeValue(node.presence.source)}</td>
        <td>
          <span className={styles.statusTag} data-status={node.status}>
            {node.status === 'conflict' && !unresolved
              ? 'Decided'
              : statusLabel(node.status, sourceBranch, targetBranch)}
          </span>
          {presence && choice?.node ? (
            <span className={styles.muted}>
              {' '}
              · keep {choice.node === 'source' ? sourceBranch : targetBranch}
            </span>
          ) : null}
        </td>
      </tr>
      {slots.map((slot) => {
        const merged = chosenSlotValue(slot, choice?.slots[slot.key]);
        const open = slot.conflict && !merged.resolved && !presence;
        return (
          <tr
            className={cn(
              selected && position?.field === slot.key && detailStyles.treeSelected,
              open && detailStyles.treeConflict
            )}
            key={slot.key}
            onClick={() => onSelect(slot.key)}
          >
            {mark(slot.key)}
            <td>
              <span className={detailStyles.treeField} style={{ paddingLeft: 22 }}>
                <span className={detailStyles.typeIcon} data-type={slotType(slot)}>
                  {slotType(slot) === 'number'
                    ? '123'
                    : slotType(slot) === 'boolean'
                      ? 'T/F'
                      : 'abc'}
                </span>
                <button
                  type="button"
                  className={styles.fieldButton}
                  aria-label={`Inspect ${displayPath(node.path)}.${slot.key}`}
                  aria-pressed={selected && position?.field === slot.key}
                  data-reading-position={position?.field === slot.key ? true : undefined}
                >
                  {slot.key}
                </button>
              </span>
            </td>
            <ValueCell value={slot.target} />
            <ValueCell value={slot.source} />
            <td>
              {open ? (
                <span className={styles.choosePill}>
                  <PhTilde aria-hidden="true" weight="bold" />
                  Choose value
                </span>
              ) : presence ? (
                <span className={styles.muted}>whole node</span>
              ) : (
                <span className={styles.mergedCell}>
                  <PhCheckCircle aria-hidden="true" className={detailStyles.okIcon} weight="fill" />
                  <ValueText value={merged.value} />
                </span>
              )}
            </td>
          </tr>
        );
      })}
    </>
  );
}

function slotType(slot: ApiPullRequestMergeReviewSlot) {
  const value = slot.source ?? slot.target ?? slot.base;
  return typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'boolean' : 'string';
}

function ValueText({ value }: { value: unknown }) {
  const [expanded, setExpanded] = useState(false);
  if (value === undefined) return <span className={styles.muted}>Absent</span>;
  const text = value === '' ? '""' : formatSlotValue(value);
  const long = text.length > 160 || text.split('\n').length > 3;
  const preview = text.split('\n').slice(0, 3).join('\n').slice(0, 160);
  return (
    <span className={styles.valueBlock}>
      <span className={styles.valueText}>{long && !expanded ? `${preview}…` : text}</span>
      {long ? (
        <button
          aria-expanded={expanded}
          className={styles.expandValue}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setExpanded(!expanded);
          }}
          type="button"
        >
          {expanded ? 'Show less' : 'Show full value'}
        </button>
      ) : null}
    </span>
  );
}

function ValueCell({ value }: { value: unknown }) {
  return (
    <td>
      <ValueText value={value} />
    </td>
  );
}

function ConflictEditor({
  choice,
  node,
  readOnly,
  onChange,
  sourceBranch,
  targetBranch,
}: {
  choice: MergeNodeChoice;
  node: ApiPullRequestMergeReviewNode;
  readOnly: boolean;
  onChange: (update: (current: MergeNodeChoice) => MergeNodeChoice) => void;
  sourceBranch: string;
  targetBranch: string;
}) {
  if (isPresenceConflict(node)) {
    const removedBy = node.presence.source ? targetBranch : sourceBranch;
    return (
      <div className={styles.slotDecision}>
        <p className={styles.hint}>
          {removedBy} removed this node while the other branch changed it. Keep one side.
        </p>
        <div className={styles.options} role="radiogroup" aria-label={`Resolve ${node.path}`}>
          {(['target', 'source'] as const).map((side) => (
            <label className={cn(choice.node === side && styles.optionActive)} key={side}>
              <input
                disabled={readOnly}
                checked={choice.node === side}
                name={`node:${node.path}`}
                onChange={() => onChange((current) => ({ ...current, node: side }))}
                type="radio"
              />
              <span>
                {side === 'target' ? `Keep ${targetBranch}` : `Use ${sourceBranch}`}
                <small>
                  {(side === 'target' ? node.presence.target : node.presence.source)
                    ? 'Keep the node with this branch’s values.'
                    : 'Remove the node.'}
                </small>
              </span>
            </label>
          ))}
        </div>
      </div>
    );
  }

  const setSlot = (key: string, next: MergeSlotChoice) =>
    onChange((current) => ({ ...current, slots: { ...current.slots, [key]: next } }));
  const autoSlots = changedSlots(node).filter((slot) => !slot.conflict);
  return (
    <>
      {node.slots
        .filter((slot) => slot.conflict)
        .map((slot) => {
          const current = choice.slots[slot.key];
          return (
            <div className={styles.slotDecision} key={slot.key}>
              <span className={detailStyles.fieldLabel}>{slot.key}</span>
              <div className={styles.baseValue}>
                <span>Common ancestor</span>
                <ValueText value={slot.base} />
              </div>
              <div className={styles.options} role="radiogroup" aria-label={`Resolve ${slot.key}`}>
                <label className={cn(current?.kind === 'target' && styles.optionActive)}>
                  <input
                    disabled={readOnly}
                    aria-label={`Keep ${targetBranch} for ${slot.key}`}
                    checked={current?.kind === 'target'}
                    name={`${node.path}:${slot.key}`}
                    onChange={() => setSlot(slot.key, { kind: 'target' })}
                    type="radio"
                  />
                  <span>
                    Keep {targetBranch}
                    <ValueText value={slot.target} />
                  </span>
                </label>
                <label className={cn(current?.kind === 'source' && styles.optionActive)}>
                  <input
                    disabled={readOnly}
                    aria-label={`Use ${sourceBranch} for ${slot.key}`}
                    checked={current?.kind === 'source'}
                    name={`${node.path}:${slot.key}`}
                    onChange={() => setSlot(slot.key, { kind: 'source' })}
                    type="radio"
                  />
                  <span>
                    Use {sourceBranch}
                    <ValueText value={slot.source} />
                  </span>
                </label>
                <label className={cn(current?.kind === 'custom' && styles.optionActive)}>
                  <input
                    disabled={readOnly}
                    aria-label={`Write a value for ${slot.key}`}
                    checked={current?.kind === 'custom'}
                    name={`${node.path}:${slot.key}`}
                    onChange={() =>
                      setSlot(slot.key, {
                        kind: 'custom',
                        text: formatSlotValue(slot.source ?? slot.target ?? slot.base),
                      })
                    }
                    type="radio"
                  />
                  <span>
                    Write my own
                    {current?.kind === 'custom' ? (
                      <textarea
                        readOnly={readOnly}
                        aria-label={`Custom value for ${slot.key}`}
                        className={styles.customInput}
                        onChange={(event) =>
                          setSlot(slot.key, { kind: 'custom', text: event.target.value })
                        }
                        rows={3}
                        value={current.text}
                      />
                    ) : (
                      <small>Replace both with a new value.</small>
                    )}
                  </span>
                </label>
              </div>
            </div>
          );
        })}
      {autoSlots.length > 0 ? (
        <>
          <h3>Merged automatically in this node</h3>
          <AutoMergedList slots={autoSlots} />
        </>
      ) : null}
    </>
  );
}

function FieldChange({
  slot,
  source,
  target,
  ancestor,
}: {
  slot: ApiPullRequestMergeReviewSlot;
  source: string;
  target: string;
  ancestor: string | null;
}) {
  const format = (value: unknown) => (value === undefined ? undefined : formatChangeValue(value));
  const before = format(slot.target);
  const after = format(slot.merged);
  const base = format(slot.base);
  const incoming = format(slot.source);
  const reason = !ancestor
    ? 'No common ancestor is recorded.'
    : incoming === before
      ? 'Both branches contain the same value.'
      : before === base
        ? `Only ${source} changed this field.`
        : incoming === base
          ? `Only ${target} changed this field.`
          : 'Both branches changed this field.';
  return (
    <div className={styles.fieldDetail}>
      <p>
        {reason} {before === after ? `The result keeps ${target} unchanged here.` : null}
      </p>
      <ChangeValues
        stacked
        before={before}
        after={after}
        beforeNote={target}
        afterNote="Proposed result"
      />
      {ancestor && (
        <details>
          <summary>
            Common ancestor <code title={ancestor}>{shortHash(ancestor)}</code>
          </summary>
          <pre>{base ?? 'Absent'}</pre>
        </details>
      )}
    </div>
  );
}

function AutoMergedFields({
  node,
  sourceBranch,
  targetBranch,
}: {
  node: ApiPullRequestMergeReviewNode;
  sourceBranch: string;
  targetBranch: string;
}) {
  const explanation =
    node.status === 'source_only'
      ? `New in ${sourceBranch}; the merge adds it.`
      : node.status === 'target_only'
        ? `Only in ${targetBranch}; the merge keeps it.`
        : 'Select a field to compare its current and proposed values.';
  return (
    <>
      <p className={styles.hint}>{explanation}</p>
      <AutoMergedList slots={changedSlots(node)} />
    </>
  );
}

function AutoMergedList({ slots }: { slots: ApiPullRequestMergeReviewSlot[] }) {
  return (
    <dl className={styles.autoList}>
      {slots.map((slot) => (
        <div key={slot.key}>
          <dt>{slot.key}</dt>
          <dd>
            <ValueText value={slot.merged} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
