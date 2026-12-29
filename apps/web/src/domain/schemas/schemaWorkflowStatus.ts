import type {
  SchemaPreparationPreview,
  StudioPreview,
  WorkspaceAuthoringView,
  WorkspaceTransitionReviewSnapshotEnvelope,
} from '@t3x-dev/api-client';
import { canonicalJson } from '@t3x-dev/yops/canonical';

/** Presentation only. Adoption still requires the server's exact Review precondition. */
export function schemaWorkflowStatus({
  draft,
  preview,
  latest,
  hasDefinition,
}: {
  draft?: WorkspaceAuthoringView;
  preview?: StudioPreview;
  latest?: WorkspaceTransitionReviewSnapshotEnvelope | null;
  hasDefinition: boolean;
}) {
  const currentSchema = draft?.currentSchema;
  const bindingHash = preview?.workspace?.binding?.schemaHash;
  // The authoring view owns the effective contract. A validation gap describes
  // content readiness, not a change, and a preview's diff can predate preparation.
  const definitionChanged =
    currentSchema?.status === 'bound' && currentSchema.schemaHash
      ? currentSchema.schemaHash !== preview?.schemaHash
      : currentSchema?.status === 'unbound'
        ? true
        : typeof bindingHash === 'string'
          ? bindingHash !== preview?.schemaHash
          : preview?.workspace?.binding === null || !!preview?.workspace?.changes.length;
  const candidateChanged = Boolean(hasDefinition && preview?.workspace && definitionChanged);
  const hasChanges = candidateChanged || draft?.hasChanges === true;
  const snapshot = latest?.snapshot;
  const precondition = snapshot?.review.precondition;
  const sameBase = Boolean(
    draft &&
      precondition &&
      precondition.refName === draft.basis.refName &&
      precondition.refHead === draft.basis.refHead
  );
  const frozen = latest?.schema_review;
  const sameContent = Boolean(
    sameBase &&
      frozen &&
      draft?.current !== undefined &&
      preview &&
      frozen.draft.status === 'bound' &&
      frozen.draft.schemaHash === preview.schemaHash &&
      canonicalJson(frozen.draftContent) === canonicalJson(draft.current)
  );
  const sameRevision = Boolean(
    frozen &&
      sameBase &&
      !candidateChanged &&
      precondition?.workspaceRevision === draft?.workspaceRevision
  );
  const transition = snapshot?.transition;
  const hasRejection = Boolean(
    transition?.mode === 'transition' &&
      transition.decision.observation === 'supplied' &&
      transition.decision.outcome === 'rejected'
  );
  // An old rejection can describe unchanged content; an undecided old snapshot
  // cannot authorize a newer revision, even when the content matches.
  const matchesReview = sameRevision || (hasRejection && sameContent);
  const rejected = matchesReview && hasRejection;
  return {
    candidateChanged,
    hasChanges,
    matchesReview,
    rejected,
    hasNewChanges: hasChanges && !matchesReview,
  };
}

/** Only an exact, fully checked preview without a Content decision can skip migration. */
export function schemaPreparationKeepsContent(preview: SchemaPreparationPreview) {
  const schemaOnly = preview.contentValidation === 'not_applicable';
  const impact = preview.impact;
  return (
    preview.valid &&
    preview.ready &&
    preview.canPrepare &&
    !preview.issues.length &&
    impact.canAdopt &&
    impact.content.source !== 'unavailable' &&
    (schemaOnly || (impact.content.valid === true && impact.content.ready === true)) &&
    (impact.status === 'safe' || (schemaOnly && impact.status === 'needs_input')) &&
    impact.items.every(
      (item) =>
        !item.affectedPaths.length &&
        (item.kind === 'safe_change' ||
          item.kind === 'safe_addition' ||
          (schemaOnly && item.kind === 'needs_input'))
    ) &&
    canonicalJson(preview.before) === canonicalJson(preview.after)
  );
}

export function assertSchemaPreparationDraft(
  preview: SchemaPreparationPreview,
  revision: number,
  inspected?: { compositionRevision: number; refHead: string | null }
) {
  if (
    preview.workspaceRevision !== revision ||
    (inspected &&
      (preview.compositionRevision !== inspected.compositionRevision ||
        preview.refHead !== inspected.refHead))
  ) {
    throw new Error('The Draft or branch changed. Reopen the latest Draft before applying Schema.');
  }
}
