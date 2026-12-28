import { Check, FileDiff } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ChangeRow, ChangeRows } from '@/components/changes/ChangeRow';
import { stageLabel } from '@/components/changes/ChangeStatus';
import { StateValueReader } from '@/components/project/StateValueReader';
import { DraftRootDialog } from '@/components/workspaces/DraftRootDialog';
import {
  type ReviewTarget,
  useDraftReviewPreparation,
} from '@/components/workspaces/useDraftReviewPreparation';
import { WorkspaceSnapshotReview } from '@/components/workspaces/WorkspaceSnapshotReview';
import { changeCrumbs } from '@/domain/changes/changePresentation';
import { getCanonicalRepositoryPath } from '@/domain/project/repoPath';
import { authoringSemanticPath, matchesReviewDraft } from '@/domain/workspaces/authoringReview';
import { composeDraftChangeCards } from '@/domain/workspaces/composeDraftChanges';
import { type DraftRootPlacement, missingDraftRoot } from '@/domain/workspaces/draftRoot';
import { cardChange, proposalChanges } from '@/domain/workspaces/proposalChanges';
import { workspaceReviewHref } from '@/domain/workspaces/reviewNavigation';
import { getWorkspaceYOpsRootKey } from '@/domain/workspaces/yopsPaths';
import { useStudioSchemaEditCandidate } from '@/hooks/schemas/useStudioSchemaEditCandidate';
import type { ShellSave } from '@/hooks/workspaces/useShellSave';
import { useWorkspaceComposeReviewController } from '@/hooks/workspaces/useWorkspaceComposeReviewController';
import { english } from '../copy';
import type { TabCaption, Tool } from '../shell';
import { ToolCard } from '../ToolCard';
import { useReadingPosition } from '../useReadingPosition';
import { CommitNext } from './Continuation';
import styles from './Editing.module.css';
import { editorId, LiveEditing } from './FieldEditor';
import { LiveDraft } from './LiveDraft';
import { Counts, FieldRow, ProposalList } from './ProposalChanges';
import ui from './RichMessage.module.css';
import { SaveFailureDetails } from './SaveFailureDetails';

export const changesId = 'changes';

/** Every change on this draft, from an edit that is not saved yet to its commit. */
export function changesTool(unsaved: number, unknown = false, count = 0): Tool {
  return {
    id: changesId,
    // Older links name the separate save card. They open the same list.
    aliases: ['save'],
    label: 'Changes',
    nav: { label: 'Changes', count },
    icon: FileDiff,
    tone: 'teal',
    entries: [
      { section: 'common', keywords: 'view compare diff save local unsaved draft review commit' },
      ...(unknown
        ? [{ section: 'current' as const, label: 'Check save status' }]
        : unsaved
          ? [{ section: 'current' as const, label: 'Changes · ' + unsaved + ' not saved' }]
          : []),
    ],
    render: ({ showCaption }) => <ChangesCard showCaption={showCaption} />,
  };
}

/** Text still in the editor may not be valid yet. Show it as the field's own type when it is. */
function enteredValue({ before, raw }: { before: unknown; raw: string }) {
  if (typeof before === 'number' && raw.trim() && Number.isFinite(Number(raw))) return Number(raw);
  return raw;
}

function savingAction(saving: ShellSave, count: number): ReactNode {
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
  const { attempt, busy, canSave, checking, selected } = saving;
  if (saving.restoring) return <span>Checking the original save…</span>;
  const left = count - selected.length;
  return (
    <>
      <span>
        {attempt
          ? 'Original save · ' + attempt.input.operations.length + ' selected'
          : selected.length + ' selected' + (left ? ' · ' + left + ' not selected' : '')}
      </span>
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

function ChangeList() {
  const { fields, inputs, items, open, preview, saving } = useContext(LiveEditing)!;
  const { canEdit, view } = useContext(LiveDraft)!;
  const saved = proposalChanges(
    composeDraftChangeCards(view.netDiff, view.base, view.current, view.moves)
  );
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
                link={editLink(path)}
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

export function ChangesCard({ showCaption }: { showCaption?: (caption?: TabCaption) => void }) {
  const { candidate, canEdit, view, activity, revision, working, browse, commit, listRequest } =
    useContext(LiveDraft)!;
  const { dirty, items, saving, open } = useContext(LiveEditing)!;
  // The review stays mounted behind the list, so a decision in progress keeps its result.
  const [fixed, setFixed] = useState<{ target: ReviewTarget; opened: number }>();
  const pathname = usePathname();
  const [reading, setReading] = useState(false);
  const [move, setMove] = useState<DraftRootPlacement>();
  const position = useReadingPosition();
  const target = fixed?.target;
  const reviewNumber = target?.number;
  const reviewLabel = reviewNumber ? 'Review · #' + reviewNumber : 'Review';
  const reviewing = !!target && reading;
  // A link to the changes always lands on the list, even when this tab last showed a review.
  useEffect(() => {
    if (listRequest) setReading(false);
  }, [listRequest]);
  useEffect(() => {
    if (!showCaption || !reviewing) return;
    showCaption({ label: reviewLabel, detail: reviewLabel });
    return () => showCaption();
  }, [reviewing, reviewLabel, showCaption]);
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
      setReading(true);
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
  const refresh = () => {
    preparation.setPreparationError(undefined);
    controller.clearPreparationError();
    void savedSchema.refresh();
    activity.refresh();
  };
  const savingFirst = items.length > 0 || unresolved || saving.busy || saving.refreshPending;
  const action = savingFirst ? (
    savingAction(saving, items.length)
  ) : (
    <>
      <span>{reason ?? 'Next, check these changes and decide.'}</span>
      {branchChanged ? (
        <button type="button" className={ui.primary} onClick={() => open('sync')}>
          View branch changes
        </button>
      ) : !dirty && (changed || failed || error) ? (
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
          {preparingSchema
            ? 'Preparing…'
            : hasSavedSchema
              ? 'Preview Schema update'
              : view.fixedReview
                ? 'Open review'
                : 'Prepare review'}
        </button>
      ) : null}
    </>
  );
  const { refHead } = view.basis;
  return (
    <>
      {target && (
        <WorkspaceSnapshotReview
          key={target.snapshotId + ':' + fixed.opened}
          projectId={candidate.projectId}
          workspaceId={candidate.id}
          snapshotId={target.snapshotId}
          reviewNumber={target.number}
          tool={{
            hidden: !reading,
            target,
            syncRequired: !!branchChanged,
            refreshDraft: activity.loadLatest,
            onResolved: resolved,
            onScope: () => setReading(false),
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
      {!reviewing && (
        <ToolCard action={<div className={styles.actions}>{action}</div>}>
          <div className={ui.reader} ref={position}>
            <div>
              <h2>
                <FileDiff aria-hidden="true" size={20} />
                Changes
              </h2>
              <p className={ui.identity}>Draft on {view.basis.refName}</p>
              {error && <p role="alert">{error}</p>}
              <SaveOutcome />
              {placement && (
                <p className={styles.localNotice}>
                  The Schema expects content under <code>{placement.rootKey}</code>. Move the fields
                  before preparing a new review.
                </p>
              )}
              <ChangeList />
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
              {hasSavedSchema && (
                <p>
                  A separate Schema edit is waiting. Preview its effect on content before including
                  it in the draft.
                </p>
              )}
              <div className={styles.links}>
                {target && (
                  <button type="button" className={ui.link} onClick={() => setReading(true)}>
                    Back to {reviewNumber ? 'review #' + reviewNumber : 'review'}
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
                  Draft version {view.workspaceRevision} · Content version{' '}
                  {view.compositionRevision}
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
            </div>
          </div>
          {schemaPreparation}
          {move && (
            <DraftRootDialog
              placement={move}
              stale={!canEdit || !!reason || !matchesReviewDraft(view, move.view)}
              onClose={() => setMove(undefined)}
              onSave={(input) => activity.publish(input)}
            />
          )}
        </ToolCard>
      )}
    </>
  );
}
