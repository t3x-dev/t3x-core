import type { ReviewSnapshotV1 } from '@t3x-dev/api-client';
import type { TransitionViewV1 } from '@t3x-dev/core';
import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { workspaceCommitBlocker } from '@/domain/workspaces/changeDecision';
import { dispatchCommitCreated } from '@/hooks/commits/commitEvents';
import { useSessionUserId } from '@/hooks/shared/useSession';
import {
  getSessionReadEpoch,
  getSessionUserId,
  subscribeSessionReadInvalidation,
} from '@/infrastructure/session';
import type {
  WorkspaceTransitionDecisionResponse,
  WorkspaceTransitionOutcome,
  WorkspaceTransitionPrecondition,
  WorkspaceTransitionReviewSnapshotResponse,
} from '@/infrastructure/workspaces';
import {
  decideWorkspaceTransition,
  fetchLatestWorkspaceTransitionReviewSnapshot,
  fetchWorkspaceTransitionReviewSnapshot,
} from '@/queries/workspaces';
import type { WorkspaceCandidate } from '@/types/workspaces';

type DecisionRequest = Parameters<typeof decideWorkspaceTransition>[2];

export interface WorkspaceReviewDecisionRecovery {
  outcome: WorkspaceTransitionOutcome;
  decisionReason?: string;
}

export interface WorkspaceReviewSnapshotState {
  data: WorkspaceTransitionReviewSnapshotResponse | null;
  laterResult?: WorkspaceTransitionReviewSnapshotResponse;
  deciding: boolean;
  error: string | null;
  loading: boolean;
  latestUnavailable?: boolean;
  recovery?: WorkspaceReviewDecisionRecovery;
}

export interface WorkspaceReviewSnapshotCommitResult {
  commitId: string;
  workspace: WorkspaceCandidate;
}

interface WorkspaceReviewSnapshotController {
  decide: (
    outcome: WorkspaceTransitionOutcome,
    decisionReason?: string
  ) => Promise<WorkspaceReviewSnapshotCommitResult | null>;
  load: (signal?: AbortSignal) => Promise<void>;
  overrideReason: string;
  setOverrideReason: Dispatch<SetStateAction<string>>;
  state: WorkspaceReviewSnapshotState;
  retryDecision?: () => Promise<WorkspaceReviewSnapshotCommitResult | null>;
}

const initialState: WorkspaceReviewSnapshotState = {
  data: null,
  deciding: false,
  error: null,
  loading: true,
};
const recoveryMessage =
  'The decision result is not confirmed. Refresh its result or retry the original decision.';

export function useWorkspaceReviewSnapshot(
  projectId: string,
  workspaceId: string,
  snapshotId: string
): WorkspaceReviewSnapshotController {
  const userId = useSessionUserId();
  const scope = JSON.stringify([userId, projectId, workspaceId, snapshotId]);
  const activeScope = useRef(scope);
  activeScope.current = scope;
  const epoch = useRef(0);
  const operation = useRef(0);
  const mounted = useRef(false);
  const reading = useRef(false);
  const deciding = useRef(false);
  const pendingDecision = useRef<{
    request: DecisionRequest;
    submittedFrom?: ReviewSnapshotV1;
  } | null>(null);
  const [stored, setStored] = useState({ scope, value: initialState });
  const state = stored.scope === scope ? stored.value : initialState;
  const [overrideReason, setOverrideReason] = useState('');

  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (
        !mounted.current ||
        activeScope.current !== scope ||
        deciding.current ||
        getSessionUserId() !== userId
      )
        return;
      const currentEpoch = epoch.current;
      const token = ++operation.current;
      const isCurrent = () =>
        mounted.current &&
        activeScope.current === scope &&
        epoch.current === currentEpoch &&
        operation.current === token &&
        getSessionUserId() === userId &&
        !signal?.aborted;
      reading.current = true;
      setStored((current) => ({
        scope,
        value: {
          ...(current.scope === scope ? current.value : initialState),
          error: null,
          loading: true,
        },
      }));
      let fixed: WorkspaceTransitionReviewSnapshotResponse | null = null;
      try {
        const pinned = await fetchWorkspaceTransitionReviewSnapshot(
          projectId,
          workspaceId,
          snapshotId,
          signal
        );
        if (!isCurrent()) return;
        assertSnapshotScope(pinned, projectId, workspaceId, pinned.transition_id);
        if (pinned.snapshot.snapshotId !== snapshotId)
          throw new Error('The response belongs to a different Review snapshot.');
        fixed = pinned;
        if (!pendingDecision.current) {
          const request = readDecisionRecovery(projectId, workspaceId, fixed.transition_id);
          if (request) pendingDecision.current = { request };
        }
        const confirmRecovery = (result: WorkspaceTransitionReviewSnapshotResponse) => {
          const pending = pendingDecision.current;
          if (pending && isFinalSnapshot(result)) {
            // A storage-only recovery has no proof of which session submitted it.
            if (pending.submittedFrom) {
              assertSameReviewedSubject(pending.submittedFrom, result.snapshot);
              announceCommit(projectId, result, pending.request);
            }
            pendingDecision.current = null;
            writeDecisionRecovery(projectId, workspaceId, pinned.transition_id, null);
          }
        };
        confirmRecovery(pinned);
        setStored((current) =>
          current.scope === scope && !current.value.data
            ? { scope, value: { ...current.value, data: pinned } }
            : current
        );
        const latest = await fetchLatestWorkspaceTransitionReviewSnapshot(
          projectId,
          workspaceId,
          fixed.transition_id
        );
        if (!isCurrent()) return;
        assertSnapshotScope(latest, projectId, workspaceId, fixed.transition_id);
        assertSameReviewedSubject(fixed.snapshot, latest.snapshot);
        confirmRecovery(latest);
        setStored({
          scope,
          value: {
            data: withLatestOutcome(pinned, latest),
            laterResult: latest.snapshot.snapshotId === snapshotId ? undefined : latest,
            deciding: false,
            error: pendingDecision.current ? recoveryMessage : null,
            loading: false,
            ...(pendingDecision.current
              ? { recovery: recoverySummary(pendingDecision.current.request) }
              : {}),
          },
        });
      } catch (error) {
        if (!isCurrent()) return;
        setStored((current) => {
          const previous = current.scope === scope ? current.value : undefined;
          const cached = previous?.data;
          const data =
            fixed && cached && !fixed.recorded_outcome
              ? withLatestOutcome(fixed, cached)
              : (fixed ?? cached ?? null);
          const later = previous?.laterResult;
          // A cached, incomplete successor cannot override a newly confirmed Decision or Commit.
          const keepLater =
            later &&
            (!data?.recorded_outcome || (!isFinalSnapshot(data) && isFinalSnapshot(later)));
          return {
            scope,
            value: {
              data,
              laterResult: keepLater ? later : undefined,
              deciding: false,
              error: error instanceof Error ? error.message : 'Unable to load the change review.',
              loading: false,
              latestUnavailable: true,
              ...(pendingDecision.current
                ? { recovery: recoverySummary(pendingDecision.current.request) }
                : {}),
            },
          };
        });
      } finally {
        if (isCurrent()) reading.current = false;
      }
    },
    [projectId, scope, snapshotId, userId, workspaceId]
  );

  useEffect(() => {
    mounted.current = true;
    ++epoch.current;
    reading.current = false;
    deciding.current = false;
    pendingDecision.current = null;
    setOverrideReason('');
    const controller = new AbortController();
    const unsubscribe = subscribeSessionReadInvalidation(() => {
      ++epoch.current;
      controller.abort();
      reading.current = false;
      deciding.current = false;
      if (pendingDecision.current) {
        writeDecisionRecovery(
          projectId,
          workspaceId,
          pendingDecision.current.request.transitionId,
          null
        );
        pendingDecision.current = null;
      }
      setOverrideReason('');
      setStored({
        scope,
        value: {
          ...initialState,
          loading: false,
          latestUnavailable: true,
          error: 'Session access changed. Refresh this Review.',
        },
      });
    });
    void load(controller.signal);
    return () => {
      unsubscribe();
      mounted.current = false;
      ++epoch.current;
      controller.abort();
    };
  }, [load, projectId, scope, workspaceId]);

  const decide = useCallback(
    async (
      outcome: WorkspaceTransitionOutcome,
      decisionReasonInput?: string
    ): Promise<WorkspaceReviewSnapshotCommitResult | null> => {
      if (
        !mounted.current ||
        activeScope.current !== scope ||
        getSessionUserId() !== userId ||
        reading.current ||
        deciding.current ||
        state.loading
      )
        return null;
      const data = state.data;
      const snapshot = data?.snapshot;
      const fail = (error: string) =>
        setStored((current) => ({ scope, value: { ...current.value, error } }));
      if (!data || !snapshot || snapshot.transition.mode !== 'transition') {
        fail('Load the immutable ReviewSnapshot before making a decision.');
        return null;
      }
      if (isFinalSnapshot(data) || (state.laterResult && isFinalSnapshot(state.laterResult)))
        return null;
      const decisionReason = optionalText(decisionReasonInput);
      const previous = pendingDecision.current?.request;
      if (
        previous &&
        (previous.outcome !== outcome || previous.decisionReason !== decisionReason)
      ) {
        fail(recoveryMessage);
        return null;
      }
      if (!previous) {
        if (
          data.recorded_outcome ||
          state.laterResult?.recorded_outcome ||
          snapshot.transition.decision.observation === 'supplied'
        )
          return null;
        if (state.latestUnavailable || state.laterResult) {
          fail('Refresh the latest result before making a decision.');
          return null;
        }
        const blocker = workspaceCommitBlocker(data.schema_review, snapshot.transition);
        if (outcome !== 'rejected' && blocker) {
          fail(blocker);
          return null;
        }
        if (outcome === 'overridden' && !decisionReason) {
          fail('Explain why this change should continue despite the failed check.');
          return null;
        }
      }
      // A transport failure must not turn a retry into a different Decision command.
      const request = previous ?? {
        transitionId: snapshot.transitionId,
        outcome,
        ...(decisionReason === undefined ? {} : { decisionReason }),
        precondition: preconditionFromSnapshot(snapshot),
      };
      pendingDecision.current = { request, submittedFrom: snapshot };
      writeDecisionRecovery(projectId, workspaceId, request.transitionId, request);
      const sessionEpoch = getSessionReadEpoch();
      const sameSession = () =>
        getSessionUserId() === userId && getSessionReadEpoch() === sessionEpoch;
      const currentEpoch = epoch.current;
      const token = ++operation.current;
      const isCurrent = () =>
        mounted.current &&
        activeScope.current === scope &&
        epoch.current === currentEpoch &&
        operation.current === token;
      deciding.current = true;
      setStored({ scope, value: { ...state, deciding: true, error: null } });
      const finish = (latest: WorkspaceTransitionReviewSnapshotResponse) => {
        assertSnapshotScope(latest, projectId, workspaceId, request.transitionId);
        assertSameReviewedSubject(snapshot, latest.snapshot);
        if (!isFinalSnapshot(latest)) throw new Error(recoveryMessage);
        // Navigation ends this view's ownership, but a verified write still changes its original branch.
        announceCommit(projectId, latest, request);
        if (!isCurrent()) return;

        pendingDecision.current = null;
        writeDecisionRecovery(projectId, workspaceId, request.transitionId, null);
        setStored({
          scope,
          value: {
            data: withLatestOutcome(data, latest),
            laterResult: latest.snapshot.snapshotId === snapshot.snapshotId ? undefined : latest,
            deciding: false,
            error: null,
            loading: false,
          },
        });
      };
      try {
        const response = await decideWorkspaceTransition(projectId, workspaceId, request);
        if (!sameSession()) return null;
        const latest = decisionResponseToSnapshotEnvelope(response, snapshot, request.outcome);
        const commitId = committedTransitionId(latest.snapshot.transition);
        finish(latest);
        return isCurrent() && commitId && response.workspace
          ? { commitId, workspace: response.workspace }
          : null;
      } catch (error) {
        if (!sameSession()) return null;
        try {
          const latest = await fetchLatestWorkspaceTransitionReviewSnapshot(
            projectId,
            workspaceId,
            request.transitionId
          );
          if (!sameSession()) return null;
          finish(latest);
          return null;
        } catch {
          // The write may already have succeeded; retain its exact retry identity.
        }
        if (sameSession() && isCurrent())
          setStored({
            scope,
            value: {
              ...state,
              deciding: false,
              loading: false,
              error: `${error instanceof Error ? error.message : 'Unable to decide this change.'} ${recoveryMessage}`,
              recovery: recoverySummary(request),
            },
          });
        return null;
      } finally {
        if (isCurrent()) deciding.current = false;
      }
    },
    [projectId, scope, state, userId, workspaceId]
  );

  const retryDecision = useCallback(async () => {
    const request = pendingDecision.current?.request;
    return request ? decide(request.outcome, request.decisionReason) : null;
  }, [decide]);

  return { decide, load, overrideReason, setOverrideReason, state, retryDecision };
}

function optionalText(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function preconditionFromSnapshot(snapshot: ReviewSnapshotV1): WorkspaceTransitionPrecondition {
  const precondition = snapshot.review.precondition;
  return {
    workspace_revision: precondition.workspaceRevision,
    ref_head: precondition.refHead,
    effect_digest: precondition.effectDigest,
    proposal_digest: precondition.proposalDigest,
    statement_digests: [...precondition.statementDigests],
    policy_digest: precondition.policyDigest,
  };
}

function decisionResponseToSnapshotEnvelope(
  decided: WorkspaceTransitionDecisionResponse,
  fixed: ReviewSnapshotV1,
  outcome: WorkspaceTransitionOutcome
): WorkspaceTransitionReviewSnapshotResponse {
  const receipt = decided.review_snapshot.transition;
  if (
    receipt.decision.observation !== 'supplied' ||
    receipt.decision.outcome !== outcome ||
    !matchesPrecondition(fixed, decided.precondition)
  )
    throw new Error('The result does not match the requested Decision.');
  if (committedTransitionId(decided.transition) !== committedTransitionId(receipt))
    throw new Error('The Decision receipt has inconsistent commit evidence.');
  if (decided.workspace) {
    const { id, projectId, targetBranch } = decided.workspace;
    // The server resolves older Workspaces without a target branch to main.
    const refName = targetBranch?.trim() ? targetBranch : 'main';
    if (
      id !== fixed.workspaceId ||
      projectId !== fixed.projectId ||
      refName !== fixed.review.precondition.refName
    )
      throw new Error('The Decision receipt belongs to a different Workspace.');
  }
  return {
    snapshot_id: decided.review_snapshot.snapshotId,
    snapshot_digest: decided.review_snapshot.snapshotDigest,
    project_id: decided.review_snapshot.projectId,
    workspace_id: decided.review_snapshot.workspaceId,
    transition_id: decided.transition_id,
    review_digest: decided.review_snapshot.review.digest,
    supersedes_snapshot_id: decided.review_snapshot.supersedes?.snapshotId ?? null,
    supersedes_snapshot_digest: decided.review_snapshot.supersedes?.snapshotDigest ?? null,
    snapshot: decided.review_snapshot,
    change_projection: decided.change_projection,
    created_at: decided.review_snapshot.createdAt,
  };
}

function committedTransitionId(view: TransitionViewV1): string | null {
  if (view.mode !== 'transition' || view.history.observation !== 'committed') return null;
  return view.history.commit.id;
}

function assertSnapshotScope(
  data: WorkspaceTransitionReviewSnapshotResponse,
  projectId: string,
  workspaceId: string,
  transitionId: string
) {
  if (
    data.snapshot_id !== data.snapshot.snapshotId ||
    data.snapshot_digest !== data.snapshot.snapshotDigest ||
    data.review_digest !== data.snapshot.review.digest ||
    data.project_id !== projectId ||
    data.workspace_id !== workspaceId ||
    data.transition_id !== transitionId ||
    data.snapshot.projectId !== projectId ||
    data.snapshot.workspaceId !== workspaceId ||
    data.snapshot.transitionId !== transitionId
  )
    throw new Error('The latest result belongs to a different Review. Refresh this Review.');
  const commit = committedTransitionId(data.snapshot.transition);
  const recorded = data.recorded_outcome;
  if (
    data.snapshot.objects.commit?.digest !== (commit ?? undefined) ||
    (recorded?.commit_digest &&
      (recorded.outcome === 'rejected' || (commit && commit !== recorded.commit_digest)))
  )
    throw new Error('The Review has inconsistent commit evidence.');
}

function withLatestOutcome(
  pinned: WorkspaceTransitionReviewSnapshotResponse,
  latest: WorkspaceTransitionReviewSnapshotResponse
) {
  return pinned.snapshot_id === latest.snapshot_id &&
    latest.recorded_outcome &&
    !isFinalSnapshot(pinned)
    ? { ...pinned, recorded_outcome: latest.recorded_outcome }
    : pinned;
}

function isFinalSnapshot(data: WorkspaceTransitionReviewSnapshotResponse) {
  const view = data.snapshot.transition;
  return (
    Boolean(data.recorded_outcome?.commit_digest) ||
    data.recorded_outcome?.outcome === 'rejected' ||
    committedTransitionId(view) !== null ||
    (view.mode === 'transition' &&
      view.decision.observation === 'supplied' &&
      view.decision.outcome === 'rejected')
  );
}

function matchesPrecondition(snapshot: ReviewSnapshotV1, other: WorkspaceTransitionPrecondition) {
  const fixed = snapshot.review.precondition;
  return (
    fixed.workspaceRevision === other.workspace_revision &&
    fixed.refHead === other.ref_head &&
    fixed.effectDigest === other.effect_digest &&
    fixed.proposalDigest === other.proposal_digest &&
    fixed.policyDigest === other.policy_digest &&
    fixed.statementDigests.length === other.statement_digests.length &&
    fixed.statementDigests.every((digest, index) => digest === other.statement_digests[index])
  );
}

function assertSameReviewedSubject(pinned: ReviewSnapshotV1, latest: ReviewSnapshotV1) {
  if (
    latest.review.digest !== pinned.review.digest ||
    latest.review.precondition.refName !== pinned.review.precondition.refName ||
    !matchesPrecondition(pinned, preconditionFromSnapshot(latest)) ||
    latest.objects.base.digest !== pinned.objects.base.digest ||
    latest.objects.result.digest !== pinned.objects.result.digest
  ) {
    throw new Error('The latest result has different review facts. The fixed Review is unchanged.');
  }
}

function announceCommit(
  projectId: string,
  data: WorkspaceTransitionReviewSnapshotResponse,
  request: DecisionRequest
) {
  const decision = data.snapshot.transition.decision;
  const outcome =
    data.recorded_outcome?.outcome ??
    (decision.observation === 'supplied' ? decision.outcome : undefined);
  if (
    outcome === 'rejected' ||
    outcome !== request.outcome ||
    request.transitionId !== data.transition_id ||
    !matchesPrecondition(data.snapshot, request.precondition)
  )
    return;
  const hash =
    data.recorded_outcome?.commit_digest ?? committedTransitionId(data.snapshot.transition);
  if (hash)
    dispatchCommitCreated({ projectId, hash, branch: data.snapshot.review.precondition.refName });
}

function recoverySummary(request: DecisionRequest): WorkspaceReviewDecisionRecovery {
  return {
    outcome: request.outcome,
    ...(request.decisionReason ? { decisionReason: request.decisionReason } : {}),
  };
}

function recoveryKey(projectId: string, workspaceId: string, transitionId: string) {
  return `t3x:review-decision:${JSON.stringify([projectId, workspaceId, transitionId])}`;
}

function writeDecisionRecovery(
  projectId: string,
  workspaceId: string,
  transitionId: string,
  request: DecisionRequest | null
) {
  try {
    const key = recoveryKey(projectId, workspaceId, transitionId);
    if (request) window.sessionStorage.setItem(key, JSON.stringify(request));
    else window.sessionStorage.removeItem(key);
  } catch {
    // Browsers may disable session storage; the mounted hook still retains the request.
  }
}

function readDecisionRecovery(
  projectId: string,
  workspaceId: string,
  transitionId: string
): DecisionRequest | null {
  try {
    const value = JSON.parse(
      window.sessionStorage.getItem(recoveryKey(projectId, workspaceId, transitionId)) ?? 'null'
    );
    if (
      !value ||
      value.transitionId !== transitionId ||
      !['accepted', 'overridden', 'rejected'].includes(value.outcome) ||
      (value.decisionReason !== undefined && typeof value.decisionReason !== 'string')
    )
      return null;
    const precondition = value.precondition;
    if (
      !precondition ||
      !Number.isInteger(precondition.workspace_revision) ||
      !(precondition.ref_head === null || typeof precondition.ref_head === 'string') ||
      typeof precondition.effect_digest !== 'string' ||
      typeof precondition.proposal_digest !== 'string' ||
      typeof precondition.policy_digest !== 'string' ||
      !Array.isArray(precondition.statement_digests) ||
      !precondition.statement_digests.every((digest: unknown) => typeof digest === 'string')
    )
      return null;
    return {
      transitionId,
      outcome: value.outcome,
      ...(value.decisionReason === undefined ? {} : { decisionReason: value.decisionReason }),
      precondition: {
        workspace_revision: precondition.workspace_revision,
        ref_head: precondition.ref_head,
        effect_digest: precondition.effect_digest,
        proposal_digest: precondition.proposal_digest,
        statement_digests: [...precondition.statement_digests],
        policy_digest: precondition.policy_digest,
      },
    };
  } catch {
    return null;
  }
}
