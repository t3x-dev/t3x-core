'use client';

import { Tilde as PhTilde } from '@phosphor-icons/react';
import type { MergeSchemaResolution, MergeWorkspaceDecision } from '@t3x-dev/api-client';
import type { MergeDecision } from '@t3x-dev/core';
import { ChevronLeft, ChevronRight, Copy, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChangeTally } from '@/components/changes/ChangeTally';
import { ChangeValue } from '@/components/changes/ChangeValue';
import { StatusLabel } from '@/components/page/PageLayout';
import { displayName } from '@/domain/changes/changePresentation';
import { formatChangeValue } from '@/domain/diff/structuredStateDiff';
import { shortHash } from '@/domain/format/formatters';
import { nodeCrumbs, pullRequestChanges } from '@/domain/project/pullRequestChanges';
import {
  type ApiPullRequestMergeReview,
  type ApiPullRequestMergeReviewNode,
  type ApiPullRequestMergeReviewSlot,
  buildMergeReviewDecision,
  changedSlots,
  choicesFromDecision,
  chooseSideForRemaining,
  chosenSlotValue,
  decideChange,
  formatSlotValue,
  isLeftOut,
  isNodeResolved,
  isPresenceConflict,
  type MergeChoices,
  type MergeNodeChoice,
  type MergeRelationEndpoint,
  type MergeSlotChoice,
  newItemPath,
} from '@/domain/project/pullRequestMergeReview';
import type { PullRequestReading } from '@/hooks/projects/usePullRequestReading';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { cn } from '@/utils/cn';
import { ChangeDecisionButtons } from './ChangeDecisionButtons';
import { MergeDecisionConflict, PreviousChoices } from './MergeDecisionConflict';
import { MergeSchemaEditor } from './MergeSchemaEditor';
import detailStyles from './ProjectReviewsDetail.module.css';
import styles from './PullRequestMergeReview.module.css';

export interface MergeResolutionProgress {
  total: number;
  unresolved: number;
  requiresRecheck?: boolean;
  incompleteObject?: boolean;
  schemaInvalid?: boolean;
  schemaAttention?: boolean;
  pendingFields?: Readonly<Record<string, string>>;
  unresolvedPaths?: readonly string[];
}

export interface MergeReviewLoadState {
  review: ApiPullRequestMergeReview | null;
  /** The values chosen so far, including those that are not saved yet. */
  choices?: MergeChoices;
  loading: boolean;
  error: string | null;
  requiredAction?: { kind: 'schema_migration'; branch: string } | null;
  /** Left out while nobody can decide: read-only, finishing or being checked. */
  decide?: (change: { path: string; field?: string }, side: 'source' | 'target') => void;
  /** Saves the decisions, then checks the content they produce. */
  checkResult?: () => void;
  /** Why the last decision was not saved. */
  saveError?: string | null;
}
export type MergeDecisionSaveState = 'idle' | 'saving' | 'saved' | 'error';

export interface PullRequestMergeReviewPanelProps {
  reading?: PullRequestReading;
  active?: boolean;
  projectId: string;
  pullRequest: {
    number: number;
    mergeDraftId?: string;
    checkedDecisionRevision?: number;
    status?: string;
    readinessCurrent?: boolean;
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
  onSaveStateChange?: (state: MergeDecisionSaveState, decisionRevision: number) => void;
  finalizing?: boolean;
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
  finalizing = false,
  onRerun,
  rerunning,
}: PullRequestMergeReviewPanelProps) {
  const [review, setReview] = useState<ApiPullRequestMergeReview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [requiredAction, setRequiredAction] =
    useState<MergeReviewLoadState['requiredAction']>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [choices, setChoices] = useState<MergeChoices>({});
  const [conflictReason, setConflictReason] = useState<'revision' | 'moved' | null>(null);
  const paused = useRef(false);
  const [previous, setPrevious] = useState<{
    content: MergeChoices;
    schema: MergeSchemaResolution;
  } | null>(null);
  const recoveryRef = useRef<HTMLDivElement>(null);
  const [editorEpoch, setEditorEpoch] = useState(0);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const {
    value: preferConflicts,
    select: selectConflicts,
    show: setConflictsOnly,
  } = useViewPreference({
    key: 't3x.pr.conflicts',
    scope: { projectId },
    options: [false, true],
    defaultValue: false,
  });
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
  const saveFailed = useCallback((error: unknown, version: number) => {
    const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
    if (
      code === 'DECISION_REVISION_CONFLICT' ||
      code === 'PULL_REQUEST_MERGE_NOT_PREPARED' ||
      code === 'PULL_REQUEST_HEAD_CHANGED'
    ) {
      paused.current = true;
      setConflictReason(code === 'DECISION_REVISION_CONFLICT' ? 'revision' : 'moved');
      setSaveState('error');
      return;
    }
    if (version !== editVersion.current) return;
    setSaveError(error instanceof Error ? error.message : 'Could not save the conflict decisions.');
    setSaveState('error');
  }, []);
  useEffect(() => {
    if (active && (conflictReason || saveError)) {
      recoveryRef.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [conflictReason, saveError, active]);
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
    if (!review.nodes.some((node) => node.path === lastRead.path && node.status === 'conflict'))
      setConflictsOnly(false);
    const frame = window.requestAnimationFrame?.(() => {
      focusReadingPosition(tableRef.current);
    });
    return () => {
      if (frame !== undefined) window.cancelAnimationFrame(frame);
    };
  }, [lastRead, active, review, reading?.ready, setConflictsOnly]);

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

  const locked = readOnly || finalizing || checking || rerunning || Boolean(conflictReason);
  // The Overview decides through this session, so both tabs share one saved revision.
  const commands = useRef<Required<Pick<MergeReviewLoadState, 'decide' | 'checkResult'>>>(null);
  const decide = useCallback<NonNullable<MergeReviewLoadState['decide']>>(
    (change, side) => commands.current?.decide(change, side),
    []
  );
  const checkResult = useCallback(() => commands.current?.checkResult(), []);
  useEffect(() => {
    onReviewChange?.({
      ...(review && !locked ? { decide, checkResult } : {}),
      review,
      choices,
      loading: Boolean(draftId && !review && !loadError),
      error: loadError,
      saveError,
      requiredAction,
    });
  }, [
    draftId,
    review,
    choices,
    loadError,
    saveError,
    requiredAction,
    locked,
    decide,
    checkResult,
    onReviewChange,
  ]);
  useEffect(() => {
    onSaveStateChange?.(saveState, revision.current);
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
  const schema = review?.schema_merge;
  const pendingSchema = [
    ...new Set([
      ...(schema?.unresolved ?? []),
      ...(schema?.conflicts ?? []).map((field) => field.path),
    ]),
  ].filter((path) => !Object.hasOwn(schemaResolution.choices, path));
  const schemaAttention = Boolean(
    schema?.definition_error || schema?.issues?.length || pendingSchema.length
  );
  const checkedRevision = pullRequest.checkedDecisionRevision;
  const savedAfterCheck =
    checkedRevision !== undefined && checkedRevision !== review?.decision_revision;
  const needsRecheck = Boolean(
    schema && !readOnly && (localChanges || !schemaInputValid || savedAfterCheck)
  );
  const schemaChecked =
    !needsRecheck &&
    !schemaAttention &&
    checkedRevision !== undefined &&
    checkedRevision === review?.decision_revision &&
    pullRequest.status === 'ready' &&
    pullRequest.readinessCurrent === true &&
    outcome?.unresolved.length === 0;
  const incompleteObject = conflicts.some(
    (node) =>
      !isNodeResolved(node, choices[node.path]) &&
      Object.keys(choices[node.path]?.slots ?? {}).length > 0
  );

  useEffect(() => {
    if (!outcome) return;
    const pendingFields = Object.fromEntries(
      conflicts.flatMap((node) => {
        const slot = node.slots.find(
          (field) => field.conflict && !choices[node.path]?.slots[field.key]
        );
        return slot && outcome.unresolved.includes(node.path) && !isPresenceConflict(node)
          ? [[node.path, slot.key]]
          : [];
      })
    );
    onResolutionChange(
      conflicts.length > 0 && outcome.unresolved.length === 0 && !schemaAttention && !needsRecheck
        ? outcome.decision
        : null,
      {
        total: conflicts.length + (schema?.conflicts?.length ?? 0),
        unresolved:
          outcome.unresolved.length +
          Math.max(pendingSchema.length, schemaAttention || needsRecheck ? 1 : 0),
        ...(outcome.unresolved.length
          ? { unresolvedPaths: outcome.unresolved, pendingFields }
          : {}),
        ...(needsRecheck ? { requiresRecheck: true } : {}),
        ...(schemaAttention ? { schemaAttention: true } : {}),
        ...(!schemaInputValid ? { schemaInvalid: true } : {}),
        ...(incompleteObject ? { incompleteObject: true } : {}),
      }
    );
  }, [
    conflicts,
    choices,
    onResolutionChange,
    outcome,
    schema,
    pendingSchema.length,
    schemaAttention,
    needsRecheck,
    schemaInputValid,
    incompleteObject,
  ]);

  useEffect(() => {
    if (
      !outcome ||
      !draftId ||
      !dirty.current ||
      readOnly ||
      !schemaInputValid ||
      checking ||
      saveError ||
      conflictReason
    )
      return;
    const version = editVersion.current;
    const timer = window.setTimeout(() => {
      saving.current = saving.current.then(async () => {
        if (paused.current || version !== editVersion.current) return;
        try {
          revision.current = await saveMergeDecision(
            projectId,
            pullRequest.number,
            draftId,
            outcome.decision,
            revision.current
          );
          if (version !== editVersion.current) return;
          dirty.current = false;
          setSaveError(null);
          setSaveState('saved');
        } catch (error) {
          saveFailed(error, version);
        }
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
    saveError,
    conflictReason,
    saveFailed,
  ]);

  function adoptSaved(saved: ApiPullRequestMergeReview) {
    // Loading the peer revision is a read. A new edit is required before any write.
    window.clearTimeout(saveTimer.current);
    editVersion.current += 1;
    dirty.current = false;
    paused.current = false;
    setPrevious({ content: choices, schema: schemaResolution });
    revision.current = saved.decision_revision;
    setReview(saved);
    setChoices(choicesFromDecision(saved, saved.decisions));
    setSchemaResolution(saved.decisions?.schemaResolution ?? { choices: {}, commands: [] });
    setEditorEpoch((value) => value + 1);
    setSchemaInputValid(true);
    setLocalChanges(false);
    setConflictReason(null);
    setSaveError(null);
    setSaveState('idle');
  }

  const updateChoices = (next: MergeChoices) => {
    if (readOnly || paused.current || checking || rerunning) return;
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
    if (
      !outcome ||
      !draftId ||
      readOnly ||
      !schemaInputValid ||
      checking ||
      paused.current ||
      rerunning ||
      outcome.unresolved.length ||
      pendingSchema.length
    )
      return;
    window.clearTimeout(saveTimer.current);
    const version = editVersion.current;
    const alreadySaved = saveState === 'saved';
    setChecking(true);
    setSaveState('saving');
    try {
      await saving.current;
      if (paused.current || version !== editVersion.current) return;
      if ((!alreadySaved && dirty.current) || saveState === 'idle')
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
      saveFailed(error, version);
    } finally {
      setChecking(false);
    }
  }
  useEffect(() => {
    commands.current = {
      decide: (change, side) => {
        if (review) updateChoices(decideChange(review, choices, change, side));
      },
      checkResult: () => void saveAndRecheck(),
    };
  });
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

  const conflictsOnly = preferConflicts && conflicts.length > 0;
  const visibleNodes = conflictsOnly ? conflicts : review.nodes;
  const unsaved = saveState === 'error' || saveState === 'saving' || !schemaInputValid;
  const selected = visibleNodes.find((node) => node.path === selectedPath) ?? visibleNodes[0];
  const unresolved = new Set(outcome.unresolved);
  const selectedField = lastRead?.path === selected?.path ? lastRead?.field : undefined;
  const slot = selected?.slots.find((item) => item.key === selectedField);
  const fieldDetail =
    selected && slot && !slot.conflict && !isPresenceConflict(selected) ? slot : undefined;
  const showConflict = selected?.status === 'conflict' && !fieldDetail;
  const newItem =
    selected?.status === 'source_only' ? newItemPath(review, selected.path) : undefined;
  const selectedLabel = selected
    ? displayPath(selected.path) + (selectedField !== undefined ? `.${selectedField}` : '')
    : '';
  const conflictIndex = selected ? conflicts.findIndex((node) => node.path === selected.path) : -1;
  const rows = pullRequestChanges(review, choices);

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
            <ChangeTally rows={rows}>
              {conflicts.length > 0 && (
                <span className={styles.conflictCount}>
                  {conflicts.length} conflict{conflicts.length === 1 ? '' : 's'}
                  {unresolved.size === 0
                    ? ', all decided'
                    : readOnly
                      ? ''
                      : `, ${unresolved.size} to decide`}
                </span>
              )}
            </ChangeTally>
          </div>
          <div className={detailStyles.viewSwitch}>
            <button
              aria-pressed={!conflictsOnly}
              className={!conflictsOnly ? detailStyles.viewActive : undefined}
              onClick={() => selectConflicts(false)}
              type="button"
            >
              All
            </button>
            <button
              aria-pressed={conflictsOnly}
              className={conflictsOnly ? detailStyles.viewActive : undefined}
              disabled={conflicts.length === 0}
              onClick={() => selectConflicts(true)}
              type="button"
            >
              Conflicts
            </button>
          </div>
        </div>
        {conflicts.length > 0 && !readOnly ? (
          <div className={styles.bulkActions}>
            <span>
              {saveState === 'error'
                ? 'Local choices · not saved'
                : unresolved.size
                  ? `Apply to ${unresolved.size} unresolved object${unresolved.size === 1 ? '' : 's'}`
                  : 'All conflicts decided'}
            </span>
            <button
              disabled={locked || unresolved.size === 0}
              onClick={() => updateChoices(chooseSideForRemaining(review, choices, 'target'))}
              type="button"
            >
              Keep {pullRequest.targetBranch}
            </button>
            <button
              disabled={locked || unresolved.size === 0}
              onClick={() => updateChoices(chooseSideForRemaining(review, choices, 'source'))}
              type="button"
            >
              Approve all
            </button>
            <button
              disabled={locked || Object.keys(choices).length === 0}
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
          {conflictReason && (
            <div ref={recoveryRef}>
              <MergeDecisionConflict
                review={review}
                local={{ content: choices, schema: schemaResolution }}
                moved={conflictReason === 'moved'}
                fetchLatest={() => fetchMergeReview(projectId, pullRequest.number)}
                onAdopt={adoptSaved}
              />
            </div>
          )}
          {previous && <PreviousChoices review={review} local={previous} />}
          {saveError ? (
            <div className={styles.saveError} ref={recoveryRef} role="alert">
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
                  <fieldset className={styles.schemaFields} disabled={locked}>
                    <MergeSchemaEditor
                      key={editorEpoch}
                      stale={localChanges}
                      checked={schemaChecked}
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
                  </fieldset>
                  {!schemaChecked && (
                    <div className={styles.schemaSubmit}>
                      <button
                        type="button"
                        className={styles.primaryButton}
                        disabled={
                          locked ||
                          !schemaInputValid ||
                          outcome.unresolved.length > 0 ||
                          pendingSchema.length > 0
                        }
                        onClick={() => void saveAndRecheck()}
                      >
                        {checking || rerunning ? 'Checking…' : 'Save & recheck Schema and content'}
                      </button>
                      <span>
                        {!schemaInputValid ? (
                          'Fix the invalid values to save.'
                        ) : pendingSchema.length ? (
                          `Choose ${pendingSchema.length} remaining Schema value${pendingSchema.length === 1 ? '' : 's'}.`
                        ) : outcome.unresolved.length ? (
                          <button
                            type="button"
                            className={detailStyles.textButton}
                            onClick={() => {
                              const first = outcome.unresolved[0];
                              if (first) {
                                const node = conflicts.find((item) => item.path === first);
                                const field = node?.slots.find(
                                  (item) => item.conflict && !choices[first]?.slots[item.key]
                                );
                                selectNode(first, field?.key);
                                window.requestAnimationFrame?.(() =>
                                  focusReadingPosition(tableRef.current)
                                );
                              }
                            }}
                          >
                            Resolve remaining content conflicts ({outcome.unresolved.length})
                          </button>
                        ) : saveState === 'saved' && !checking && !rerunning ? (
                          'Saved to this draft · recheck pending'
                        ) : null}
                      </span>
                    </div>
                  )}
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
                <th>Place</th>
                <th>
                  <span title={pullRequest.targetBaseCommitId}>{pullRequest.targetBranch}</span>
                </th>
                <th>
                  <span title={pullRequest.sourceCommitId}>{pullRequest.sourceBranch}</span>
                </th>
                <th>After merge</th>
              </tr>
            </thead>
            <tbody>
              {visibleNodes.map((node) => (
                <MergeNodeRows
                  reading={reading}
                  unsaved={unsaved}
                  choice={choices[node.path]}
                  leftOut={node.status === 'source_only' && isLeftOut(node.path, choices)}
                  key={node.path}
                  node={node}
                  ended={readOnly}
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
            <div className={cn(detailStyles.inspectorBody, showConflict && styles.conflictDetails)}>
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
                      : unsaved
                        ? 'Local choice'
                        : 'Decided'
                  : selected.status === 'source_only' && isLeftOut(selected.path, choices)
                    ? 'Left out'
                    : statusLabel(
                        fieldDetail && selected.status === 'conflict' ? 'auto' : selected.status,
                        pullRequest.sourceBranch,
                        pullRequest.targetBranch
                      )}
              </span>
              {newItem && !readOnly && (
                <ChangeDecisionButtons
                  name={displayPath(newItem)}
                  refuse="Leave out"
                  decision={isLeftOut(newItem, choices) ? 'kept' : 'approved'}
                  disabled={locked}
                  onDecide={(side) => decide({ path: newItem }, side)}
                />
              )}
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
                    selectedField={selectedField}
                    choice={choices[selected.path] ?? { slots: {} }}
                    node={selected}
                    readOnly={locked}
                    onChange={(update, field) => {
                      if (selected.path !== lastRead?.path || field !== lastRead.field) {
                        reading?.select({ path: selected.path, field });
                      }
                      updateNode(selected.path, update);
                    }}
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
  unsaved,
  reading,
  position,
  choice,
  ended,
  node,
  onSelect,
  selected,
  sourceBranch,
  targetBranch,
  unresolved,
  leftOut,
}: {
  choice: MergeNodeChoice | undefined;
  /** A new item that the merge will not add. */
  leftOut: boolean;
  /** Nobody can decide any more, or this reader cannot. */
  ended: boolean;
  node: ApiPullRequestMergeReviewNode;
  onSelect: (field?: string) => void;
  position: PullRequestReading['position'];
  unsaved: boolean;
  reading?: PullRequestReading;
  selected: boolean;
  sourceBranch: string;
  targetBranch: string;
  unresolved: boolean;
}) {
  const slots = changedSlots(node);
  const localOnly = node.status === 'conflict' && (unsaved || unresolved);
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
            <button
              aria-label={`Inspect ${displayPath(node.path)}`}
              aria-pressed={selected && position?.field === undefined}
              data-reading-position={position && position.field === undefined ? true : undefined}
              className={styles.nodeButton}
              title={displayPath(node.path)}
              type="button"
            >
              {nodeCrumbs(node).join(' › ')}
            </button>
          </span>
        </td>
        <td className={styles.muted}>{nodeValue(node.presence.target)}</td>
        <td className={styles.muted}>{nodeValue(node.presence.source)}</td>
        <td>
          {node.status === 'conflict' && unresolved ? (
            ended ? null : (
              <StatusLabel status="Needs decision" />
            )
          ) : node.status === 'auto' ? null : (
            <span className={styles.statusTag} data-status={node.status}>
              {node.status === 'conflict'
                ? unsaved
                  ? 'Local choice'
                  : 'Decided'
                : leftOut
                  ? 'Left out'
                  : statusLabel(node.status, sourceBranch, targetBranch)}
            </span>
          )}
          {presence && choice?.node ? (
            <span className={styles.muted}>
              {' '}
              · keep {choice.node === 'source' ? sourceBranch : targetBranch}
            </span>
          ) : null}
        </td>
      </tr>
      {slots.map((slot) => {
        const merged = leftOut
          ? { resolved: true, value: undefined }
          : chosenSlotValue(slot, choice?.slots[slot.key]);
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
                <button
                  type="button"
                  className={styles.fieldButton}
                  aria-label={`Inspect ${displayPath(node.path)}.${slot.key}`}
                  aria-pressed={selected && position?.field === slot.key}
                  data-reading-position={position?.field === slot.key ? true : undefined}
                >
                  {displayName(slot.key)}
                </button>
              </span>
            </td>
            <ValueCell value={slot.target} />
            <ValueCell value={slot.source} />
            <td>
              {open ? (
                <span className={styles.choosePill}>Choose value</span>
              ) : presence ? (
                <span className={styles.muted}>whole node</span>
              ) : (
                <span className={styles.mergedCell} data-result={result(slot.target, merged.value)}>
                  {slot.conflict && localOnly && <span className={styles.localTag}>Local</span>}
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

/** A list reads as lines, not as stored text. */
function shownValue(value: unknown) {
  return Array.isArray(value) && value.length && value.every((item) => typeof item !== 'object')
    ? value.map((item) => `• ${item}`).join('\n')
    : formatSlotValue(value);
}

/** What the merge does to the value on the target branch. */
function result(before: unknown, after: unknown) {
  if (JSON.stringify(before) === JSON.stringify(after)) return undefined;
  return after === undefined ? 'removed' : 'changed';
}

function ValueText({ value }: { value: unknown }) {
  const [expanded, setExpanded] = useState(false);
  if (value === undefined) return <span className={styles.muted}>Absent</span>;
  const text = value === '' ? '""' : shownValue(value);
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
  selectedField,
  choice,
  node,
  readOnly,
  onChange,
  sourceBranch,
  targetBranch,
}: {
  selectedField?: string;
  choice: MergeNodeChoice;
  node: ApiPullRequestMergeReviewNode;
  readOnly: boolean;
  onChange: (update: (current: MergeNodeChoice) => MergeNodeChoice, field?: string) => void;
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
                {side === 'target' ? `Keep ${targetBranch}` : 'Approve'}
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
    onChange((current) => ({ ...current, slots: { ...current.slots, [key]: next } }), key);
  const autoSlots = changedSlots(node).filter((slot) => !slot.conflict);
  const fields = node.slots
    .filter((slot) => slot.conflict)
    .sort((a, b) => Number(b.key === selectedField) - Number(a.key === selectedField));
  return (
    <>
      {fields.map((slot) => {
        const current = choice.slots[slot.key];
        const proposed = chosenSlotValue(slot, current);
        return (
          <div className={styles.slotDecision} key={slot.key}>
            {selectedField !== slot.key && (
              <span className={detailStyles.fieldLabel}>{slot.key}</span>
            )}
            <div className={styles.baseValue}>
              <span>Common ancestor</span>
              <ValueText value={slot.base} />
            </div>
            <div className={styles.options} role="radiogroup" aria-label={`Resolve ${slot.key}`}>
              {(['target', 'source'] as const).map((side) => {
                const caption = side === 'target' ? `Keep ${targetBranch}` : 'Approve';
                return (
                  <div
                    className={cn(styles.sideOption, current?.kind === side && styles.optionActive)}
                    key={side}
                  >
                    <label>
                      <input
                        type="radio"
                        name={JSON.stringify([node.path, slot.key])}
                        aria-label={
                          side === 'target' ? `${caption} for ${slot.key}` : `Approve ${slot.key}`
                        }
                        disabled={readOnly}
                        checked={current?.kind === side}
                        onChange={() => setSlot(slot.key, { kind: side })}
                      />
                      {caption}
                    </label>
                    <ValueText value={slot[side]} />
                  </div>
                );
              })}
              <div
                className={cn(
                  styles.customOption,
                  current?.kind === 'custom' && styles.optionActive
                )}
              >
                <label>
                  <input
                    disabled={readOnly}
                    aria-label={`Write a value for ${slot.key}`}
                    checked={current?.kind === 'custom'}
                    name={JSON.stringify([node.path, slot.key])}
                    onChange={(event) => {
                      const option = event.currentTarget.closest('label')?.parentElement;
                      const start =
                        slot.source !== undefined
                          ? slot.source
                          : slot.target !== undefined
                            ? slot.target
                            : slot.base;
                      setSlot(slot.key, { kind: 'custom', text: formatSlotValue(start) });
                      window.requestAnimationFrame?.(() => {
                        const editor = option?.querySelector('textarea');
                        editor?.focus({ preventScroll: true });
                        editor?.scrollIntoView?.({ block: 'nearest' });
                      });
                    }}
                    type="radio"
                  />
                  Write my own
                </label>
                {current?.kind === 'custom' && (
                  <textarea
                    readOnly={readOnly}
                    aria-label={`Custom value for ${slot.key}`}
                    className={styles.customInput}
                    onChange={(event) =>
                      setSlot(slot.key, { kind: 'custom', text: event.target.value })
                    }
                    rows={2}
                    value={current.text}
                  />
                )}
              </div>
            </div>
            <div className={styles.proposed}>
              <strong>Proposed value</strong>
              {proposed.resolved ? (
                <ValueText value={proposed.value} />
              ) : (
                <span>Choose a value</span>
              )}
            </div>
          </div>
        );
      })}
      {autoSlots.length > 0 ? (
        <details className={styles.autoFields}>
          <summary>Automatic fields ({autoSlots.length})</summary>
          <AutoMergedList slots={autoSlots} />
        </details>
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
      {before === after ? (
        <pre>{after ?? 'Absent'}</pre>
      ) : (
        <>
          <p>{target} → proposed result</p>
          <ChangeValue
            expanded
            kind={
              slot.target === undefined ? 'added' : slot.merged === undefined ? 'removed' : 'edited'
            }
            before={slot.target}
            after={slot.merged}
          />
        </>
      )}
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
