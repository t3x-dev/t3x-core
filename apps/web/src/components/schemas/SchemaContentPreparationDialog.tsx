'use client';

import {
  SchemaPreparationInputSchema,
  type SchemaPreparationPreview,
  type SchemaPreparationTarget,
} from '@t3x-dev/api-client';
import type { YValue } from '@t3x-dev/yops';
import { canonicalJson } from '@t3x-dev/yops/canonical';
import {
  ChevronRight,
  CircleAlert,
  CircleCheck,
  GitCompareArrows,
  LoaderCircle,
  TriangleAlert,
} from 'lucide-react';
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  assertSchemaPreparationDraft,
  schemaPreparationKeepsContent,
} from '@/domain/schemas/schemaWorkflowStatus';
import { draftPathSegment, walkDraftStructure } from '@/domain/workspaces/draftStructure';
import {
  type PreparedSchemaDraft,
  type SchemaPreparationAttempt,
  useSchemaContentPreparation,
} from '@/hooks/schemas/useSchemaContentPreparation';
import { SchemaDefinitionChanges } from './SchemaDefinitionChanges';
import {
  newPreparationChange,
  type PreparationChange,
  PreparationChangeForm,
  PreparationValueEditor,
  PreparationValueTree,
  preparationCommands,
  readablePreparationPath,
} from './SchemaPreparationFields';
import { SettleValues } from './SettleValues';
import { requiredContentChange } from './schemaPreparationSuggestions';
import { settledDecisions, settleId, type ValueToSettle, valuesToSettle } from './valuesToSettle';

const stepClass =
  'space-y-3 rounded-[var(--radius-md)] border border-[var(--stroke-divider)] bg-[var(--surface-card)] p-4';
const stepTitleClass = 'text-sm font-semibold text-[var(--text-primary)]';
const panelClass = 'rounded-lg border border-[var(--stroke-divider)] p-4';
const detailsClass = 'group rounded-lg border border-[var(--stroke-divider)] px-4 py-3 text-xs';
const summaryClass =
  'flex cursor-pointer list-none select-none items-center gap-2 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] [&::-webkit-details-marker]:hidden';
const chevronClass = 'size-3.5 shrink-0 transition-transform group-open:rotate-90';

/** Shared Studio/Workspace preparation surface. A preview belongs to one exact form and revision. */
export type SchemaTargetInfo = {
  branch: string;
  priorHash?: string | null;
  priorDefinition?: Record<string, unknown> | null;
};

const nextWords = {
  review: {
    button: 'Continue to review',
    effect: 'Nothing is committed yet.',
    applied: (revision: number) => `Schema applied to draft r${revision}`,
    waiting: 'Opening Review…',
    retry: 'Retry review',
    failed: 'Could not open Review.',
  },
  commit: {
    button: 'Save',
    effect: 'The schema and these values become one commit.',
    applied: () => 'Your changes are in your draft',
    waiting: 'Saving…',
    retry: 'Try again',
    failed: 'It is not a commit yet.',
  },
};

export function SchemaContentPreparationDialog({
  projectId,
  workspaceId,
  revision,
  inspectedDraft,
  initialAttempt,
  initialSaved,
  initialError,
  targetInfo,
  superseded = false,
  target,
  open,
  onOpenChange,
  onPrepared,
  next,
  embedded = false,
}: {
  projectId: string;
  workspaceId: string;
  revision: number;
  inspectedDraft?: { compositionRevision: number; refHead: string | null };
  target: SchemaPreparationTarget;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPrepared: (saved: PreparedSchemaDraft) => void | Promise<void>;
  initialAttempt?: SchemaPreparationAttempt;
  initialSaved?: PreparedSchemaDraft;
  initialError?: string;
  targetInfo?: SchemaTargetInfo;
  superseded?: boolean;
  /** What follows once the draft fits the schema. Without it, the draft is all that is saved. */
  next?: 'review' | 'commit';
  embedded?: boolean;
}) {
  const scope = JSON.stringify([projectId, workspaceId, revision, target, open]);
  const pathsId = useId();
  const headingId = useId();
  const preparation = useSchemaContentPreparation(projectId, workspaceId);
  const epoch = useRef(0);
  const saving = useRef(false);
  const [changes, setChanges] = useState<PreparationChange[]>([]);
  const [requirements, setRequirements] = useState<
    Record<string, SchemaPreparationPreview['issues'][number]>
  >({});
  const [settled, setSettled] = useState<Record<string, ValueToSettle>>({});
  const [stale, setStale] = useState(false);
  const [confirmedChanges, setConfirmedChanges] = useState<string[]>([]);
  const [context, setContext] = useState<SchemaPreparationPreview>();
  const [review, setReview] = useState<SchemaPreparationAttempt>();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<PreparedSchemaDraft>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    const token = ++epoch.current;
    setChanges([]);
    setRequirements({});
    setSettled({});
    setStale(false);
    setConfirmedChanges([]);
    setContext(initialAttempt?.data);
    setReview(initialAttempt);
    setSaved(initialSaved);
    setError(initialError);
    if (!open || initialAttempt) {
      setBusy(false);
      return () => {
        ++epoch.current;
      };
    }
    setBusy(true);
    const [_project, _workspace, ifRevision, selection] = JSON.parse(scope) as [
      string,
      string,
      number,
      SchemaPreparationTarget,
      boolean,
    ];
    void preparation
      .preview({
        target: selection,
        ifRevision,
        commands: [],
        confirmedChanges: [],
      })
      .then((data) => {
        assertSchemaPreparationDraft(data, ifRevision, inspectedDraft);
        return data;
      })
      .then(
        (data) => {
          if (epoch.current === token) {
            setContext(data);
            setReview({
              data,
              input: { target: selection, ifRevision, commands: [], confirmedChanges: [] },
              requestId: `schema-preparation:${crypto.randomUUID()}`,
            });
          }
        },
        (cause) => {
          if (epoch.current === token)
            setError(cause instanceof Error ? cause.message : 'Preparation unavailable.');
        }
      )
      .finally(() => {
        if (epoch.current === token) setBusy(false);
      });
    return () => {
      ++epoch.current;
    };
  }, [
    scope,
    open,
    preparation.preview,
    inspectedDraft,
    initialAttempt,
    initialError,
    initialSaved,
  ]);

  useEffect(() => {
    if (!open) return;
    const invalidate = () => {
      if (saving.current || saved) return;
      ++epoch.current;
      setReview(undefined);
      setStale(true);
      setBusy(false);
      // With only rows, the next Save checks everything again by itself.
      if (!simpleNow.current)
        setError('Workspace or source authority may have changed. Preview the migration again.');
    };
    window.addEventListener('focus', invalidate);
    return () => window.removeEventListener('focus', invalidate);
  }, [open, saved]);

  function changeCommands(value: PreparationChange[]) {
    ++epoch.current;
    setChanges(value);
    setStale(true);
    setReview(undefined);
    setBusy(false);
    setError(undefined);
  }
  const words = next && nextWords[next];
  const { rows: waiting, rest } = useMemo(
    () => (context ? valuesToSettle(context, settled) : { rows: [], rest: [] }),
    [context, settled]
  );
  // By name, so a row stays where it is while a person writes in it.
  const rows = [
    ...new Map([...Object.values(settled), ...waiting].map((row) => [row.path, row])).values(),
  ].sort((a, b) => a.path.localeCompare(b.path));
  const rowIds = new Set(rows.map(({ path }) => settleId(path)));
  const planned = new Set(changes.map(({ id }) => id));
  /** Every open value has its own row, so nothing here needs a custom edit. */
  const simple = rows.length > 0 && !rest.length && changes.every(({ id }) => rowIds.has(id));
  const simpleNow = useRef(simple);
  simpleNow.current = simple;
  const failed = new Set(
    stale ? [] : waiting.filter(({ path }) => planned.has(settleId(path))).map(({ path }) => path)
  );
  const allSettled = simple && rows.every(({ path }) => planned.has(settleId(path)));
  function settle(row: ValueToSettle, change?: PreparationChange) {
    setSettled((current) => {
      const { [row.path]: _before, ...others } = current;
      return change ? { ...others, [row.path]: row } : others;
    });
    const others = changes.filter(({ id }) => id !== settleId(row.path));
    changeCommands(change ? [...others, change] : others);
  }
  async function preview(): Promise<SchemaPreparationAttempt | undefined> {
    const token = ++epoch.current;
    setReview(undefined);
    setError(undefined);
    setBusy(true);
    try {
      const input = SchemaPreparationInputSchema.parse({
        target,
        ifRevision: revision,
        commands: preparationCommands(changes),
        confirmedChanges: [
          ...new Set([
            ...confirmedChanges,
            ...(context
              ? settledDecisions(
                  context,
                  rows.filter(({ path }) => planned.has(settleId(path))).map(({ path }) => path)
                )
              : []),
          ]),
        ],
      });
      const data = await preparation.preview(input);
      if (epoch.current !== token) return;
      assertSchemaPreparationDraft(data, revision, inspectedDraft);
      if (initialAttempt && data.schemaHash !== initialAttempt.data.schemaHash)
        throw new Error('The schema changed. Go back and check it again.');
      setContext(data);
      setStale(false);
      const attempt = { data, input, requestId: `schema-preparation:${crypto.randomUUID()}` };
      setReview(attempt);
      return attempt;
    } catch (cause) {
      if (epoch.current === token) setError(preparationError(cause));
    } finally {
      if (epoch.current === token) setBusy(false);
    }
  }
  const canSave =
    !superseded && (review?.data.canPrepare === true || (!!words && !review && allSettled));
  async function prepare() {
    if (busy || saving.current || (!saved && !canSave)) return;
    // The rows show what each value becomes, so one press checks them and goes on.
    const checked = saved || review?.data.canPrepare ? review : await preview();
    if (!saved && !checked?.data.canPrepare) return;
    const token = ++epoch.current;
    saving.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const receipt = saved ?? (checked && (await preparation.prepare(checked)));
      if (!receipt || epoch.current !== token) return;
      setSaved(receipt);
      try {
        await onPrepared(receipt);
        if (epoch.current === token) onOpenChange(false);
      } catch (cause) {
        if (epoch.current === token)
          setError(
            words
              ? `Draft saved. ${cause instanceof Error ? cause.message : words.failed}`
              : 'Draft saved. Refresh to see the updated Draft.'
          );
      }
    } catch (cause) {
      if (epoch.current === token) {
        setError(cause instanceof Error ? cause.message : 'Preparation failed.');
        if ((cause as { code?: string })?.code) setReview(undefined);
      }
    } finally {
      saving.current = false;
      if (epoch.current === token) setBusy(false);
    }
  }
  if (target.kind === 'builtin') {
    const checked = review?.data;
    const evidence = checked?.issues.filter((issue) => issue.code === 'REQUIRED_EVIDENCE_MISSING');
    const needsPreview = !checked && !busy && !saved && !superseded;
    return (
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!saving.current) onOpenChange(next);
        }}
      >
        <DialogContent className="max-h-[85dvh] overflow-y-auto" showCloseButton={!busy}>
          <DialogHeader>
            <DialogTitle>Use PRD Schema v2?</DialogTitle>
            <DialogDescription>
              Apply the official schema to saved Draft r{revision}. Your values stay the same and
              nothing is committed.
            </DialogDescription>
          </DialogHeader>
          {saved ? null : superseded ? (
            <p role="alert">
              This Draft changed. Load the latest version before applying the schema.
            </p>
          ) : busy ? (
            <output className="flex items-center gap-2 text-sm">
              <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
              {saving.current ? 'Saving the schema…' : 'Checking the draft…'}
            </output>
          ) : checked && !checked.canPrepare ? (
            <div role="alert" className="space-y-2 text-sm">
              <p>Resolve these issues in the Draft before applying the schema.</p>
              {checked.issues.map((issue) => (
                <p key={`${issue.code}:${issue.path}`}>{issue.message}</p>
              ))}
            </div>
          ) : evidence?.length ? (
            <section className={stepClass}>
              <h3 className={stepTitleClass}>Sources needed before approval</h3>
              <p className="text-sm text-[var(--text-secondary)]">
                You can start a review after applying the schema. For these fields, attach
                supporting material or enter your own values before approval.
              </p>
              <ul className="space-y-1 text-sm">
                {evidence.map((item) => (
                  <li className="break-words" key={item.path}>
                    {readablePreparationPath(item.path)}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {error && (
            <p role="alert" className="text-sm text-[var(--status-error)]">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={saving.current} onClick={() => onOpenChange(false)}>
              {saved ? 'Close' : 'Cancel'}
            </Button>
            {needsPreview ? (
              <Button onClick={() => void preview()}>Preview again</Button>
            ) : (
              <Button
                disabled={busy || (!saved && (superseded || !checked?.canPrepare))}
                onClick={() => void prepare()}
              >
                {saved ? 'Refresh Draft' : 'Use PRD Schema'}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }
  const Heading = embedded ? 'h1' : DialogTitle;
  if (words && saved) {
    return (
      <PreparationShell
        headingId={headingId}
        open={open}
        embedded={embedded}
        busy={busy}
        onOpenChange={onOpenChange}
      >
        <div className="space-y-3 p-6">
          <Heading {...(embedded ? { id: headingId } : {})} className={stepTitleClass}>
            {words.applied(saved.workspaceRevision)}
          </Heading>
          {error ? (
            <p role="alert" className="text-sm text-[var(--status-error)]">
              {error}
            </p>
          ) : (
            <output>{words.waiting}</output>
          )}
          {error ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
                {embedded ? 'Back to schema' : 'Close'}
              </Button>
              <Button disabled={busy} onClick={() => void prepare()}>
                {words.retry}
              </Button>
            </div>
          ) : null}
        </div>
      </PreparationShell>
    );
  }
  const data = review?.data ?? context;
  // Giving a value its new content is the decision about it.
  const decided = new Set(
    data && rows.length
      ? settledDecisions(
          data,
          rows.map(({ path }) => path)
        )
      : []
  );
  const mappingPaths = [
    ...new Set(
      data?.impact.items.filter((item) => item.kind === 'needs_mapping').map((item) => item.path) ??
        []
    ),
  ].filter((path) => !decided.has(path));
  const compact = Boolean(
    words && targetInfo && !changes.length && data && schemaPreparationKeepsContent(data)
  );
  // Until the first check is back, nobody knows whether a value has to change.
  const unknown = Boolean(words && targetInfo && !context && !error);
  const before = targetInfo?.priorHash === null ? {} : targetInfo?.priorDefinition;
  const differences = data && !compact ? contentDifferences(data.before, data.after) : [];
  const Header = embedded ? 'header' : DialogHeader;
  const Description = embedded ? 'p' : DialogDescription;
  const requirementIssues = Object.values({
    ...requirements,
    ...Object.fromEntries(
      (context?.issues ?? []).map((issue) => [`required-content:${issue.path}`, issue])
    ),
  }).filter((issue) => !rowIds.has(settleId(issue.path)));
  // As a page it has the width of every other page. As a dialog it has its own.
  const inset = embedded ? 'px-[var(--page-reading-inset)]' : 'px-6';
  return (
    <PreparationShell
      headingId={headingId}
      open={open}
      embedded={embedded}
      busy={busy}
      onOpenChange={onOpenChange}
    >
      <Header
        className={`shrink-0 border-b border-[var(--stroke-divider)] bg-[var(--surface-elevated)] py-4 text-left ${embedded ? inset : 'pr-12 pl-6'}`}
      >
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-commit-soft)] text-[var(--accent-commit)]"
          >
            <GitCompareArrows className="size-4" />
          </span>
          <div className="min-w-0 space-y-1">
            <Heading {...(embedded ? { id: headingId } : {})} className="text-base font-semibold">
              {compact || unknown ? 'Check your schema changes' : 'Update your content'}
            </Heading>
            <Description className="max-w-3xl text-xs leading-relaxed">
              {compact
                ? 'Your values stay as they are.'
                : unknown
                  ? 'T3X checks whether your values fit the new schema.'
                  : 'Some values must change to fit the new schema.'}
            </Description>
          </div>
        </div>
      </Header>
      <div
        className={`min-h-0 flex-1 space-y-4 overflow-y-auto bg-[var(--surface-app)] py-5 ${inset}`}
      >
        {superseded && (
          <p role="alert" className="text-sm text-[var(--status-error)]">
            The draft or its schema changed. Go back to check the latest version.
          </p>
        )}
        {error ? (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-[var(--status-error)] bg-[var(--status-error-muted)] px-3 py-2 text-sm text-[var(--status-error)]"
          >
            <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 break-words">{error}</span>
          </p>
        ) : null}
        {busy ? (
          <output className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
            Checking the draft…
          </output>
        ) : null}
        {compact && data && targetInfo && (
          <section aria-label="Schema changes" className={stepClass}>
            {before ? (
              <SchemaDefinitionChanges before={before} after={data.schema} label="Before → Draft" />
            ) : (
              <p className="text-sm text-[var(--text-secondary)]">
                The schema before these changes is unavailable.
              </p>
            )}
          </section>
        )}
        {!compact && rows.length > 0 && (
          <SettleValues
            rows={rows}
            changes={changes}
            failed={failed}
            disabled={busy || !!saved || superseded}
            onSettle={settle}
          />
        )}
        {!compact && !unknown && (
          <CustomEdits only={!rows.length} open={!simple}>
            <div className="min-w-0 space-y-4">
              <section aria-label="Content changes" className={stepClass}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className={stepTitleClass}>Values to fix</h3>
                    <p className="mt-1 text-xs text-[var(--text-secondary)]">
                      Move or rename existing content, fill missing values, or remove content
                      explicitly.
                    </p>
                  </div>
                </div>
                {requirementIssues.map((issue) => {
                  const id = `required-content:${issue.path}`;
                  const planned = changes.find((change) => change.id === id);
                  const suggested = context ? requiredContentChange(context, issue) : undefined;
                  if (!suggested && !planned) return null;
                  const nodeMissing = issue.code === 'REQUIRED_NODE_MISSING';
                  const resolved =
                    !stale &&
                    !!review &&
                    !review.data.issues.some((item) => item.path === issue.path);
                  return (
                    <section
                      key={id}
                      aria-label={`Resolve ${issue.path}`}
                      className="space-y-3 rounded-md border border-[var(--stroke-divider)] p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h4 className="break-words text-sm font-semibold">{issue.path}</h4>
                          <p className="mt-1 text-xs text-[var(--text-secondary)]">
                            {resolved
                              ? 'Resolved in the latest preview.'
                              : issue.code === 'DEFAULT_REQUIRES_APPROVAL'
                                ? 'A default is available. Review the value before using it.'
                                : nodeMissing
                                  ? 'This required node is missing from the existing content.'
                                  : 'Enter a value for this required field.'}
                          </p>
                        </div>
                        {planned ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() =>
                              changeCommands(changes.filter((change) => change.id !== id))
                            }
                          >
                            Undo resolution
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy || !suggested || changes.length >= 200}
                            onClick={() => {
                              if (!suggested) return;
                              setRequirements((current) => ({ ...current, [id]: issue }));
                              changeCommands([...changes, suggested]);
                            }}
                          >
                            {issue.code === 'DEFAULT_REQUIRES_APPROVAL'
                              ? `Use default for ${issue.path}`
                              : nodeMissing
                                ? `Add node ${issue.path}`
                                : `Fill ${issue.path}`}
                          </Button>
                        )}
                      </div>
                      {!planned && suggested && issue.code === 'DEFAULT_REQUIRES_APPROVAL' ? (
                        <PreparationValueTree
                          label="Default value"
                          value={
                            preparationCommands([suggested]).map((command) =>
                              'value' in command ? command.value : null
                            )[0]
                          }
                        />
                      ) : null}
                      {planned ? (
                        nodeMissing ? (
                          <p className="text-sm text-[var(--text-secondary)]">
                            {resolved
                              ? 'The new node is included in the preview.'
                              : 'The node will be created. Preview the result to check its required fields.'}
                          </p>
                        ) : (
                          <fieldset disabled={busy}>
                            <PreparationValueEditor
                              label={`Value for ${issue.path}`}
                              value={planned.value}
                              fixedType
                              onChange={(value) =>
                                changeCommands(
                                  changes.map((change) =>
                                    change.id === id ? { ...change, value } : change
                                  )
                                )
                              }
                            />
                          </fieldset>
                        )
                      ) : null}
                    </section>
                  );
                })}
                <details className="rounded-md border border-[var(--stroke-divider)] p-3">
                  <summary className="cursor-pointer text-sm font-medium">
                    Advanced content edits
                  </summary>
                  <p className="my-3 text-xs text-[var(--text-secondary)]">
                    For custom moves, renames or removals, choose an action and its content
                    location. Preview all changes before continuing.
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || !context || changes.length >= 200}
                    onClick={() => changeCommands([...changes, newPreparationChange()])}
                  >
                    + Add change
                  </Button>
                  <datalist id={pathsId}>
                    {walkDraftStructure(data?.before).map((node) => (
                      <option key={node.path} value={node.path}>
                        {readablePreparationPath(node.path)}
                      </option>
                    ))}
                  </datalist>
                  {changes.length ? (
                    <fieldset disabled={busy || !context} className="space-y-3">
                      {changes
                        .filter((change) => !requirements[change.id] && !rowIds.has(change.id))
                        .map((change, index) => (
                          <PreparationChangeForm
                            key={change.id}
                            change={change}
                            index={index}
                            pathsId={pathsId}
                            onChange={(next) =>
                              changeCommands(
                                changes.map((item) => (item.id === change.id ? next : item))
                              )
                            }
                            onRemove={() =>
                              changeCommands(changes.filter((item) => item.id !== change.id))
                            }
                          />
                        ))}
                    </fieldset>
                  ) : (
                    <p className="rounded-lg border border-dashed border-[var(--stroke-strong)] bg-[var(--surface-panel)] px-4 py-5 text-center text-sm text-[var(--text-secondary)]">
                      No content edits planned. If the checks pass, your existing content can be
                      kept as it is.
                    </p>
                  )}
                </details>
              </section>
              {mappingPaths.length ? (
                <fieldset className="space-y-2 rounded-xl border border-[var(--status-warning)] bg-[var(--status-warning-muted)] p-4 text-xs">
                  <legend className="px-1 font-semibold">Confirm affected mappings</legend>
                  <p className="text-[var(--text-secondary)]">
                    Confirmations acknowledge your migration plan; they do not replace the required
                    content changes.
                  </p>
                  {mappingPaths.map((path) => (
                    <label key={path} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        disabled={busy}
                        checked={confirmedChanges.includes(path)}
                        onChange={(event) => {
                          ++epoch.current;
                          setReview(undefined);
                          setStale(true);
                          setConfirmedChanges((items) =>
                            event.target.checked
                              ? [...items, path]
                              : items.filter((item) => item !== path)
                          );
                        }}
                      />
                      My changes explicitly handle{' '}
                      <span title={path}>{readablePreparationPath(path)}</span>
                    </label>
                  ))}
                </fieldset>
              ) : null}
            </div>
            {data ? (
              <div className={stepClass}>
                <h3 className={stepTitleClass}>Check content changes</h3>
                {stale ? (
                  <output className="flex items-start gap-2 rounded-lg border border-[var(--status-warning)] bg-[var(--status-warning-muted)] px-3 py-2.5 text-xs">
                    <TriangleAlert
                      aria-hidden="true"
                      className="mt-0.5 size-3.5 shrink-0 text-[var(--status-warning)]"
                    />
                    Changes have not been previewed yet. The results below belong to the previous
                    preview.
                  </output>
                ) : null}
                {data.issues.length ? (
                  <section
                    aria-label="Migration checks"
                    className="rounded-lg border border-[var(--status-warning)] bg-[var(--status-warning-muted)] p-4 text-xs"
                  >
                    <h3 className="flex items-center gap-2 font-semibold">
                      <TriangleAlert
                        aria-hidden="true"
                        className="size-3.5 text-[var(--status-warning)]"
                      />
                      {data.issues.length === 1
                        ? '1 check needs attention'
                        : data.issues.length + ' checks need attention'}
                    </h3>
                    <ul className="mt-2 space-y-1.5">
                      {data.issues.map((issue, index) => (
                        <li
                          className="break-words rounded-md bg-[var(--surface-card)] px-2.5 py-1.5"
                          key={`${issue.code}:${issue.path}:${index}`}
                        >
                          <span title={issue.path} className="font-mono font-medium">
                            {readablePreparationPath(issue.path)}
                          </span>{' '}
                          · {issue.message}
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : (
                  <output className="flex items-start gap-2 rounded-lg border border-[var(--status-success)] bg-[var(--status-success-muted)] px-3 py-2.5 text-sm">
                    <CircleCheck
                      aria-hidden="true"
                      className="mt-0.5 size-4 shrink-0 text-[var(--status-success)]"
                    />
                    <span>
                      {data.contentValidation === 'not_applicable'
                        ? 'No business content to migrate. Required fields will be checked when content is added.'
                        : 'All values fit the new schema.'}
                    </span>
                  </output>
                )}
                <section aria-label="Content comparison" className={panelClass}>
                  <h4 className="flex items-center gap-2 text-sm font-medium">
                    Content changes · {differences.length}{' '}
                    {differences.length === 1 ? 'field' : 'fields'}
                  </h4>
                  {differences.length ? (
                    <div className="mt-3 max-h-80 overflow-auto rounded-lg border border-[var(--stroke-divider)]">
                      <table className="w-full table-fixed text-left text-xs">
                        <thead className="sticky top-0 bg-[var(--surface-panel)]">
                          <tr className="border-b border-[var(--stroke-divider)] text-xs uppercase tracking-wide text-[var(--text-tertiary)]">
                            <th className="w-1/4 px-3 py-2 font-medium">Field</th>
                            <th className="px-3 py-2 font-medium">Before</th>
                            <th className="px-3 py-2 font-medium">After</th>
                          </tr>
                        </thead>
                        <tbody>
                          {differences.map((row) => (
                            <tr
                              key={row.path}
                              className="border-b border-[var(--stroke-divider)] align-top last:border-0"
                            >
                              <th
                                title={row.path}
                                className="break-words px-3 py-2 font-mono font-medium"
                              >
                                {readablePreparationPath(row.path)}
                              </th>
                              <td className="break-words border-l-2 border-[var(--diff-removed-accent)] bg-[var(--diff-removed-bg)] px-3 py-2">
                                {row.beforeExists ? (
                                  <PreparationValueTree label="Value" value={row.before} />
                                ) : (
                                  'Not present'
                                )}
                              </td>
                              <td className="break-words border-l-2 border-[var(--diff-added-accent)] bg-[var(--diff-added-bg)] px-3 py-2">
                                {row.afterExists ? (
                                  <PreparationValueTree label="Value" value={row.after} />
                                ) : (
                                  'Removed'
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="mt-2 text-sm text-[var(--text-secondary)]">
                      {stale
                        ? 'Preview your edits to check their effect on the draft.'
                        : !data.canPrepare
                          ? 'No content changes yet. Resolve the checks above, then preview your changes before applying.'
                          : 'Content is unchanged. Only the Schema binding will be updated when you save.'}
                    </p>
                  )}
                </section>
                <details className={detailsClass}>
                  <summary className={summaryClass}>
                    <ChevronRight aria-hidden="true" className={chevronClass} />
                    Browse complete content · before and after
                  </summary>
                  <div className="mt-3 grid min-w-0 gap-4 md:grid-cols-2">
                    <Document title="Current Draft" value={data.before} />
                    <Document title="Prepared Draft" value={data.after} />
                  </div>
                </details>
                <details className={detailsClass}>
                  <summary className={summaryClass}>
                    <ChevronRight aria-hidden="true" className={chevronClass} />
                    Target Schema · {Object.keys(data.schema.nodes ?? {}).length}{' '}
                    {Object.keys(data.schema.nodes ?? {}).length === 1 ? 'node' : 'nodes'}
                  </summary>
                  <p className="my-2 text-[var(--text-secondary)]">
                    The structure and constraints the prepared content must satisfy.
                  </p>
                  <Document title="Target Schema definition" value={data.schema} />
                </details>
                <details className={detailsClass}>
                  <summary className={summaryClass}>
                    <ChevronRight aria-hidden="true" className={chevronClass} />
                    Execution plan · {data.operations.length}{' '}
                    {data.operations.length === 1 ? 'operation' : 'operations'}
                  </summary>
                  <p className="my-2 text-[var(--text-secondary)]">
                    Generated automatically from your changes. Guard checks prevent applying them to
                    unexpected content.
                  </p>
                  <ol className="space-y-2">
                    {data.operations.map((operation, index) => {
                      const [kind, parameters] = Object.entries(operation)[0] ?? ['operation', {}];
                      const labels: Record<string, string> = {
                        assert: 'Check existing content',
                        set: 'Set value',
                        move: 'Move content',
                        append: 'Append item',
                        unset: 'Remove value',
                        drop: 'Remove node',
                        rename: 'Rename node',
                        define: 'Create node',
                      };
                      return (
                        <li
                          className="rounded-lg border border-[var(--stroke-divider)] bg-[var(--surface-panel)] px-3 py-2"
                          key={`${index}:${kind}`}
                        >
                          <PreparationValueTree
                            label={`${index + 1} · ${labels[kind] ?? kind}`}
                            value={parameters}
                            depth={2}
                          />
                        </li>
                      );
                    })}
                  </ol>
                  {!data.operations.length ? <p>No content operations needed.</p> : null}
                </details>
              </div>
            ) : null}
          </CustomEdits>
        )}
      </div>
      <div
        className={`flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[var(--stroke-divider)] bg-[var(--surface-elevated)] py-3 ${inset}`}
      >
        <p id={`${headingId}-effect`} className="mr-auto text-xs text-[var(--text-secondary)]">
          {words?.effect ?? 'Nothing is committed yet.'}
        </p>
        <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
          {embedded ? 'Back to schema' : 'Cancel'}
        </Button>
        {(!compact || !review) && !(words && simple) && (
          <Button
            variant="outline"
            disabled={busy || !!saved || superseded}
            onClick={() => void preview()}
          >
            Preview changes
          </Button>
        )}
        <Button
          aria-describedby={saved ? undefined : `${headingId}-effect`}
          disabled={busy || (!saved && !canSave)}
          onClick={() => void prepare()}
        >
          {saved ? 'Refresh Draft' : (words?.button ?? 'Save prepared Draft')}
        </Button>
      </div>
    </PreparationShell>
  );
}

/** Moves, renames and every check in full. Closed while the rows above say all there is to do. */
function CustomEdits({
  only,
  open,
  children,
}: {
  only: boolean;
  open: boolean;
  children: ReactNode;
}) {
  const columns = (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
      {children}
    </div>
  );
  if (only) return columns;
  return (
    <details className={detailsClass} open={open || undefined}>
      <summary className={summaryClass}>
        <ChevronRight aria-hidden="true" className={chevronClass} />
        Move content or see every check
      </summary>
      <div className="mt-3">{columns}</div>
    </details>
  );
}

function PreparationShell({
  headingId,
  children,
  open,
  embedded,
  busy,
  onOpenChange,
}: {
  headingId: string;
  children: ReactNode;
  open: boolean;
  embedded: boolean;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  if (embedded)
    return open ? (
      <section aria-labelledby={headingId} className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {children}
      </section>
    ) : null;
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!busy) onOpenChange(value);
      }}
    >
      <DialogContent
        className="flex max-h-[92vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-6xl"
        showCloseButton={!busy}
      >
        {children}
      </DialogContent>
    </Dialog>
  );
}

function Document({ title, value }: { title: string; value: unknown }) {
  return (
    <section aria-label={title} className="min-w-0">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
        {title}
      </h3>
      <div className="max-h-80 overflow-auto rounded-lg border border-[var(--stroke-divider)] bg-[var(--surface-panel)] p-3 text-xs">
        <PreparationValueTree value={value} label={title} />
      </div>
    </section>
  );
}

function contentDifferences(before: unknown, after: unknown) {
  const rows: Array<{
    path: string;
    before: unknown;
    after: unknown;
    beforeExists: boolean;
    afterExists: boolean;
  }> = [];
  const mapping = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === 'object' && !Array.isArray(value);
  const visit = (left: unknown, right: unknown, path: string) => {
    if (left === undefined && right === undefined) return;
    if (
      left !== undefined &&
      right !== undefined &&
      canonicalJson(left as YValue) === canonicalJson(right as YValue)
    )
      return;
    if (mapping(left) && mapping(right)) {
      for (const key of new Set([...Object.keys(left), ...Object.keys(right)]))
        visit(
          left[key],
          right[key],
          path ? `${path}/${draftPathSegment(key)}` : draftPathSegment(key)
        );
      return;
    }
    rows.push({
      path,
      before: left,
      after: right,
      beforeExists: left !== undefined,
      afterExists: right !== undefined,
    });
  };
  visit(before, after, '');
  return rows;
}

function preparationError(cause: unknown) {
  if (cause && typeof cause === 'object' && 'issues' in cause && Array.isArray(cause.issues))
    return cause.issues
      .map(
        (issue: { message: string; path?: Array<string | number> }) =>
          `${issue.path?.join(' › ') || 'Migration'}: ${issue.message}`
      )
      .join(' ');
  return cause instanceof Error ? cause.message : 'Migration preview failed.';
}
