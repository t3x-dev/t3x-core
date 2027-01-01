import {
  type SchemaPreparationInput,
  type SchemaPreparationPreview,
  schemaPreparationKeepsContent,
} from '@t3x-dev/api-client';
import type { RequestPrincipal } from '@t3x-dev/application';
import {
  type AnyDB,
  DraftAuthoringConflictError,
  findTransitionProposalByRequest,
  findWorkspaceDraft,
  getLatestTransitionReviewSnapshot,
  type StoredTransitionReviewSnapshot,
} from '@t3x-dev/storage';
import type { Context } from 'hono';
import { requireTransitionAuthority } from './transition-authority';
import { prepareWorkspaceAuthoringReview } from './workspace-authoring-review';
import { decideWorkspaceChange } from './workspace-change-decision';
import { readWorkspaceReviewOutcome } from './workspace-review-artifacts';
import {
  prepareWorkspaceSchema,
  previewWorkspaceSchemaPreparation,
} from './workspace-schema-preparation';
import {
  canRequestWorkspaceDecision,
  resolveWorkspaceTransitionAuthority,
} from './workspace-transition-authority';

export type CommitWorkspaceDraftResult =
  | { kind: 'committed'; commit: string }
  /** The review that says why nothing was committed. */
  | { kind: 'blocked'; review: StoredTransitionReviewSnapshot | null }
  /** The schema needs answers about the values first. The draft is as it was. */
  | { kind: 'preparation'; preparation: SchemaPreparationPreview };

const DRAFT_CHANGED = 'The draft or its branch changed. Look at it and save again.';

/**
 * Checks a whole draft and commits it, in one request. It takes the same steps as a review that a
 * person opens and accepts, so nothing is committed that the review would refuse. The same request
 * sent again finds the first commit.
 */
export async function commitWorkspaceDraft(
  c: Context,
  db: AnyDB,
  input: {
    projectId: string;
    workspaceId: string;
    principal: RequestPrincipal | undefined;
    requestId: string;
    expectedWorkspaceRevision: number;
    expectedRevision: number;
    expectedRefHead: string | null;
    reason?: string;
    /** A schema that goes into the draft first. */
    schema?: SchemaPreparationInput;
  }
): Promise<CommitWorkspaceDraftResult> {
  const { projectId, workspaceId, requestId, principal } = input;
  const authority = { apiKey: principal, projectId };
  const { actor } = requireTransitionAuthority({ ...authority, scope: 'transition:propose' });
  requireTransitionAuthority({ ...authority, scope: 'transition:verify' });

  const earlier = await findTransitionProposalByRequest(db, { projectId, actor, requestId });
  if (earlier) {
    if (
      earlier.workspaceId !== workspaceId ||
      JSON.parse(earlier.requestCanonicalJson).reason !== input.reason
    )
      throw new DraftAuthoringConflictError('This save was already used for something else.');
    const review = await latestReview(db, projectId, workspaceId, earlier.transitionId);
    const commit = review && (await committedBy(db, review));
    if (commit) return { kind: 'committed', commit };
  }

  let expected = {
    expectedWorkspaceRevision: input.expectedWorkspaceRevision,
    expectedRevision: input.expectedRevision,
  };
  if (input.schema) {
    const schemaRequest = `${requestId}:schema`;
    const draft = await findWorkspaceDraft(db, projectId, workspaceId);
    const receipts = (draft?.workspace_state?.schemaPreparations ?? []) as Array<{
      requestId: string;
      workspaceRevision: number;
      compositionRevision: number;
    }>;
    let prepared = receipts.find((receipt) => receipt.requestId === schemaRequest);
    if (!prepared) {
      const { view } = await previewWorkspaceSchemaPreparation(
        c,
        db,
        projectId,
        workspaceId,
        input.schema
      );
      if (
        view.workspaceRevision !== input.expectedWorkspaceRevision ||
        view.compositionRevision !== input.expectedRevision ||
        view.refHead !== input.expectedRefHead
      )
        throw new DraftAuthoringConflictError(DRAFT_CHANGED);
      if (!schemaPreparationKeepsContent(view)) return { kind: 'preparation', preparation: view };
      const saved = await prepareWorkspaceSchema(
        c,
        db,
        projectId,
        workspaceId,
        { ...input.schema, previewHash: view.previewHash, requestId: schemaRequest },
        actor
      );
      prepared = { requestId: schemaRequest, ...saved };
    }
    expected = {
      expectedWorkspaceRevision: prepared.workspaceRevision,
      expectedRevision: prepared.compositionRevision,
    };
  }

  const { view, schemaReview } = await prepareWorkspaceAuthoringReview({
    db,
    projectId,
    workspaceId,
    requestId,
    actor,
    ...expected,
    expectedRefHead: input.expectedRefHead,
    reason: input.reason,
  });
  const { transition, transitionId, precondition } = view;
  const { policyDigest } = precondition;
  const replay = transition.mode === 'transition' ? transition.checks.replay : undefined;
  const ready =
    transition.mode === 'transition' &&
    policyDigest !== null &&
    transition.capabilities.accept.disposition === 'allowed' &&
    transition.checks.objectIntegrity === 'verified' &&
    !!replay?.outcomes.length &&
    replay.outcomes.every((outcome) => outcome === 'verified') &&
    schemaReview.base.status !== 'unknown' &&
    canRequestWorkspaceDecision(principal, projectId, 'accepted');
  if (!ready)
    return {
      kind: 'blocked',
      review: await latestReview(db, projectId, workspaceId, transitionId),
    };
  const decider = await resolveWorkspaceTransitionAuthority({
    db,
    apiKey: principal,
    projectId,
    workspaceId,
    operation: { kind: 'decide', outcome: 'accepted' },
  });
  const decided = await decideWorkspaceChange(db, {
    projectId,
    workspaceId,
    transitionId,
    outcome: 'accepted',
    precondition: { ...precondition, policyDigest },
    actor: decider.principal.actor,
    policyBinding: decider.policyBinding,
  });
  const commit = decided.reviewSnapshot.objects.commit?.digest;
  if (!commit) throw new Error('An accepted draft has no commit.');
  return { kind: 'committed', commit };
}

const latestReview = (db: AnyDB, projectId: string, workspaceId: string, transitionId: string) =>
  getLatestTransitionReviewSnapshot(db, { projectId, workspaceId, transitionId });

async function committedBy(db: AnyDB, review: StoredTransitionReviewSnapshot) {
  const { objects } = review.snapshot as { objects: { commit?: { digest: string } } };
  if (objects.commit) return objects.commit.digest;
  const outcome = await readWorkspaceReviewOutcome(db, review);
  return outcome && 'commit_digest' in outcome ? outcome.commit_digest : undefined;
}
