'use client';

import { Tilde as PhTilde } from '@phosphor-icons/react';
import type { MergeSchemaResolution } from '@t3x-dev/api-client';
import { ChevronLeft, ChevronRight, Copy, RotateCw } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChangeValue } from '@/components/changes/ChangeValue';
import { StatusLabel } from '@/components/page/PageLayout';
import { displayName } from '@/domain/changes/changePresentation';
import { formatChangeValue } from '@/domain/diff/structuredStateDiff';
import { shortHash } from '@/domain/format/formatters';
import {
  changesAt,
  nodeCrumbs,
  type PullRequestChange,
  pullRequestChanges,
} from '@/domain/project/pullRequestChanges';
import {
  type ApiPullRequestMergeReview,
  type ApiPullRequestMergeReviewNode,
  type ApiPullRequestMergeReviewSlot,
  changedSlots,
  chooseSideForRemaining,
  formatSlotValue,
  type MergeChoice,
  type MergeChoiceDecision,
  type MergeChoices,
  type MergeRelationEndpoint,
  mergeDecision,
  openConflicts,
  previewMerge,
  savedChoices,
} from '@/domain/project/pullRequestMergeReview';
import { movedSection } from '@/domain/project/pullRequestMoves';
import type { PullRequestReading } from '@/hooks/projects/usePullRequestReading';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { cn } from '@/utils/cn';
import { ChangeDecision } from './ChangeDecision';
import { ChangeStory } from './ChangeStory';
import { DecisionTally } from './DecisionTally';
import { MergeDecisionConflict, PreviousChoices } from './MergeDecisionConflict';
import { MergeSchemaEditor } from './MergeSchemaEditor';
import detailStyles from './ProjectReviewsDetail.module.css';
import styles from './PullRequestMergeReview.module.css';

export interface MergeResolutionProgress {
  total: number;
  unresolved: number;
  /** Content changes that still wait for a decision. */
  open: number;
  /** Where the first of them is. */
  next?: { path: string; field?: string };
  requiresRecheck?: boolean;
  schemaInvalid?: boolean;
  schemaAttention?: boolean;
}

export interface MergeReviewLoadState {
  review: ApiPullRequestMergeReview | null;
  /** The values chosen so far, including those that are not saved yet. */
  choices?: MergeChoices;
  loading: boolean;
  error: string | null;
  requiredAction?: { kind: 'schema_migration'; branch: string } | null;
  /** Left out while nobody can decide: read-only, finishing or being checked. */
  decide?: (changeId: string, choice?: MergeChoice) => void;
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
  repositoryPath?: string;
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
    decisions: MergeChoiceDecision,
    expectedRevision: number
  ) => Promise<number>;
  /** The decision comes once every conflict has an answer and nothing else needs a look. */
  onResolutionChange: (
    decision: MergeChoiceDecision | null,
    progress: MergeResolutionProgress
  ) => void;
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
  repositoryPath,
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
        const restored = savedChoices(loaded);
        revision.current = loaded.decision_revision;
        dirty.current = false;
        setReview(loaded);
        setSchemaResolution(loaded.decisions?.schemaResolution ?? { choices: {}, commands: [] });
        setChoices(restored);
        setSelectedPath(openConflicts(loaded, restored)[0]?.node ?? loaded.nodes[0]?.path ?? null);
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
    (changeId, choice) => commands.current?.decide(changeId, choice),
    []
  );
  const checkResult = useCallback(() => commands.current?.checkResult(), []);
  // Before the page is drawn, or a tick on the Overview would go out and come back.
  useLayoutEffect(() => {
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

  const changes = useMemo(
    () => (review ? pullRequestChanges(review, choices) : []),
    [review, choices]
  );
  const conflicts = changes.filter(({ conflict }) => conflict);
  const open = conflicts.filter(({ decision }) => decision === 'open');
  const merged = useMemo(() => review && previewMerge(review, choices), [review, choices]);
  const decision = useMemo(
    () => review && mergeDecision(review, choices, schemaResolution),
    [review, choices, schemaResolution]
  );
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
  // A pull request that leaves the schema alone does not talk about it.
  const showSchema = Boolean(
    schemaAttention ||
      !schemaInputValid ||
      schema?.changes.length ||
      schema?.conflicts?.length ||
      Object.keys(schemaResolution.choices).length ||
      schemaResolution.commands?.length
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
    open.length === 0;
  const total = conflicts.length + (schema?.conflicts?.length ?? 0);
  const nextPath = open[0]?.path;
  const nextField = open[0]?.field;

  useEffect(() => {
    if (!decision) return;
    const decided = total > 0 && !open.length && !schemaAttention && !needsRecheck;
    onResolutionChange(decided ? decision : null, {
      total,
      open: open.length,
      unresolved:
        open.length + Math.max(pendingSchema.length, schemaAttention || needsRecheck ? 1 : 0),
      ...(nextPath === undefined ? {} : { next: { path: nextPath, field: nextField } }),
      ...(needsRecheck ? { requiresRecheck: true } : {}),
      ...(schemaAttention ? { schemaAttention: true } : {}),
      ...(!schemaInputValid ? { schemaInvalid: true } : {}),
    });
  }, [
    decision,
    total,
    open.length,
    nextPath,
    nextField,
    onResolutionChange,
    pendingSchema.length,
    schemaAttention,
    needsRecheck,
    schemaInputValid,
  ]);

  useEffect(() => {
    if (
      !decision ||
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
            decision,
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
    decision,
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
    setChoices(savedChoices(saved));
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
      !decision ||
      !draftId ||
      readOnly ||
      !schemaInputValid ||
      checking ||
      paused.current ||
      rerunning ||
      open.length ||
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
          decision,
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
      decide: (changeId, choice) => {
        const { [changeId]: _, ...others } = choices;
        updateChoices(choice === undefined ? others : { ...others, [changeId]: choice });
      },
      checkResult: () => void saveAndRecheck(),
    };
  });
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
            <RotateCw aria-hidden="true" className={rerunning ? 'animate-spin' : undefined} />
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
  if (!review || !decision || !merged)
    return <div className={styles.emptyState}>Loading merge review…</div>;
  if (review.nodes.length === 0 && !review.schema_merge) {
    if (review.relations?.length)
      return <MergeRelations relations={review.relations} branches={pullRequest} />;
    return <div className={styles.emptyState}>These commits merge without any field changes.</div>;
  }

  const conflictNodes = review.nodes.filter(({ path }) => conflicts.some((c) => c.path === path));
  const conflictsOnly = preferConflicts && conflictNodes.length > 0;
  const visibleNodes = conflictsOnly ? conflictNodes : review.nodes;
  const unsaved = saveState === 'error' || saveState === 'saving' || !schemaInputValid;
  const selected = visibleNodes.find((node) => node.path === selectedPath) ?? visibleNodes[0];
  const selectedField = lastRead?.path === selected?.path ? lastRead?.field : undefined;
  const slot = selected?.slots.find((item) => item.key === selectedField);
  const here = selected ? changesAt(changes, selected.path, selectedField) : [];
  const showConflict = here.some(({ conflict }) => conflict);
  const selectedLabel = selected
    ? displayPath(selected.path) + (selectedField !== undefined ? `.${selectedField}` : '')
    : '';

  const showChange = (change?: PullRequestChange) => {
    if (!change) return;
    selectNode(change.path, change.field);
    window.requestAnimationFrame?.(() => focusReadingPosition(tableRef.current));
  };
  const goToConflict = (direction: 1 | -1) => {
    const at = conflicts.findIndex((change) => here.includes(change));
    const start = at < 0 && direction < 0 ? 0 : at;
    const next = conflicts[(start + direction + conflicts.length) % conflicts.length];
    showChange(next);
  };

  return (
    <div className={detailStyles.changesLayout}>
      <section className={cn(detailStyles.diffPanel, styles.reviewPanel)}>
        <div className={cn(detailStyles.diffToolbar, styles.toolbar)}>
          <div>
            <DecisionTally changes={changes} />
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
                : open.length
                  ? open.length === 1
                    ? 'For the conflict that is left'
                    : `For the ${open.length} conflicts that are left`
                  : 'All conflicts decided'}
            </span>
            <button
              disabled={locked || open.length === 0}
              onClick={() => updateChoices(chooseSideForRemaining(review, choices, 'target'))}
              type="button"
            >
              Keep {pullRequest.targetBranch}
            </button>
            <button
              disabled={locked || open.length === 0}
              onClick={() => updateChoices(chooseSideForRemaining(review, choices, 'source'))}
              type="button"
            >
              Use changes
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
          {review.schema_merge && showSchema ? (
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
                          locked || !schemaInputValid || open.length > 0 || pendingSchema.length > 0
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
                        ) : open[0] ? (
                          <button
                            type="button"
                            className={detailStyles.textButton}
                            onClick={() => showChange(open[0])}
                          >
                            Resolve remaining content conflicts ({open.length})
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
                  changes={changesAt(changes, node.path)}
                  merged={merged.get(node.path)}
                  key={node.path}
                  node={node}
                  ended={readOnly}
                  onSelect={(field) => selectNode(node.path, field)}
                  position={lastRead?.path === node.path ? lastRead : null}
                  selected={node.path === selected?.path}
                  sourceBranch={pullRequest.sourceBranch}
                  targetBranch={pullRequest.targetBranch}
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
            <div
              className={cn(detailStyles.inspectorBody, here.length > 0 && styles.conflictDetails)}
            >
              <code className={detailStyles.selectedPath}>{selectedLabel}</code>
              {(showConflict || !here.length) && (
                <span
                  className={showConflict ? detailStyles.decisionBadge : detailStyles.changeBadge}
                >
                  <PhTilde aria-hidden="true" />
                  {showConflict
                    ? here.some(({ decision }) => decision === 'open')
                      ? readOnly
                        ? 'No recorded decision'
                        : 'Needs decision'
                      : readOnly
                        ? 'Recorded'
                        : unsaved
                          ? 'Local choice'
                          : 'Decided'
                    : statusLabel(
                        selected.status === 'conflict' ? 'auto' : selected.status,
                        pullRequest.sourceBranch,
                        pullRequest.targetBranch
                      )}
                </span>
              )}
              {here.map((change) => (
                <section className={styles.decision} key={change.id} aria-label={change.name}>
                  {/* The items of one list share the place that is named above. */}
                  {(change.path !== selected.path ||
                    change.field !== selectedField ||
                    here.some(({ crumbs }) => crumbs.length !== change.crumbs.length)) && (
                    <h3>{change.crumbs.slice(-2).join(' › ')}</h3>
                  )}
                  <ChangeValue
                    expanded
                    kind={change.kind}
                    before={change.before}
                    after={change.after}
                  />
                  <ChangeDecision
                    change={change}
                    targetBranch={pullRequest.targetBranch}
                    disabled={locked}
                    onChoose={(choice) => decide(change.id, choice)}
                  />
                  <ChangeStory
                    projectId={projectId}
                    repositoryPath={repositoryPath}
                    review={review}
                    change={change}
                    branches={pullRequest}
                  />
                </section>
              ))}
              {here.length > 0 ? null : slot ? (
                <FieldChange
                  key={selectedLabel}
                  slot={slot}
                  ancestor={review.merge_base_commit_id}
                  source={pullRequest.sourceBranch}
                  target={pullRequest.targetBranch}
                />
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
                    {conflicts.length - open.length} of {conflicts.length} decided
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
  changes,
  merged,
  ended,
  node,
  onSelect,
  selected,
  sourceBranch,
  targetBranch,
}: {
  /** What there is to decide in this section, or in a section around it. */
  changes: PullRequestChange[];
  /** The fields after the merge. Left out when the merge has no such section. */
  merged: ReturnType<ReturnType<typeof previewMerge>['get']>;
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
}) {
  const from = movedSection(changes, node.path);
  const slots = changedSlots(node).map((slot) =>
    from ? { ...slot, target: from.held[slot.key] } : slot
  );
  const isOpen = ({ decision }: PullRequestChange) => decision === 'open';
  const unresolved = changes.some(isOpen);
  const conflict = changes.some((change) => change.conflict);
  const whole = changes.find((change) => change.field === undefined);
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
        <td className={styles.muted} data-side={targetBranch}>
          {from ? from.whole && String(from.move.before) : nodeValue(node.presence.target)}
        </td>
        <td className={styles.muted} data-side={sourceBranch}>
          {nodeValue(node.presence.source)}
        </td>
        <td>
          {unresolved ? (
            ended ? null : (
              <StatusLabel status="Needs decision" />
            )
          ) : whole?.decision === 'kept' ? (
            <span className={styles.statusTag}>Not used</span>
          ) : from ? (
            from.whole && (
              <span className={styles.statusTag}>
                {from.move.kind === 'moved' ? 'Moved' : 'Renamed'}
              </span>
            )
          ) : conflict || node.status !== 'auto' ? (
            <span className={styles.statusTag} data-status={conflict ? 'conflict' : node.status}>
              {conflict
                ? unsaved
                  ? 'Local choice'
                  : 'Decided'
                : statusLabel(node.status, sourceBranch, targetBranch)}
            </span>
          ) : null}
        </td>
      </tr>
      {slots.map((slot) => {
        const own = changesAt(changes, node.path, slot.key);
        const open = own.some(isOpen);
        const value = merged?.[slot.key];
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
              <span className={detailStyles.treeField} data-field>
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
            <ValueCell side={targetBranch} value={slot.target} />
            <ValueCell side={sourceBranch} value={slot.source} />
            <td data-side="After merge">
              {open ? (
                <span className={styles.choosePill}>Choose value</span>
              ) : (
                <span className={styles.mergedCell} data-result={result(slot.target, value)}>
                  {unsaved && own.some((change) => change.conflict) && (
                    <span className={styles.localTag}>Local</span>
                  )}
                  <ValueText value={value} />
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

function ValueCell({ side, value }: { side: string; value: unknown }) {
  return (
    <td data-side={side}>
      <ValueText value={value} />
    </td>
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
