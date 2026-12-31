import type {
  ReviewSnapshotV1,
  SchemaPreparationTarget,
  WorkspaceAuthoringView,
} from '@t3x-dev/api-client';
import { useEffect, useRef, useState } from 'react';
import {
  SchemaContentPreparationDialog,
  type SchemaTargetInfo,
} from '@/components/schemas/SchemaContentPreparationDialog';
import { matchesReviewDraft } from '@/domain/workspaces/authoringReview';
import { hasUnappliedSchemaEdit } from '@/domain/workspaces/schemaBindings';
import type { useStudioSchemaEditCandidate } from '@/hooks/schemas/useStudioSchemaEditCandidate';
import type { useComposeActivity } from '@/hooks/workspaces/useComposeActivity';
import {
  REVIEW_DRAFT_CHANGED,
  type WorkspaceComposeReviewController,
} from '@/hooks/workspaces/useWorkspaceComposeReviewController';
import { useWorkspaceSchemaEditingRequests } from '@/hooks/workspaces/useWorkspaceSchemaEditingRequests';

export type ReviewTarget = {
  snapshotId: string;
  number?: string;
  previousSnapshotId?: string;
  schemaHash?: string | null;
  baseDigest: WorkspaceAuthoringView['basis']['baseDigest'];
  workspaceRevision: number;
  compositionRevision: number;
  refName: string;
  refHead: string | null;
};

export function reviewTarget(
  view: WorkspaceAuthoringView,
  fixed: { snapshotId: string; number?: string }
): ReviewTarget {
  return {
    snapshotId: fixed.snapshotId,
    number: fixed.number,
    previousSnapshotId: view.fixedReview?.snapshotId,
    schemaHash: view.currentSchema?.schemaHash,
    baseDigest: view.basis.baseDigest,
    workspaceRevision: view.workspaceRevision,
    compositionRevision: view.compositionRevision,
    refName: view.basis.refName,
    refHead: view.basis.refHead,
  };
}

export type DraftReviewInputs = {
  controller: WorkspaceComposeReviewController;
  activity: ReturnType<typeof useComposeActivity>;
  savedSchema: ReturnType<typeof useStudioSchemaEditCandidate>;
};

export function useDraftReviewPreparation({
  activity,
  controller,
  savedSchema,
  onSnapshot,
  guardNavigation = (open) => open(),
}: DraftReviewInputs & {
  onSnapshot: (target: ReviewTarget) => void;
  guardNavigation?: (open: () => void) => void;
}) {
  const authoring = activity.view;
  const newerRevision =
    activity.newActivity && activity.newActivity.workspaceRevision !== authoring?.workspaceRevision
      ? activity.newActivity.workspaceRevision
      : authoring && (controller.candidate.revision ?? -1) > authoring.workspaceRevision
        ? controller.candidate.revision
        : undefined;
  const newerDraft =
    newerRevision !== undefined ||
    Boolean(
      activity.newActivity ||
        (authoring?.synchronization &&
          (authoring.synchronization.required ||
            authoring.synchronization.currentRefHead !== authoring.basis.refHead))
    );
  const reviewMounted = useRef(true);
  useEffect(() => {
    reviewMounted.current = true;
    return () => {
      reviewMounted.current = false;
    };
  }, []);
  const schemaRequests = useWorkspaceSchemaEditingRequests(
    controller.candidate.projectId,
    controller.candidate.id
  );
  const hasSavedSchema =
    !newerDraft &&
    hasUnappliedSchemaEdit(
      savedSchema.candidate,
      controller.candidate,
      authoring?.currentSchema?.schemaHash
    );
  const [preparationError, setPreparationError] = useState<string>();
  const [preparingSchema, setPreparingSchema] = useState(false);
  const preparationBusy = useRef(false);
  const [schemaPreparation, setSchemaPreparation] = useState<{
    revision: number;
    compositionRevision: number;
    refHead: string | null;
    target: SchemaPreparationTarget;
    /** The schema before the change that waits. */
    before: SchemaTargetInfo;
  }>();
  const prepareSnapshot = async (inspected: WorkspaceAuthoringView) => {
    let prepared: ReviewSnapshotV1 | undefined;
    await controller.prepareReview((snapshot) => {
      prepared = snapshot;
    }, inspected);
    if (!prepared || !reviewMounted.current) return false;
    if (
      prepared.projectId !== controller.candidate.projectId ||
      prepared.workspaceId !== controller.candidate.id
    )
      throw new Error(REVIEW_DRAFT_CHANGED);
    const target = reviewTarget(inspected, prepared);
    guardNavigation(() => onSnapshot(target));
    return true;
  };
  /** A Schema edit that waits is only looked at when the person asks to add it to the draft. */
  const prepareReview = async ({
    reuse = authoring?.fixedReview?.snapshotId,
    withSchema = false,
  }: {
    reuse?: string | false;
    withSchema?: boolean;
  } = {}) => {
    if (preparationBusy.current || controller.isBusy || savedSchema.loading || savedSchema.error)
      return;
    if (newerDraft) {
      setPreparationError(REVIEW_DRAFT_CHANGED);
      return;
    }
    if (!authoring || activity.loading || activity.error || activity.awaitingPublishRefresh) {
      setPreparationError('Load the saved Draft before preparing Review.');
      return;
    }
    preparationBusy.current = true;
    setPreparingSchema(true);
    setPreparationError(undefined);
    try {
      if (withSchema) {
        if (!reviewMounted.current) return;
        const latest = await schemaRequests.read();
        if (!reviewMounted.current) return;
        if (latest.unapplied && latest.edit) {
          const workspace = latest.preview.workspace;
          if (workspace?.revision !== authoring.workspaceRevision)
            throw new Error(REVIEW_DRAFT_CHANGED);
          if (
            !hasSavedSchema ||
            latest.edit.candidateId !== savedSchema.candidate?.candidateId ||
            latest.edit.revision !== savedSchema.candidate?.revision
          ) {
            throw new Error(
              'The saved Schema candidate changed. Load the latest Draft and Schema.'
            );
          }
          const target: SchemaPreparationTarget = {
            kind: 'studio',
            candidateIds: latest.candidateIds,
            reviewHash: latest.preview.reviewHash,
            schemaEditCandidate: {
              candidateId: latest.edit.candidateId,
              revision: latest.edit.revision,
            },
          };
          const inspectMigration = () =>
            setSchemaPreparation({
              target,
              revision: authoring.workspaceRevision,
              compositionRevision: authoring.compositionRevision,
              refHead: authoring.basis.refHead,
              before: {
                branch: controller.candidate.targetBranch,
                priorHash:
                  authoring.currentSchema?.status === 'unbound'
                    ? null
                    : authoring.currentSchema?.schemaHash,
                priorDefinition: authoring.currentSchema?.definition,
              },
            });
          guardNavigation(inspectMigration);
          return;
        }
        throw new Error('The saved Schema candidate changed. Load the latest Draft and Schema.');
      }
      if (!reviewMounted.current) return;
      if (reuse) {
        const current = await activity.readCurrentDraft();
        if (!reviewMounted.current) return;
        if (
          !matchesReviewDraft(current, authoring) ||
          current.hasChanges === false ||
          current.fixedReview?.snapshotId !== reuse
        ) {
          throw new Error(REVIEW_DRAFT_CHANGED);
        }
        const target = reviewTarget(current, current.fixedReview);
        guardNavigation(() => onSnapshot(target));
        return;
      }
      await prepareSnapshot(authoring);
    } catch (cause) {
      if (reviewMounted.current)
        setPreparationError(cause instanceof Error ? cause.message : 'Could not prepare Review.');
    } finally {
      preparationBusy.current = false;
      if (reviewMounted.current) setPreparingSchema(false);
    }
  };

  return {
    newerRevision,
    newerDraft,
    hasSavedSchema,
    preparingSchema,
    preparationError,
    setPreparationError,
    prepareReview,
    schemaPreparation: schemaPreparation ? (
      <SchemaContentPreparationDialog
        projectId={controller.candidate.projectId}
        workspaceId={controller.candidate.id}
        revision={schemaPreparation.revision}
        inspectedDraft={schemaPreparation}
        target={schemaPreparation.target}
        targetInfo={schemaPreparation.before}
        open
        next="review"
        onOpenChange={(open) => {
          if (!open) setSchemaPreparation(undefined);
        }}
        onPrepared={async (receipt) => {
          if (!reviewMounted.current) return;
          // The page reads the draft by itself too. When that read replaces this one, ask again.
          const savedDraft = (await activity.loadLatest()) ?? (await activity.readCurrentDraft());
          if (!reviewMounted.current) return;
          if (
            savedDraft.workspaceRevision !== receipt.workspaceRevision ||
            savedDraft.compositionRevision !== receipt.compositionRevision ||
            savedDraft.basis.refHead !== receipt.refHead ||
            savedDraft.synchronization?.required ||
            (savedDraft.synchronization &&
              savedDraft.synchronization.currentRefHead !== receipt.refHead) ||
            savedDraft.hasChanges === false
          ) {
            throw new Error(REVIEW_DRAFT_CHANGED);
          }
          if (!(await prepareSnapshot(savedDraft)) && reviewMounted.current)
            throw new Error('The Draft was saved. Retry opening its fixed Review.');
        }}
      />
    ) : null,
  };
}
