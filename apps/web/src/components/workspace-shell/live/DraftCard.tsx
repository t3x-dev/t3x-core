import { Braces, Check, FileDiff, GitBranch, Link2, ListChecks } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useContext, useLayoutEffect, useRef, useState } from 'react';
import { Counts } from '@/components/changes/ChangeBox';
import { ChangeRow, ChangeRows } from '@/components/changes/ChangeRow';
import { stageLabel } from '@/components/changes/ChangeStatus';
import { ChangesCard } from '@/components/changes/ChangesCard';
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
import { changeCrumbs } from '@/domain/changes/changePresentation';
import type { ItemStatus } from '@/domain/format/itemStatus';
import { changePlaces } from '@/domain/format/valueText';
import { getCanonicalRepositoryPath } from '@/domain/project/repoPath';
import { matchesReviewDraft } from '@/domain/workspaces/authoringReview';
import { authoringSemanticPath } from '@/domain/workspaces/authoringSemanticPath';
import { changeCheckRows } from '@/domain/workspaces/changeDecision';
import { composeDraftChangeCards } from '@/domain/workspaces/composeDraftChanges';
import { type DraftRootPlacement, missingDraftRoot } from '@/domain/workspaces/draftRoot';
import {
  cardChange,
  type ProposalChanges,
  proposalChanges,
} from '@/domain/workspaces/proposalChanges';
import { workspaceReviewHref } from '@/domain/workspaces/reviewNavigation';
import { getWorkspaceYOpsRootKey } from '@/domain/workspaces/yopsPaths';
import { useStudioSchemaEditCandidate } from '@/hooks/schemas/useStudioSchemaEditCandidate';
import type { ShellSave } from '@/hooks/workspaces/useShellSave';
import { useWorkspaceComposeReviewController } from '@/hooks/workspaces/useWorkspaceComposeReviewController';
import { useWorkspaceReviewSnapshot } from '@/hooks/workspaces/useWorkspaceReviewSnapshot';
import { english } from '../copy';
import type { Tool } from '../shell';
import { focusPanelTitle, PanelChrome, ToolCard } from '../ToolCard';
import { CommitNext } from './Continuation';
import { DeletionRequests, deletionRequests } from './DeletionRequests';
import brief from './DraftBrief.module.css';
import { SourcesView, useDraftSources } from './DraftSources';
import styles from './Editing.module.css';
import { editorId, LiveEditing } from './FieldEditor';
import { LiveDraft } from './LiveDraft';
import { ChangeBrief, FieldRow, ProposalList } from './ProposalChanges';
import ui from './RichMessage.module.css';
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

/** What the draft changes, by its real values. Edits that are not saved come first. */
function ChangesSummary({ saved, onOpen }: { saved: ProposalChanges; onOpen: () => void }) {
  const { inputs, items } = useContext(LiveEditing)!;
  const rows = [...proposalChanges(items.map((item) => item.card)).rows, ...saved.rows];
  const waiting = items.length + inputs.size;
  const local = waiting > 0 && <span className={brief.local}>{waiting} not saved</span>;
  return (
    <ChangesCard
      label="Changes in this draft"
      title={rows.length ? changePlaces(rows) : 'No changes yet'}
      onOpen={onOpen}
    >
      {rows.length ? (
        <ChangeBrief rows={rows} onMore={onOpen}>
          {local}
        </ChangeBrief>
      ) : (
        local && <p className={brief.waiting}>{local}</p>
      )}
    </ChangesCard>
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
    state.data?.schema_review?.contentValidation ?? state.recordedValidation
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

function ChangeList({ saved }: { saved: ProposalChanges }) {
  const { fields, inputs, items, open, preview, saving } = useContext(LiveEditing)!;
  const { canEdit, view } = useContext(LiveDraft)!;
  const stage = view.fixedReview ? 'reviewing' : 'draft';
  const editLink = (path: string) => (
    <button
      type="button"
      onClick={() => open(editorId(path))}
      aria-label={'Edit ' + (authoringSemanticPath(path) ?? path)}
    >
      Edit
    </button>
  );
  const parts = [
    [inputs.size, stageLabel('input')],
    [items.length, stageLabel('local')],
    [saved.total, stageLabel(stage)],
  ] as const;
  const stages = parts.filter(([count]) => count);
  return (
    <>
      {preview.error && <p role="alert">{preview.error}</p>}
      <ProposalList
        changes={saved}
        stage={stage}
        link={(row) => canEdit && fields.has(row.path) && editLink(row.path)}
        counts={
          <Counts
            total={inputs.size + items.length + saved.total}
            // One shared status is already on every row.
            parts={
              stages.length > 1
                ? stages.map(([count, label]) => count + ' ' + label.toLowerCase())
                : []
            }
          />
        }
      >
        {(items.length > 0 || inputs.size > 0) && (
          <ChangeRows label="Local changes">
            {[...inputs].map(([path, input]) => (
              <ChangeRow
                key={path}
                stage="input"
                kind="edited"
                crumbs={changeCrumbs(authoringSemanticPath(path) ?? path)}
                before={input.before}
                after={enteredValue(input)}
                aside={editLink(path)}
              />
            ))}
            {items.map((item) => {
              const label = authoringSemanticPath(item.card.path) ?? item.card.path;
              return (
                <FieldRow
                  key={item.id}
                  row={cardChange(item.card)}
                  stage="local"
                  link={canEdit && fields.has(item.card.path) && editLink(item.card.path)}
                  select={
                    <input
                      type="checkbox"
                      aria-label={'Save ' + label}
                      checked={item.selected}
                      disabled={saving.frozen}
                      onChange={() => saving.toggle(item.id)}
                    />
                  }
                />
              );
            })}
          </ChangeRows>
        )}
      </ProposalList>
    </>
  );
}

type Part = 'brief' | 'changes' | 'sources' | 'review';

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
  } = useContext(LiveDraft)!;
  const { dirty, inputs, items, saving, open } = useContext(LiveEditing)!;
  const panel = useContext(PanelChrome);
  // The parts of the brief open in place, with the panel's own Back between them.
  const [path, setPath] = useState<Part[]>([request.view]);
  const [asked, setAsked] = useState(request.count);
  if (asked !== request.count) {
    setAsked(request.count);
    const at = path.indexOf(request.view);
    setPath(at < 0 ? [request.view] : path.slice(0, at + 1));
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
  const settled = useRef<string>(undefined);
  const keepEdits = !!dirty || saving.frozen;
  // The person's own commit starts a new draft. Load it, so nothing still looks unfinished.
  const resolved = useCallback(
    (transitionId: string, commit?: string) => {
      resolveSnapshot(transitionId, commit);
      if (!commit || keepEdits || settled.current === commit) return;
      settled.current = commit;
      void loadLatest().catch(() => {
        // Activity owns its read error and offers to refresh.
      });
    },
    [resolveSnapshot, loadLatest, keepEdits]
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
  const changed = revision !== view.workspaceRevision || newerDraft;
  const failed = activity.error || savedSchema.error || activity.awaitingPublishRefresh;
  const blocked = branchChanged
    ? 'The branch has moved. Synchronize the draft before review.'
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
    (!hasSavedSchema && !hasChanges
      ? hasChanges === false
        ? 'No saved changes to review.'
        : 'Change status unavailable.'
      : !canEdit && (!view.fixedReview || hasSavedSchema)
        ? 'Preparing a review requires edit access.'
        : schema?.status === 'unbound' && !hasSavedSchema
          ? 'Bind a Schema before review.'
          : undefined);
  const error = preparationError || controller.error;
  const saved = proposalChanges(
    composeDraftChangeCards(view.netDiff, view.base, view.current, view.moves)
  );
  const count = inputs.size + items.length + saved.total;
  const sources = useDraftSources(candidate.projectId, candidate.id, view, activity.actions);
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
  ) : !dirty && (!reason || busy) ? (
    <button
      type="button"
      className={ui.primary}
      disabled={!!reason || !!schemaPreparation}
      onClick={() => void prepareReview()}
    >
      {preparingSchema ? 'Preparing…' : hasSavedSchema ? 'Preview Schema update' : 'Review'}
    </button>
  ) : null;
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
    hasSavedSchema ||
    undecided > 0 ||
    deletionRequests(activity).length > 0 ||
    sources.status === 'Needs decision';
  const status: ItemStatus | undefined =
    !count && !hasSavedSchema && !undecided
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
          label: path.at(-2) === 'changes' ? 'Back to Changes' : 'Back to Draft',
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
      {error && <p role="alert">{error}</p>}
      <SaveOutcome />
      {placement && (
        <p className={styles.localNotice}>
          The Schema expects content under <code>{placement.rootKey}</code>. Move the fields before
          preparing a new review.
        </p>
      )}
      {hasSavedSchema && (
        <p>
          A separate Schema edit is waiting. Preview its effect on content before including it in
          the draft.
        </p>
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
                blocked ||
                (hasSavedSchema
                  ? 'The saved Schema has changed.'
                  : invalid
                    ? 'A newer draft or review is available.'
                    : undefined),
            }}
          />
        )}
        {part === 'sources' ? (
          <SourcesView projectId={candidate.projectId} sources={sources} />
        ) : part === 'changes' ? (
          <ToolCard title="Changes" action={action} note={note}>
            {notices}
            <SchemaProposals schema={proposed} blocked={proposalsWait} />
            <ChangeList saved={saved} />
            {(schema?.status !== 'bound' || view.schemaHasChanges !== false) && (
              <p>
                Schema ·{' '}
                {schema?.status === 'unbound'
                  ? 'None bound.'
                  : schema?.status !== 'bound'
                    ? 'Unavailable.'
                    : view.schemaHasChanges
                      ? 'Changed from the draft base.'
                      : 'Base comparison unavailable.'}
              </p>
            )}
            <div className={styles.links}>
              {backToReview}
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
              <button type="button" className={ui.link} onClick={() => open(history)}>
                Activity
              </button>
              {refHead && (
                <button type="button" className={ui.link} onClick={() => open(commit(refHead))}>
                  Last commit
                </button>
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
                Draft version {view.workspaceRevision} · Content version {view.compositionRevision}
              </p>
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
        ) : (
          !reviewing && (
            <ToolCard
              title="Draft"
              status={status && <StatusLabel status={status} />}
              action={action}
              note={note}
            >
              {notices}
              <ChangesSummary saved={saved} onOpen={() => show('changes')} />
              <Facts label="Draft">
                {(undecided > 0 || view.schemaHasChanges) && (
                  <Fact
                    name="Schema"
                    value={
                      undecided
                        ? `${undecided} proposed ${undecided === 1 ? 'change' : 'changes'}`
                        : 'Changed in this draft'
                    }
                    icon={<Braces />}
                    tone="schema"
                    status={undecided ? 'Needs decision' : undefined}
                    onOpen={() => show('changes')}
                  />
                )}
                {fixedReview ? (
                  <ReviewedChecks key={fixedReview} snapshotId={fixedReview} {...checks} />
                ) : (
                  <Fact
                    name="Checks"
                    value="Run when you review"
                    icon={<ListChecks />}
                    tone="checks"
                  />
                )}
                <Fact
                  name="Sources"
                  value={sources.line}
                  icon={<Link2 />}
                  tone="sources"
                  status={sources.status}
                  onOpen={sources.edits.length ? () => show('sources') : undefined}
                />
                <Fact
                  name="Branch"
                  value={
                    view.basis.refName +
                    (branchChanged ? ' has new commits' : sync ? ', up to date' : '')
                  }
                  icon={<GitBranch />}
                  tone="branch"
                  status={branchChanged ? 'Needs decision' : undefined}
                  onOpen={() => open('sync')}
                />
              </Facts>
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
              </div>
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
