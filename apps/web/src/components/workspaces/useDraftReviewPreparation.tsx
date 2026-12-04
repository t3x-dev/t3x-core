import type {
  ReviewSnapshotV1,
  SchemaPreparationTarget,
  WorkspaceAuthoringView,
} from '@t3x-dev/api-client';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { SchemaContentPreparationDialog } from '@/components/schemas/SchemaContentPreparationDialog';
import { getCanonicalRepositoryPath } from '@/domain/project/repoPath';
import { matchesReviewDraft } from '@/domain/workspaces/authoringReview';
import { workspaceReviewHref } from '@/domain/workspaces/reviewNavigation';
import { hasUnappliedSchemaEdit } from '@/domain/workspaces/schemaBindings';
import type { useStudioSchemaEditCandidate } from '@/hooks/schemas/useStudioSchemaEditCandidate';
import type { useComposeActivity } from '@/hooks/workspaces/useComposeActivity';
import { useFixedReviewHref } from '@/hooks/workspaces/useFixedReviewHref';
import {
  REVIEW_DRAFT_CHANGED,
  type WorkspaceComposeReviewController,
} from '@/hooks/workspaces/useWorkspaceComposeReviewController';
import { useWorkspaceSchemaEditingRequests } from '@/hooks/workspaces/useWorkspaceSchemaEditingRequests';

export type DraftReviewInputs = {
  controller: WorkspaceComposeReviewController;
  activity: ReturnType<typeof useComposeActivity>;
  savedSchema: ReturnType<typeof useStudioSchemaEditCandidate>;
};

export function useDraftReviewPreparation({
  activity,
  controller,
  savedSchema,
  pane,
  fromCompose = false,
  guardNavigation = (open) => open(),
}: DraftReviewInputs & {
  pane: string;
  fromCompose?: boolean;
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
  const router = useRouter();
  const repositoryPath = getCanonicalRepositoryPath(usePathname());
  const fixedReviewHref = useFixedReviewHref(repositoryPath);
  const navigate = (href: string) =>
    guardNavigation(() =>
      fromCompose ? router.push(href, { scroll: false }) : router.replace(href, { scroll: false })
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
  }>();
  const prepareSnapshot = async (inspected: WorkspaceAuthoringView) => {
    let prepared: ReviewSnapshotV1 | undefined;
    await controller.prepareReview((snapshot) => {
      prepared = snapshot;
    }, inspected);
    if (!prepared || !reviewMounted.current) return false;
    const href = await fixedReviewHref(prepared, pane);
    if (!reviewMounted.current) return false;
    navigate(href);
    return true;
  };
  const prepareReview = async () => {
    if (preparationBusy.current || controller.isBusy || savedSchema.loading || savedSchema.error)
      return;
    if (newerDraft) {
      setPreparationError(REVIEW_DRAFT_CHANGED);
      return;
    }
    if (!authoring || activity.loading || activity.awaitingPublishRefresh) {
      setPreparationError('Load the saved Draft before preparing Review.');
      return;
    }
    preparationBusy.current = true;
    setPreparingSchema(true);
    setPreparationError(undefined);
    try {
      if (await schemaRequests.hasPendingEdit()) {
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
            });
          guardNavigation(inspectMigration);
          return;
        }
        throw new Error('The saved Schema candidate changed. Load the latest Draft and Schema.');
      }
      if (hasSavedSchema)
        throw new Error('The saved Schema candidate changed. Load the latest Draft and Schema.');
      if (!reviewMounted.current) return;
      if (fromCompose && authoring.fixedReview) {
        const current = await activity.readCurrentDraft();
        if (!reviewMounted.current) return;
        if (
          !matchesReviewDraft(current, authoring) ||
          current.fixedReview?.snapshotId !== authoring.fixedReview.snapshotId
        ) {
          throw new Error(REVIEW_DRAFT_CHANGED);
        }
        navigate(
          workspaceReviewHref(controller.candidate.projectId, controller.candidate.id, {
            snapshotId: current.fixedReview.snapshotId,
            snapshotNumber: current.fixedReview.number,
            repositoryPath: current.fixedReview.number ? repositoryPath : undefined,
            branch: current.basis.refName,
            pane,
          })
        );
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
        open
        continueToReview
        onOpenChange={(open) => {
          if (!open) setSchemaPreparation(undefined);
        }}
        onPrepared={async (receipt) => {
          if (!reviewMounted.current) return;
          const savedDraft = await activity.loadLatest();
          if (!reviewMounted.current) return;
          if (
            !savedDraft ||
            savedDraft.workspaceRevision !== receipt.workspaceRevision ||
            savedDraft.compositionRevision !== receipt.compositionRevision ||
            savedDraft.basis.refHead !== receipt.refHead ||
            savedDraft.synchronization?.required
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
