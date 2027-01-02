import { Check, FileDiff, ListChecks } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChangeBox } from '@/components/changes/ChangeBox';
import { ChangeRow } from '@/components/changes/ChangeRow';
import { CheckBlocks, Fact, Facts } from '@/components/page/Facts';
import { StatusLabel } from '@/components/page/PageLayout';
import { StateValueReader } from '@/components/project/StateValueReader';
import { SchemaProposals } from '@/components/schemas/SchemaProposals';
import { DraftRootDialog } from '@/components/workspaces/DraftRootDialog';
import {
  type ReviewTarget,
  useDraftReviewPreparation,
} from '@/components/workspaces/useDraftReviewPreparation';
import { WorkspaceSnapshotReview } from '@/components/workspaces/WorkspaceSnapshotReview';
import { changeCrumbs, type NamedChange } from '@/domain/changes/changePresentation';
import type { ItemStatus } from '@/domain/format/itemStatus';
import { changePlaces } from '@/domain/format/valueText';
import { getCanonicalRepositoryPath } from '@/domain/project/repoPath';
import { matchesReviewDraft } from '@/domain/workspaces/authoringReview';
import { authoringSemanticPath } from '@/domain/workspaces/authoringSemanticPath';
import { changeCheckRows, contentValidation } from '@/domain/workspaces/changeDecision';
import { composeDraftChangeCards } from '@/domain/workspaces/composeDraftChanges';
import { type DraftRootPlacement, missingDraftRoot } from '@/domain/workspaces/draftRoot';
import {
  cardChange,
  type ProposalChange,
  type ProposalChanges,
  proposalChanges,
} from '@/domain/workspaces/proposalChanges';
import { needsVerification } from '@/domain/workspaces/reportedSource';
import { workspaceReviewHref } from '@/domain/workspaces/reviewNavigation';
import { changeMessage } from '@/domain/workspaces/reviewTitle';
import { undoOperation } from '@/domain/workspaces/undoOperation';
import { getWorkspaceYOpsRootKey } from '@/domain/workspaces/yopsPaths';
import { useStudioSchemaEditCandidate } from '@/hooks/schemas/useStudioSchemaEditCandidate';
import type { ShellSave } from '@/hooks/workspaces/useShellSave';
import { useWorkspaceComposeReviewController } from '@/hooks/workspaces/useWorkspaceComposeReviewController';
import { useWorkspaceReviewSnapshot } from '@/hooks/workspaces/useWorkspaceReviewSnapshot';
import { english } from '../copy';
import type { Tool } from '../shell';
import { focusPanelTitle, PanelChrome, ToolCard } from '../ToolCard';
import { BranchComments } from './BranchComments';
import { CommitLink, CommitNext } from './Continuation';
import { DeletionRequests, deletionRequests } from './DeletionRequests';
import brief from './DraftBrief.module.css';
import { DraftCommit } from './DraftCommit';
import { ConfirmSource, SourcesView, useDraftSources } from './DraftSources';
import styles from './Editing.module.css';
import { editorId, LiveEditing } from './FieldEditor';
import { LiveActivity, LiveDraft } from './LiveDraft';
import { DraftChanges, FieldRow } from './ProposalChanges';
import ui from './RichMessage.module.css';
import { rowEdit, SourceAnswers } from './RowStory';
import { SaveFailureDetails } from './SaveFailureDetails';

export const draftId = 'draft';

/** The one brief about this draft: its changes, checks, sources and branch. */
export function draftTool(): Tool {
  return {
    id: draftId,
    // Older links name the list or the separate save card. Both are inside the brief.
    aliases: ['brief', 'changes', 'save'],
    label: 'Draft',
    icon: FileDiff,
    tone: 'teal',
    keep: true,
    hold: true,
    render: () => <DraftCard />,
  };
}

/** Text still in the editor may not be valid yet. Show it as the field's own type when it is. */
function enteredValue({ before, raw }: { before: unknown; raw: string }) {
  if (typeof before === 'number' && raw.trim() && Number.isFinite(Number(raw))) return Number(raw);
  return raw;
}

function SaveButtons({ saving }: { saving: ShellSave }) {
  if (saving.refreshPending)
    return (
      <button
        className={ui.primary}
        type="button"
        disabled={saving.refreshing}
        onClick={saving.refresh}
      >
        Refresh draft
      </button>
    );
  if (saving.restoreError)
    return (
      <button className={ui.primary} type="button" onClick={saving.retryRestore}>
        Retry lookup
      </button>
    );
  const { attempt, busy, canSave, checking } = saving;
  if (saving.restoring) return null;
  return (
    <>
      <button
        className={attempt ? ui.link : ui.primary}
        disabled={!canSave}
        type="button"
        onClick={() => void saving.save()}
      >
        {checking && !attempt
          ? 'Checking save…'
          : busy && !checking
            ? 'Saving…'
            : attempt
              ? 'Retry same save'
              : english.saveSelected}
      </button>
      {attempt && (
        <button
          type="button"
          className={ui.primary}
          disabled={busy}
          onClick={() => void saving.check()}
        >
          {checking ? 'Checking save…' : 'Check save status'}
        </button>
      )}
    </>
  );
}

function savingNote(saving: ShellSave, count: number) {
  if (saving.refreshPending || saving.restoreError) return;
  if (saving.restoring) return 'Checking the original save…';
  const { attempt, selected } = saving;
  if (attempt) return 'Original save · ' + attempt.input.operations.length + ' selected';
  const left = count - selected.length;
  return selected.length + ' selected' + (left ? ' · ' + left + ' not selected' : '');
}

/** What the last save did. A failed read afterwards never hides the outcome. */
function SaveOutcome() {
  const { saving, open } = useContext(LiveEditing)!;
  const { receipt, attempt } = saving;
  return (
    <>
      {receipt && !attempt && !saving.busy && !saving.error && (
        <output className={styles.ok}>
          <Check size={16} aria-hidden="true" />
          <span>
            {receipt.outcome.kind === 'no_change' ? 'Already up to date' : 'Changes saved'}
          </span>
          <button type="button" className={ui.link} onClick={() => open('manual-receipt')}>
            View receipt
          </button>
        </output>
      )}
      {saving.refreshPending && (
        <p aria-live="polite">
          {saving.refreshing
            ? 'Refreshing the draft…'
            : saving.readError
              ? 'Couldn’t refresh the draft. Your receipt is still available.'
              : 'A newer draft is available. This receipt still shows your original save.'}
        </p>
      )}
      {saving.restoreError && <p role="alert">{saving.restoreError}</p>}
      {attempt && (
        <details>
          <summary>Original request</summary>
          <p>Based on content version {attempt.input.expected_revision}</p>
          <code>{attempt.input.request_id}</code>
          <StateValueReader value={attempt.input.operations} compact />
        </details>
      )}
      {saving.error && <p role="alert">{saving.error}</p>}
      <SaveFailureDetails error={saving.refusal} />
    </>
  );
}

function ReviewedChecks({
  projectId,
  workspaceId,
  snapshotId,
  onOpen,
}: {
  projectId: string;
  workspaceId: string;
  snapshotId: string;
  onOpen?: () => void;
}) {
  const { state } = useWorkspaceReviewSnapshot(projectId, workspaceId, snapshotId);
  const transition = state.data?.snapshot.transition;
  const fact = { name: 'Checks', icon: <ListChecks />, tone: 'checks', onOpen } as const;
  if (transition?.mode !== 'transition')
    return <Fact {...fact} value={state.loading ? 'Loading checks…' : 'Checks unavailable'} />;
  const checks = changeCheckRows(
    transition,
    contentValidation(state.data?.schema_review, state.recordedValidation)
  ).filter((check) => check.status !== 'not_applicable');
  const passed = checks.filter((check) => check.status === 'passed').length;
  return (
    <Fact
      {...fact}
      value={`${passed} of ${checks.length} passed`}
      status={
        // A full green bar already says that everything passed.
        passed === checks.length
          ? undefined
          : checks.some((check) => check.status === 'failed')
            ? 'Blocked'
            : 'Needs decision'
      }
    >
      <CheckBlocks checks={checks} />
    </Fact>
  );
}

/** Every change in the draft with its answer beside it: edit it, choose it, or check its source. */
function ChangeList({
  saved,
  sources,
}: {
  saved: ProposalChanges;
  sources: ReturnType<typeof useDraftSources>;
}) {
  const { fields, inputs, items, open, preview, saving } = useContext(LiveEditing)!;
  const { canEdit } = useContext(LiveDraft)!;
  const activity = useContext(LiveActivity);
  const local = items.map((item) => ({ item, row: cardChange(item.card) }));
  const typed = [...inputs].map(([path, input]) => ({
    path,
    input,
    crumbs: changeCrumbs(authoringSemanticPath(path) ?? path),
  }));
  const waiting = inputs.size + items.length;
  const tally = [
    ...typed.map(
      ({ input, crumbs }): NamedChange => ({
        crumbs,
        kind: 'edited',
        before: input.before,
        after: enteredValue(input),
      })
    ),
    ...local.map(({ row }) => row),
    ...saved.rows,
  ];
  const verifier: SourceAnswers['verifier'] = (action) =>
    action.reportedSource?.confirmation?.actorId ?? sources.confirmed[action.actionId];
  const first = saved.rows.find((row) => {
    const edit = rowEdit(row, activity);
    return edit && needsVerification(edit.reportedSource) && !verifier(edit);
  })?.key;
  const editLink = (path: string) => (
    <button
      type="button"
      className={ui.link}
      onClick={() => open(editorId(path))}
      aria-label={'Edit ' + (authoringSemanticPath(path) ?? path)}
    >
      Edit
    </button>
  );
  return (
    <SourceAnswers.Provider
      value={{
        verifier,
        first,
        confirm: (action) => canEdit && <ConfirmSource action={action} sources={sources} />,
      }}
    >
      {preview.error && <p role="alert">{preview.error}</p>}
      <ChangeBox
        label="Changes in this draft"
        title={tally.length ? changePlaces(tally) : 'No changes yet'}
      >
        <DraftChanges
          changes={saved}
          tally={tally}
          saved
          link={(row) =>
            canEdit && (
              <span className={brief.rowTools}>
                {fields.has(row.path) && editLink(row.path)}
                {!waiting && <UndoRow row={row} />}
              </span>
            )
          }
          note={waiting > 0 && <span className={brief.local}>{waiting} not saved</span>}
        >
          {waiting > 0 && (
            <>
              {typed.map(({ path, input, crumbs }) => (
                <ChangeRow
                  key={path}
                  stage="input"
                  kind="edited"
                  crumbs={crumbs}
                  before={input.before}
                  after={enteredValue(input)}
                  aside={editLink(path)}
                />
              ))}
              {local.map(({ item, row }) => (
                <FieldRow
                  key={item.id}
                  row={row}
                  stage="local"
                  link={canEdit && fields.has(item.card.path) && editLink(item.card.path)}
                  select={
                    <input
                      type="checkbox"
                      aria-label={
                        'Save ' + (authoringSemanticPath(item.card.path) ?? item.card.path)
                      }
                      checked={item.selected}
                      disabled={saving.frozen}
                      onChange={() => saving.toggle(item.id)}
                    />
                  }
                />
              ))}
            </>
          )}
        </DraftChanges>
      </ChangeBox>
    </SourceAnswers.Provider>
  );
}

/** Takes one change out of the draft again. The others stay. */
function UndoRow({ row }: { row: ProposalChange }) {
  const { activity } = useContext(LiveDraft)!;
  const [state, setState] = useState<'busy' | 'failed'>();
  const operation = undoOperation(row);
  if (!operation) return null;
  const undo = async () => {
    setState('busy');
    try {
      await activity.publish({
        request_id: crypto.randomUUID(),
        operations: [operation],
        reason: `Undo ${row.label}`,
      });
    } catch {
      setState('failed');
    }
  };
  return (
    <button
      type="button"
      className={ui.link}
      aria-label={`Undo ${row.label}`}
      disabled={state === 'busy' || activity.loading || activity.awaitingPublishRefresh}
      onClick={() => void undo()}
    >
      {state === 'busy' ? 'Undoing…' : state === 'failed' ? 'Could not undo. Try again' : 'Undo'}
    </button>
  );
}

type Part = 'draft' | 'sources' | 'review';

function DraftCard() {
  const {
    candidate,
    canEdit,
    view,
    activity,
    revision,
    working,
    browse,
    commit,
    history,
    request,
    schema: proposed,
    needsPullRequest,
  } = useContext(LiveDraft)!;
  const { dirty, inputs, items, saving, open } = useContext(LiveEditing)!;
  const panel = useContext(PanelChrome);
  // The review and the sources open in place, with the panel's own Back between them.
  const [path, setPath] = useState<Part[]>(['draft']);
  const [asked, setAsked] = useState(request);
  if (asked !== request) {
    setAsked(request);
    setPath(['draft']);
  }
  const part = path.at(-1)!;
  const card = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  useLayoutEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    focusPanelTitle(card.current);
  });
  function show(next: Part) {
    moved.current = true;
    setPath((current) => [...current.filter((item) => item !== next), next]);
  }
  // The review stays mounted behind the list, so a decision in progress keeps its result.
  const [fixed, setFixed] = useState<{ target: ReviewTarget; opened: number }>();
  const pathname = usePathname();
  const [done, setDone] = useState<string>();
  const [wasMoved, setWasMoved] = useState(false);
  const [move, setMove] = useState<DraftRootPlacement>();
  const target = fixed?.target;
  const reviewing = !!target && part === 'review';
  const controller = useWorkspaceComposeReviewController({ candidate });
  const savedSchema = useStudioSchemaEditCandidate(
    candidate.projectId,
    candidate.id,
    view.workspaceRevision,
    candidate.revision === view.workspaceRevision &&
      candidate.schemaActivity?.hasEditCandidate === false
  );
  const preparation = useDraftReviewPreparation({
    activity,
    controller,
    savedSchema,
    onSnapshot: (target) => {
      setFixed((current) => ({ target, opened: (current?.opened ?? 0) + 1 }));
      show('review');
    },
  });
  const {
    newerDraft,
    hasSavedSchema,
    preparingSchema,
    preparationError,
    prepareReview,
    schemaPreparation,
  } = preparation;
  const { resolveSnapshot } = controller;
  const { loadLatest } = activity;
  const reload = useCallback(
    () =>
      loadLatest().catch(() => {
        // Activity owns its read error and offers to refresh.
      }),
    [loadLatest]
  );
  const settled = useRef<string>(undefined);
  const keepEdits = !!dirty || saving.frozen;
  // The person's own commit starts a new draft. Load it, so nothing still looks unfinished.
  const resolved = useCallback(
    (transitionId: string, commit?: string) => {
      resolveSnapshot(transitionId, commit);
      if (!commit || keepEdits || settled.current === commit) return;
      settled.current = commit;
      void reload();
    },
    [resolveSnapshot, reload, keepEdits]
  );
  const busy =
    working ||
    preparingSchema ||
    controller.isBusy ||
    savedSchema.loading ||
    activity.loading ||
    saving.busy;
  const unresolved = !!(saving.attempt || saving.restoreError || saving.restoring);
  const sync = (activity.newActivity ?? view).synchronization;
  const branchChanged = sync && (sync.required || sync.currentRefHead !== view.basis.refHead);
  const changed = !activity.held && (revision !== view.workspaceRevision || newerDraft);
  const failed = activity.error || savedSchema.error || activity.awaitingPublishRefresh;
  const blocked = branchChanged
    ? 'The branch has newer commits. Your draft needs them before review.'
    : unresolved
      ? 'Check the previous save before review.'
      : dirty
        ? 'Save or discard local edits before review.'
        : changed
          ? 'Load the latest saved draft before review.'
          : failed
            ? 'Could not verify the saved draft and Schema.'
            : busy
              ? 'Checking the saved draft…'
              : undefined;
  const invalid =
    target &&
    (view.workspaceRevision !== target.workspaceRevision ||
      view.compositionRevision !== target.compositionRevision ||
      view.currentSchema?.schemaHash !== target.schemaHash ||
      view.basis.baseDigest !== target.baseDigest ||
      view.basis.refHead !== target.refHead ||
      view.basis.refName !== target.refName ||
      (view.fixedReview &&
        view.fixedReview.snapshotId !== target.snapshotId &&
        view.fixedReview.snapshotId !== target.previousSnapshotId));

  // The chat proposes a Schema change. This draft is where the person decides about it.
  const undecided = proposed.undecided.length;
  const proposalsWait = !canEdit
    ? 'Deciding requires edit access.'
    : dirty || saving.frozen
      ? 'Save or discard your own edits first.'
      : working
        ? 'Wait for the chat to finish.'
        : undefined;
  const deletionsWait = !canEdit
    ? 'Confirming a deletion requires edit access.'
    : dirty || saving.frozen
      ? 'Save or discard your own edits first.'
      : changed
        ? 'Load the latest saved draft first.'
        : undefined;
  const schema = view.currentSchema;
  const rootKey = schema?.bindings[0]?.rootKey;
  const placement =
    schema?.status === 'bound'
      ? missingDraftRoot(
          view,
          typeof rootKey === 'string' && /^[a-z][a-z0-9_]*$/.test(rootKey)
            ? rootKey
            : getWorkspaceYOpsRootKey(candidate.schemaBindings ?? []),
          schema.definition
        )
      : undefined;
  const hasChanges = view.hasChanges ?? (view.netDiff.length > 0 || view.schemaHasChanges);
  const reason =
    blocked ||
    (!hasChanges
      ? hasChanges === false
        ? 'No saved changes to review.'
        : 'Change status unavailable.'
      : !canEdit && !view.fixedReview
        ? 'Preparing a review requires edit access.'
        : undefined);
  const error = preparationError || controller.error;
  const saved = proposalChanges(
    composeDraftChangeCards(view.netDiff, view.base, view.current, view.moves)
  );
  const count = inputs.size + items.length + saved.total;
  const sources = useDraftSources(candidate.projectId, candidate.id, view, activity.actions);
  const unverified = sources.edits.filter((edit) => edit.waiting).length;
  // A chat message also gives the draft a new version. Nothing here is lost by loading it.
  const loaded = useRef<string>(undefined);
  const outdated =
    changed && !branchChanged && !dirty && !saving.frozen && !unresolved && !busy
      ? `${revision}:${view.workspaceRevision}`
      : undefined;
  useEffect(() => {
    if (!outdated || loaded.current === outdated) return;
    loaded.current = outdated;
    refresh();
  });
  const refresh = () => {
    preparation.setPreparationError(undefined);
    controller.clearPreparationError();
    void savedSchema.refresh();
    activity.refresh();
  };
  const savingFirst = items.length > 0 || unresolved || saving.busy || saving.refreshPending;
  // A chat message also advances the workspace. That is no reason to reload an empty draft.
  const untouched = !count && hasChanges === false && !newerDraft;
  const action = savingFirst ? (
    <SaveButtons saving={saving} />
  ) : branchChanged ? (
    <button type="button" className={ui.primary} onClick={() => open('sync')}>
      View branch changes
    </button>
  ) : !dirty && ((changed && !untouched) || failed || error) ? (
    <button type="button" className={ui.primary} disabled={busy} onClick={refresh}>
      Reload draft and Schema
    </button>
  ) : placement && !reason && canEdit ? (
    <button type="button" className={ui.primary} onClick={() => setMove(placement)}>
      Preview field move
    </button>
  ) : !canEdit && !reason ? (
    <button
      type="button"
      className={ui.primary}
      disabled={!!schemaPreparation}
      onClick={() => void prepareReview()}
    >
      Review
    </button>
  ) : null;
  // The draft ends where a person has read it: below the changes.
  const committing =
    canEdit && !dirty && (activity.held || wasMoved || (!action && hasChanges !== false));
  // One sentence, and only when something is in the way. An empty draft already says so.
  const note = savingFirst
    ? savingNote(saving, items.length)
    : count || hasChanges !== false
      ? reason
      : undefined;
  // A review prepared here counts before the draft is read again.
  const fixedReview = target && !invalid ? target.snapshotId : view.fixedReview?.snapshotId;
  const waiting =
    placement ||
    undecided > 0 ||
    deletionRequests(activity).length > 0 ||
    sources.status === 'Needs decision';
  const status: ItemStatus | undefined =
    !count && !undecided
      ? undefined
      : failed || error
        ? 'Blocked'
        : branchChanged || unresolved || waiting || fixedReview
          ? 'Needs decision'
          : dirty || busy || reason
            ? 'Draft'
            : 'Ready';
  const { refHead } = view.basis;
  const back =
    path.length > 1
      ? {
          label: 'Back to Draft',
          run: () => {
            moved.current = true;
            setPath(path.slice(0, -1));
          },
        }
      : panel?.back;
  const openReview =
    target && !invalid
      ? () => show('review')
      : reason || schemaPreparation
        ? undefined
        : () => void prepareReview();
  const checks = { projectId: candidate.projectId, workspaceId: candidate.id, onOpen: openReview };
  const notices = (
    <>
      <BranchComments
        projectId={candidate.projectId}
        repositoryPath={getCanonicalRepositoryPath(pathname)}
        branch={candidate.targetBranch}
      />
      {error && <p role="alert">{error}</p>}
      <SaveOutcome />
      {placement && (
        <p className={styles.localNotice}>
          The Schema expects content under <code>{placement.rootKey}</code>. Move the fields before
          preparing a new review.
        </p>
      )}
      {done && !count && (
        <output className={styles.ok}>
          <Check size={16} aria-hidden="true" />
          <span>Committed to {candidate.targetBranch}</span>
          <CommitLink candidate={candidate} hash={done} />
        </output>
      )}
      {hasSavedSchema && (
        <div className={brief.pending}>
          <span>A schema change is not in this draft yet.</span>
          {canEdit && (
            <button
              type="button"
              className={ui.link}
              disabled={!!blocked || preparingSchema || !!schemaPreparation}
              onClick={() => void prepareReview({ withSchema: true })}
            >
              {preparingSchema ? 'Opening…' : 'Look at it and add it'}
            </button>
          )}
        </div>
      )}
      <DeletionRequests activity={activity} blocked={deletionsWait} />
    </>
  );
  // The main button already opens the review, except while something else comes first.
  const backToReview = target && (dirty || reason) && (
    <button type="button" className={ui.link} onClick={() => show('review')}>
      Back to review
    </button>
  );
  return (
    <div ref={card} className={styles.draft}>
      <PanelChrome.Provider value={panel && { close: panel.close, back }}>
        {target && (
          <WorkspaceSnapshotReview
            key={target.snapshotId + ':' + fixed.opened}
            projectId={candidate.projectId}
            workspaceId={candidate.id}
            snapshotId={target.snapshotId}
            reviewNumber={target.number}
            tool={{
              hidden: !reviewing,
              target,
              syncRequired: !!branchChanged,
              refreshDraft: activity.loadLatest,
              onResolved: resolved,
              canEdit,
              next: <CommitNext reviewedRevision={target.workspaceRevision} />,
              onEdit: () => (canEdit || !browse ? open('edit') : open(browse)),
              staleReason:
                blocked || (invalid ? 'A newer draft or review is available.' : undefined),
            }}
          />
        )}
        {part === 'sources' ? (
          <SourcesView projectId={candidate.projectId} sources={sources} />
        ) : (
          !reviewing && (
            <ToolCard
              title={`Draft on ${candidate.targetBranch}`}
              status={status && <StatusLabel status={status} />}
              action={action}
              note={note}
              footer={
                committing && (
                  <DraftCommit
                    projectId={candidate.projectId}
                    workspaceId={candidate.id}
                    view={view}
                    needsPullRequest={needsPullRequest}
                    suggestedTitle={changeMessage(saved, view.schemaHasChanges)}
                    blocked={!!reason || !!schemaPreparation}
                    onReview={() => (openReview ? openReview() : undefined)}
                    onBusy={activity.hold}
                    onMoved={() => {
                      setWasMoved(true);
                      void reload();
                    }}
                    onSaved={(commit) => {
                      setDone(commit);
                      return reload();
                    }}
                  />
                )
              }
            >
              {notices}
              <SchemaProposals schema={proposed} blocked={proposalsWait} />
              <ChangeList saved={saved} sources={sources} />
              {fixedReview && (
                <Facts label="Draft">
                  <ReviewedChecks key={fixedReview} snapshotId={fixedReview} {...checks} />
                </Facts>
              )}
              {(schema?.status !== 'bound' || view.schemaHasChanges !== false) && (
                <p>
                  Schema ·{' '}
                  {schema?.status === 'unbound'
                    ? 'None, so values are not checked.'
                    : schema?.status !== 'bound'
                      ? 'Unavailable.'
                      : view.schemaHasChanges
                        ? 'Changed in this draft.'
                        : 'Base comparison unavailable.'}
                </p>
              )}
              <div className={styles.links}>
                {backToReview}
                {browse && (
                  <button type="button" className={ui.link} onClick={() => open(browse)}>
                    All content
                  </button>
                )}
                {canEdit && (
                  <button type="button" className={ui.link} onClick={() => open('edit')}>
                    Edit a field
                  </button>
                )}
                {sources.edits.length > 0 && (
                  <button type="button" className={ui.link} onClick={() => show('sources')}>
                    Sources{unverified > 0 && ` · ${unverified} not verified yet`}
                  </button>
                )}
                {view.fixedReview && (
                  <Link
                    prefetch={false}
                    className={ui.link}
                    href={workspaceReviewHref(candidate.projectId, candidate.id, {
                      branch: view.basis.refName,
                      repositoryPath: getCanonicalRepositoryPath(pathname),
                      snapshotId: view.fixedReview.snapshotId,
                      snapshotNumber: view.fixedReview.number,
                    })}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open in Reviews
                  </Link>
                )}
                {canEdit && !saving.frozen && (dirty || view.compositionRevision > 0) && (
                  <button type="button" className={ui.link} onClick={() => open('manage')}>
                    Discard or reset
                  </button>
                )}
              </div>
              <details>
                <summary>Version details</summary>
                <p>
                  Draft version {view.workspaceRevision} · Content version{' '}
                  {view.compositionRevision}
                </p>
                <div className={styles.links}>
                  <button type="button" className={ui.link} onClick={() => open('sync')}>
                    Branch {view.basis.refName}
                    {sync && (branchChanged ? ' has new commits' : ', up to date')}
                  </button>
                  <button type="button" className={ui.link} onClick={() => open(history)}>
                    Activity
                  </button>
                  {refHead && (
                    <button type="button" className={ui.link} onClick={() => open(commit(refHead))}>
                      Last commit
                    </button>
                  )}
                </div>
                {refHead === null && <p>Empty base</p>}
                {refHead && (
                  <p>
                    Base commit <code>{refHead}</code>
                  </p>
                )}
                <p>
                  Base state <code>{view.basis.baseDigest}</code>
                </p>
                {schema?.status === 'bound' && (
                  <>
                    <p>
                      Schema <code>{schema.schemaHash}</code>
                    </p>
                    <StateValueReader value={schema.definition} compact />
                  </>
                )}
              </details>
            </ToolCard>
          )
        )}
        {schemaPreparation}
        {move && (
          <DraftRootDialog
            placement={move}
            stale={!canEdit || !!reason || !matchesReviewDraft(view, move.view)}
            onClose={() => setMove(undefined)}
            onSave={(input) => activity.publish(input)}
          />
        )}
      </PanelChrome.Provider>
    </div>
  );
}
