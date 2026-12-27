import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { ClipboardCheck } from 'lucide-react';
import { type ReactNode, useContext, useEffect, useState } from 'react';
import { StateValueReader } from '@/components/project/StateValueReader';
import { DraftRootDialog } from '@/components/workspaces/DraftRootDialog';
import {
  type ReviewTarget,
  useDraftReviewPreparation,
} from '@/components/workspaces/useDraftReviewPreparation';
import { WorkspaceSnapshotReview } from '@/components/workspaces/WorkspaceSnapshotReview';
import { matchesReviewDraft } from '@/domain/workspaces/authoringReview';
import { type DraftRootPlacement, missingDraftRoot } from '@/domain/workspaces/draftRoot';
import { getWorkspaceYOpsRootKey } from '@/domain/workspaces/yopsPaths';
import { useStudioSchemaEditCandidate } from '@/hooks/schemas/useStudioSchemaEditCandidate';
import { useWorkspaceComposeReviewController } from '@/hooks/workspaces/useWorkspaceComposeReviewController';
import type { TabCaption } from '../shell';
import { ToolCard } from '../ToolCard';
import { useReadingPosition } from '../useReadingPosition';
import { CommitNext } from './Continuation';
import styles from './Editing.module.css';
import { LiveEditing } from './FieldEditor';
import { LiveDraft } from './LiveDraft';
import ui from './RichMessage.module.css';

export function ReviewCard({
  inspected,
  identity,
  showCaption,
  children,
}: {
  inspected: WorkspaceAuthoringView;
  identity: string;
  showCaption?: (caption?: TabCaption) => void;
  children: ReactNode;
}) {
  const { candidate, canEdit, view, activity, revision, working, review, browse } =
    useContext(LiveDraft)!;
  const { dirty, saving, open } = useContext(LiveEditing)!;
  const [fixed, setFixed] = useState<ReviewTarget>();
  const [move, setMove] = useState<DraftRootPlacement>();
  const position = useReadingPosition();
  const reviewNumber = fixed?.number;
  const reviewing = !!fixed;
  // The tab names what it shows: a scope first, then the fixed review of it.
  useEffect(() => {
    if (!showCaption || !reviewing) return;
    const label = reviewNumber ? 'Review · #' + reviewNumber : 'Fixed review';
    showCaption({ label, detail: label });
    return () => showCaption();
  }, [reviewing, reviewNumber, showCaption]);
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
    onSnapshot: setFixed,
  });
  const {
    newerDraft,
    hasSavedSchema,
    preparingSchema,
    preparationError,
    prepareReview,
    schemaPreparation,
  } = preparation;
  const busy =
    working ||
    preparingSchema ||
    controller.isBusy ||
    savedSchema.loading ||
    activity.loading ||
    saving.busy;
  const unresolved = !!(saving.attempt || saving.restoreError || saving.restoring);
  const pending = dirty || unresolved;
  const sync = (activity.newActivity ?? view).synchronization;
  const branchChanged = sync && (sync.required || sync.currentRefHead !== view.basis.refHead);
  const moved =
    !matchesReviewDraft(view, inspected) ||
    inspected.basis.contentEpoch !== view.basis.contentEpoch;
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
  if (fixed) {
    const invalid =
      view.workspaceRevision !== fixed.workspaceRevision ||
      view.compositionRevision !== fixed.compositionRevision ||
      view.currentSchema?.schemaHash !== fixed.schemaHash ||
      view.basis.baseDigest !== fixed.baseDigest ||
      view.basis.refHead !== fixed.refHead ||
      view.basis.refName !== fixed.refName ||
      (view.fixedReview &&
        view.fixedReview.snapshotId !== fixed.snapshotId &&
        view.fixedReview.snapshotId !== fixed.previousSnapshotId);
    return (
      <WorkspaceSnapshotReview
        key={fixed.snapshotId}
        projectId={candidate.projectId}
        workspaceId={candidate.id}
        snapshotId={fixed.snapshotId}
        reviewNumber={fixed.number}
        tool={{
          hidden: false,
          target: fixed,
          syncRequired: !!branchChanged,
          refreshDraft: activity.loadLatest,
          onResolved: controller.resolveSnapshot,
          onScope: () => setFixed(undefined),
          canEdit,
          renderCommit: (hash) => (
            <CommitNext hash={hash} reviewedRevision={fixed.workspaceRevision} />
          ),
          onEdit: () => open(canEdit ? 'edit' : (browse ?? review)),
          staleReason:
            blocked ||
            (hasSavedSchema
              ? 'The saved Schema has changed.'
              : invalid
                ? 'A newer draft or review is available.'
                : undefined),
        }}
      />
    );
  }
  const schema = inspected.currentSchema;
  const inspectedRoot = schema?.bindings[0]?.rootKey;
  const placement =
    schema?.status === 'bound'
      ? missingDraftRoot(
          inspected,
          typeof inspectedRoot === 'string' && /^[a-z][a-z0-9_]*$/.test(inspectedRoot)
            ? inspectedRoot
            : getWorkspaceYOpsRootKey(candidate.schemaBindings ?? []),
          schema.definition
        )
      : undefined;
  const hasChanges =
    inspected.hasChanges ?? (inspected.netDiff.length > 0 || inspected.schemaHasChanges);
  const reason =
    blocked ||
    (moved
      ? 'This scope is for an earlier draft.'
      : !hasSavedSchema && !hasChanges
        ? hasChanges === false
          ? 'No saved changes to review.'
          : 'Change status unavailable.'
        : !canEdit && (!view.fixedReview || hasSavedSchema)
          ? 'Preparing a snapshot requires edit access.'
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
  return (
    <ToolCard
      action={
        <div className={styles.actions}>
          <span>{reason ?? 'Checks and decisions apply only to the fixed snapshot.'}</span>
          {pending && canEdit ? (
            <button type="button" className={ui.link} onClick={() => open('save')}>
              {unresolved ? 'Check save status' : 'Review local changes'}
            </button>
          ) : branchChanged ? (
            <button type="button" className={ui.link} onClick={() => open('sync')}>
              View branch changes
            </button>
          ) : !pending && !branchChanged && (changed || failed || error) ? (
            <button type="button" className={ui.link} disabled={busy} onClick={refresh}>
              Reload draft and Schema
            </button>
          ) : moved && !branchChanged ? (
            <button type="button" className={ui.link} onClick={() => open(review)}>
              Open latest scope
            </button>
          ) : placement && !reason && canEdit ? (
            <button type="button" className={ui.primary} onClick={() => setMove(placement)}>
              Preview field move
            </button>
          ) : !reason || busy ? (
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
                    ? 'Open fixed review'
                    : 'Prepare fixed review'}
            </button>
          ) : null}
        </div>
      }
    >
      <div className={ui.reader} ref={position}>
        <div>
          <h2>
            <ClipboardCheck aria-hidden="true" size={20} />
            Review scope
          </h2>
          <p className={ui.identity}>{identity}</p>
          {error && <p role="alert">{error}</p>}
          {dirty && !unresolved && (
            <p className={styles.localNotice}>Local edits are outside this review.</p>
          )}
          <h3>Saved content</h3>
          {placement && (
            <p className={styles.localNotice}>
              The Schema expects content under <code>{placement.rootKey}</code>. Move the fields
              before preparing a new review.
            </p>
          )}
          {children}
          <h3>Schema</h3>
          <p>
            {inspected.schemaHasChanges
              ? 'Changed from the draft base.'
              : inspected.schemaHasChanges === false
                ? 'Unchanged from the draft base.'
                : 'Base comparison unavailable.'}
          </p>
          {schema?.status === 'bound' ? (
            <details>
              <summary>Bound definition · {schema.schemaHash?.slice(0, 15)}</summary>
              <code>{schema.schemaHash}</code>
              <StateValueReader value={schema.definition} compact />
            </details>
          ) : (
            <p>{schema?.status === 'unbound' ? 'No Schema bound.' : 'Binding unavailable.'}</p>
          )}
          {hasSavedSchema && !moved && (
            <p>
              A separate Schema edit is waiting. Preview its effect on content before including it
              in the draft.
            </p>
          )}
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
  );
}
