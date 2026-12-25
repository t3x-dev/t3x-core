'use client';

import type {
  PublishWorkspaceAuthoringInput,
  ReviewSnapshotV1,
  WorkspaceAuthoringView,
} from '@t3x-dev/api-client';
import { useEffect, useMemo } from 'react';
import { useFixedReviewHref } from '@/hooks/workspaces/useFixedReviewHref';
import { previewStudioSelection } from '@/infrastructure/schemaStudio';
import {
  ensureSchemaAuthoring,
  prepareSchemaWorkspaceReview,
  readLatestSchemaWorkspaceReview,
  readSchemaWorkspaceReviewDraft,
  type SchemaWorkspaceReviewInput,
} from '@/infrastructure/schemaWorkspaceReview';
import { getSharedApiClient } from '@/infrastructure/sharedApiClient';

type ReviewAttempt = {
  key: string;
  input: SchemaWorkspaceReviewInput;
  transitionId?: string;
};

export function useSchemaReviewFlow(projectId: string, repositoryPath?: string) {
  const fixedReviewHref = useFixedReviewHref(repositoryPath);
  const scope = useMemo(
    () => ({
      projectId,
      active: true,
      generation: 0,
      attempts: new Map<string, ReviewAttempt>(),
      pending: new Map<string, { subject: string; request: Promise<string> }>(),
    }),
    [projectId]
  );
  useEffect(() => {
    scope.active = true;
    return () => {
      scope.active = false;
      scope.generation++;
      scope.attempts.clear();
      scope.pending.clear();
    };
  }, [scope]);

  return useMemo(
    () => ({
      ensureAuthoring: (workspaceId: string, expectedWorkspaceRevision?: number) =>
        ensureSchemaAuthoring(projectId, workspaceId, expectedWorkspaceRevision),
      preview: (input: Parameters<typeof previewStudioSelection>[1]) =>
        previewStudioSelection(projectId, input),
      readDraft: (workspaceId: string) => readSchemaWorkspaceReviewDraft(projectId, workspaceId),
      moveFields: (workspaceId: string, input: PublishWorkspaceAuthoringInput) =>
        getSharedApiClient().workspaces.authoring.publish(projectId, workspaceId, input),
      review: (
        workspaceId: string,
        expectedWorkspaceRevision?: number,
        adopted?: { compositionRevision: number; refHead: string | null }
      ) => {
        const subject = JSON.stringify([
          expectedWorkspaceRevision,
          adopted?.compositionRevision,
          adopted?.refHead,
        ]);
        const pending = scope.pending.get(workspaceId);
        if (pending) {
          if (pending.subject === subject) return pending.request;
          return Promise.reject(
            new Error('Review is already starting for a different Draft. Retry Review.')
          );
        }
        const generation = scope.generation;
        const assertCurrent = () => {
          if (!scope.active || generation !== scope.generation)
            throw new Error('The Schema Review context changed. Open Review again.');
        };
        const run = async () => {
          const draft = await readSchemaWorkspaceReviewDraft(projectId, workspaceId);
          assertCurrent();
          if (
            (expectedWorkspaceRevision !== undefined &&
              draft.workspaceRevision !== expectedWorkspaceRevision) ||
            (adopted &&
              (draft.compositionRevision !== adopted.compositionRevision ||
                draft.basis.refHead !== adopted.refHead))
          ) {
            throw new Error('The Draft changed. Refresh before preparing review.');
          }
          if (draft.hasChanges === false)
            throw new Error('No changes to commit. Schema and content match the Base.');
          if (
            draft.synchronization &&
            (draft.synchronization.required ||
              draft.synchronization.currentRefHead !== draft.basis.refHead)
          )
            throw new Error('The branch changed. Synchronize the Workspace before Review.');
          const key = JSON.stringify([
            draft.workspaceRevision,
            draft.compositionRevision,
            draft.basis.refName,
            draft.basis.refHead,
            draft.basis.baseDigest,
          ]);
          let attempt = scope.attempts.get(workspaceId);
          if (attempt?.key !== key) {
            scope.attempts.delete(workspaceId);
            attempt = undefined;
          }
          if (!attempt?.transitionId) {
            const latest = await readLatestSchemaWorkspaceReview(projectId, workspaceId);
            assertCurrent();
            if (
              latest?.snapshot &&
              latest.schema_review &&
              matchesDraft(latest.snapshot, projectId, workspaceId, draft)
            )
              return fixedReviewHref(latest.snapshot);
            if (!attempt) {
              attempt = {
                key,
                input: {
                  request_id: crypto.randomUUID(),
                  expected_workspace_revision: draft.workspaceRevision,
                  expected_revision: draft.compositionRevision,
                  expected_ref_head: draft.basis.refHead,
                  reason: 'Review Schema changes and the complete Workspace Draft.',
                },
              };
              scope.attempts.set(workspaceId, attempt);
            }
            const reviewed = await prepareSchemaWorkspaceReview(
              projectId,
              workspaceId,
              attempt.input
            );
            assertCurrent();
            attempt.transitionId = reviewed.view.transition_id;
          }
          const saved = await readLatestSchemaWorkspaceReview(
            projectId,
            workspaceId,
            attempt.transitionId
          );
          assertCurrent();
          if (
            !saved?.snapshot ||
            !saved.schema_review ||
            !matchesDraft(saved.snapshot, projectId, workspaceId, draft) ||
            saved.snapshot.transitionId !== attempt.transitionId
          )
            throw new Error('The saved Review is unavailable for this Draft. Retry Review.');
          return fixedReviewHref(saved.snapshot);
        };
        const request: Promise<string> = run().finally(() => {
          if (scope.pending.get(workspaceId)?.request === request)
            scope.pending.delete(workspaceId);
        });
        scope.pending.set(workspaceId, { subject, request });
        return request;
      },
    }),
    [projectId, scope, fixedReviewHref]
  );
}

function matchesDraft(
  snapshot: ReviewSnapshotV1 | undefined,
  projectId: string,
  workspaceId: string,
  draft: WorkspaceAuthoringView
) {
  return (
    snapshot?.projectId === projectId &&
    snapshot.workspaceId === workspaceId &&
    snapshot.review.precondition.workspaceRevision === draft.workspaceRevision &&
    snapshot.review.precondition.refName === draft.basis.refName &&
    snapshot.review.precondition.refHead === draft.basis.refHead
  );
}
