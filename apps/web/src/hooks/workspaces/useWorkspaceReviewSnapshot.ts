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
import { workspaceCommitBlocker, workspaceDecisionView } from '@/domain/workspaces/changeDecision';
import { sharedReviewRecord } from '@/domain/workspaces/reviewRecord';
import { dispatchCommitCreated } from '@/hooks/commits/commitEvents';
import { useSessionUserId } from '@/hooks/shared/useSession';
import { getExploreSession } from '@/infrastructure/auth';
import { ApiError } from '@/infrastructure/core';
import {
  clearDecisionRecovery,
  decisionRecoveryPrefix,
  getSessionReadEpoch,
  getSessionUserId,
  invalidateSessionReads,
  subscribeSessionReadInvalidation,
} from '@/infrastructure/session';
import type {
  WorkspaceTransitionDecisionResponse,
  WorkspaceTransitionOutcome,
  WorkspaceTransitionPrecondition,
  WorkspaceTransitionReviewSnapshotResponse,
} from '@/infrastructure/workspaces';
import { fetchProjectCheck } from '@/queries/checks';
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
  retryAllowed?: boolean;
  refused?: boolean;
  staleReview?: boolean;
  sessionUnavailable?: boolean;
  projectEvidenceOnly?: boolean;
  recordedValidation?: 'not_applicable';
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
  'The decision result is not confirmed. Check the original result before retrying.';

export function useWorkspaceReviewSnapshot(
  projectId: string,
  workspaceId: string,
  snapshotId: string,
  source: 'link' | 'workspace' = 'workspace'
): WorkspaceReviewSnapshotController {
  const userId = useSessionUserId();
  const scope = JSON.stringify([userId, projectId, workspaceId, snapshotId, source]);
  const activeScope = useRef(scope);
  activeScope.current = scope;
  const epoch = useRef(0);
  const operation = useRef(0);
  const mounted = useRef(false);
  const reading = useRef(false);
  const deciding = useRef(false);
  const recoveryScope = useRef<string | null>(null);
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
        const [pinned, viewer] = await Promise.all([
          fetchWorkspaceTransitionReviewSnapshot(projectId, workspaceId, snapshotId, signal),
          getExploreSession(signal ?? new AbortController().signal).catch(() => null),
        ]);
        if (!isCurrent()) return;
        assertSnapshotScope(pinned, projectId, workspaceId, pinned.transition_id);
        if (pinned.snapshot.snapshotId !== snapshotId)
          throw new Error('The response belongs to a different Review snapshot.');
        fixed = pinned;
        const session =
          viewer?.viewer === 'member' && viewer.scope && (userId || viewer.scope === 'local')
            ? JSON.stringify([viewer.scope, userId])
            : null;
        if (recoveryScope.current && session && recoveryScope.current !== session) {
          invalidateSessionReads();
          return;
        }
        if (session) {
          recoveryScope.current = session;
          clearDecisionRecovery(session);
        }
        if (!pendingDecision.current && session) {
          const request = readDecisionRecovery(
            session,
            projectId,
            workspaceId,
            fixed.transition_id
          );
          if (request) pendingDecision.current = { request };
        }
        const confirmRecovery = (result: WorkspaceTransitionReviewSnapshotResponse) => {
          const pending = pendingDecision.current;
          if (pending && hasDecision(result)) {
            if (pending.submittedFrom) {
              assertSameReviewedSubject(pending.submittedFrom, result.snapshot);
              announceCommit(projectId, result, pending.request);
            }
            pendingDecision.current = null;
            writeDecisionRecovery(session, projectId, workspaceId, pinned.transition_id, null);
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
        const data = withLatestOutcome(pinned, latest);
        const pending = pendingDecision.current;
        const canRetry =
          session &&
          pending &&
          pinned.snapshot_id === latest.snapshot_id &&
          matchesPrecondition(pinned.snapshot, pending.request.precondition) &&
          !decisionBlocker(data, pending.request.outcome, pending.request.decisionReason);
        setStored((current) => {
          const prior = current.scope === scope ? current.value : undefined;
          if (
            prior?.data &&
            (isFinalSnapshot(prior.data) ||
              (prior.laterResult && isFinalSnapshot(prior.laterResult))) &&
            !isFinalSnapshot(pinned) &&
            !isFinalSnapshot(latest)
          ) {
            return {
              scope,
              value: {
                ...prior,
                loading: false,
                latestUnavailable: true,
                error: 'The refreshed result is incomplete. The confirmed outcome is retained.',
              },
            };
          }
          return {
            scope,
            value: {
              data,
              staleReview: prior?.staleReview && !isFinalSnapshot(data) && !isFinalSnapshot(latest),
              laterResult: latest.snapshot.snapshotId === snapshotId ? undefined : latest,
              deciding: false,
              sessionUnavailable: !session,
              retryAllowed: Boolean(canRetry),
              error: !session
                ? 'Session could not be verified. Refresh before making a decision.'
                : pending
                  ? recoveryMessage
                  : null,
              loading: false,
              ...(pendingDecision.current
                ? { recovery: recoverySummary(pendingDecision.current.request) }
                : {}),
            },
          };
        });
        return canRetry ? { data, request: pending.request } : undefined;
      } catch (error) {
        if (!isCurrent()) return;
        // A different owner's Workspace is private. Project Run has its own authorization
        // and can supply just this immutable record, without granting any Workspace rights.
        if (
          !fixed &&
          source === 'link' &&
          error instanceof ApiError &&
          error.code === 'NOT_FOUND'
        ) {
          setOverrideReason('');
          pendingDecision.current = null;
          recoveryScope.current = null;
          setStored({ scope, value: initialState });
          try {
            const record = await fetchProjectCheck(projectId, 'review:' + snapshotId, signal);
            if (!isCurrent()) return;
            const shared = sharedReviewRecord(record, projectId, workspaceId, snapshotId);
            assertSnapshotScope(shared, projectId, workspaceId, shared.transition_id);
            setStored({
              scope,
              value: {
                ...initialState,
                loading: false,
                data: shared,
                projectEvidenceOnly: true,
                recordedValidation:
                  record.payload.content_validation === 'not_applicable'
                    ? 'not_applicable'
                    : undefined,
              },
            });
          } catch (cause) {
            if (!isCurrent()) return;
            setStored({
              scope,
              value: {
                ...initialState,
                loading: false,
                latestUnavailable: true,
                error: cause instanceof Error ? cause.message : 'Fixed Review is unavailable.',
              },
            });
          }
          return;
        }
        if (
          error instanceof ApiError &&
          [
            'FORBIDDEN',
            'UNAUTHORIZED',
            'WORKSPACE_NOT_FOUND',
            'PROJECT_NOT_FOUND',
            'NOT_FOUND',
          ].includes(error.code) &&
          (!fixed || error.code !== 'NOT_FOUND')
        ) {
          // Losing read access invalidates a cached snapshot even if an earlier read succeeded.
          setOverrideReason('');
          setStored({
            scope,
            value: {
              ...initialState,
              loading: false,
              latestUnavailable: true,
              error: error.message,
            },
          });
          return;
        }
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
              projectEvidenceOnly: !fixed && previous?.projectEvidenceOnly,
              recordedValidation: fixed ? undefined : previous?.recordedValidation,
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
    [projectId, scope, snapshotId, source, userId, workspaceId]
  );

  useEffect(() => {
    mounted.current = true;
    ++epoch.current;
    reading.current = false;
    deciding.current = false;
    pendingDecision.current = null;
    recoveryScope.current = null;
    setOverrideReason('');
    const controller = new AbortController();
    const unsubscribe = subscribeSessionReadInvalidation(() => {
      ++epoch.current;
      controller.abort();
      reading.current = false;
      deciding.current = false;
      pendingDecision.current = null;
      recoveryScope.current = null;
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
      decisionReasonInput?: string,
      retry?: { data: WorkspaceTransitionReviewSnapshotResponse; request: DecisionRequest }
    ): Promise<WorkspaceReviewSnapshotCommitResult | null> => {
      if (
        !mounted.current ||
        activeScope.current !== scope ||
        getSessionUserId() !== userId ||
        reading.current ||
        deciding.current ||
        state.projectEvidenceOnly ||
        state.loading
      )
        return null;
      const data = retry?.data ?? state.data;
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
      const session = recoveryScope.current;
      if (!session || state.sessionUnavailable) {
        fail('Refresh to verify the session before making a decision.');
        return null;
      }
      if (
        (previous && !retry) ||
        (retry && previous !== retry.request) ||
        (previous &&
          (previous.outcome !== outcome ||
            previous.decisionReason !== decisionReason ||
            previous.transitionId !== snapshot.transitionId ||
            !matchesPrecondition(snapshot, previous.precondition)))
      ) {
        fail(recoveryMessage);
        return null;
      }
      if (hasDecision(data) || state.laterResult || state.latestUnavailable) {
        fail('Refresh the latest result before making a decision.');
        return null;
      }
      const blocker = decisionBlocker(data, outcome, decisionReason);
      if (blocker) {
        fail(blocker);
        return null;
      }
      // A transport failure must not turn a retry into a different Decision command.
      const request = previous ?? {
        transitionId: snapshot.transitionId,
        outcome,
        ...(decisionReason === undefined ? {} : { decisionReason }),
        precondition: preconditionFromSnapshot(snapshot),
      };
      pendingDecision.current = { request, submittedFrom: snapshot };
      writeDecisionRecovery(session, projectId, workspaceId, request.transitionId, request);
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
      const finish = (latest: WorkspaceTransitionReviewSnapshotResponse, staleReview = false) => {
        assertSnapshotScope(latest, projectId, workspaceId, request.transitionId);
        assertSameReviewedSubject(snapshot, latest.snapshot);
        if (!hasDecision(latest)) throw new Error(recoveryMessage);
        // Navigation ends this view's ownership, but a verified write still changes its original branch.
        announceCommit(projectId, latest, request);
        if (!isCurrent()) return;

        pendingDecision.current = null;
        writeDecisionRecovery(session, projectId, workspaceId, request.transitionId, null);
        setStored({
          scope,
          value: {
            data: withLatestOutcome(data, latest),
            staleReview: staleReview && !isFinalSnapshot(latest),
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
        let checked = false;
        let retryAllowed = false;
        try {
          const latest = await fetchLatestWorkspaceTransitionReviewSnapshot(
            projectId,
            workspaceId,
            request.transitionId
          );
          if (!sameSession()) return null;
          assertSnapshotScope(latest, projectId, workspaceId, request.transitionId);
          assertSameReviewedSubject(snapshot, latest.snapshot);
          if (hasDecision(latest)) {
            // Acceptance may be recorded before a competing commit advances the branch.
            finish(latest, error instanceof ApiError && error.code === 'STALE_REVIEW');
            return null;
          }
          checked = latest.snapshot_id === snapshotId;
          retryAllowed = checked && !decisionBlocker(data, request.outcome, request.decisionReason);
        } catch {
          // The write may already have succeeded; retain its exact retry identity.
        }
        if (sameSession() && isCurrent()) {
          if (
            error instanceof ApiError &&
            [
              'DRAFT_CONFLICT',
              'STALE_REVIEW',
              'FORBIDDEN',
              'VALIDATION_ERROR',
              'DECISION_NOT_PERMITTED',
              'SCHEMA_UNAVAILABLE',
              'LEGACY_HEAD_READ_ONLY',
              'VERIFY_FAILED',
              'INVALID_REQUEST',
              'WORKSPACE_NOT_FOUND',
            ].includes(error.code)
          ) {
            pendingDecision.current = null;
            writeDecisionRecovery(session, projectId, workspaceId, request.transitionId, null);
            setStored({
              scope,
              value: {
                ...state,
                deciding: false,
                latestUnavailable: true,
                error: error.message,
                recovery: undefined,
                retryAllowed: false,
                refused: true,
                staleReview: error.code === 'STALE_REVIEW',
              },
            });
            return null;
          }
          setStored({
            scope,
            value: {
              ...state,
              deciding: false,
              loading: false,
              error: `${error instanceof Error ? error.message : 'Unable to decide this change.'} ${recoveryMessage}`,
              recovery: recoverySummary(request),
              latestUnavailable: !checked,
              retryAllowed,
            },
          });
        }
        return null;
      } finally {
        if (isCurrent()) deciding.current = false;
      }
    },
    [projectId, scope, snapshotId, state, userId, workspaceId]
  );

  const retryDecision = useCallback(async () => {
    if (!pendingDecision.current || reading.current || deciding.current || state.latestUnavailable)
      return null;
    const retry = await load();
    if (!retry) return null;
    return decide(retry.request.outcome, retry.request.decisionReason, retry);
  }, [decide, load, state.latestUnavailable]);

  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      await load(signal);
    },
    [load]
  );
  return {
    decide,
    load: refresh,
    overrideReason,
    setOverrideReason,
    state,
    retryDecision:
      state.recovery &&
      state.retryAllowed &&
      !state.loading &&
      !state.deciding &&
      !state.latestUnavailable
        ? retryDecision
        : undefined,
  };
}

function hasDecision(data: WorkspaceTransitionReviewSnapshotResponse) {
  return (
    !!data.recorded_outcome ||
    data.snapshot.transition.decision.observation === 'supplied' ||
    isFinalSnapshot(data)
  );
}

function decisionBlocker(
  data: WorkspaceTransitionReviewSnapshotResponse,
  outcome: WorkspaceTransitionOutcome,
  reason?: string
) {
  const viewer = getSessionUserId();
  const view = workspaceDecisionView(data, viewer ? `user:${viewer}` : undefined);
  if (!view) return 'This Review has no decision authority.';
  if (outcome !== 'rejected') {
    const blocker = workspaceCommitBlocker(data.schema_review, view);
    if (blocker) return blocker;
  }
  const capability =
    outcome === 'accepted'
      ? view.capabilities.accept
      : outcome === 'rejected'
        ? view.capabilities.reject
        : view.capabilities.override;
  if (capability.disposition !== 'allowed')
    return 'Your current session or branch policy does not authorize this decision.';
  if (outcome === 'overridden' && !reason?.trim())
    return 'Explain why this change should continue despite the failed check.';
  return undefined;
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
  const decision = data.snapshot.transition.decision;
  if (recorded && decision.observation === 'supplied' && recorded.outcome !== decision.outcome)
    throw new Error('The Review has inconsistent decision evidence.');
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

function recoveryKey(
  session: string,
  projectId: string,
  workspaceId: string,
  transitionId: string
) {
  return decisionRecoveryPrefix(session) + JSON.stringify([projectId, workspaceId, transitionId]);
}

function writeDecisionRecovery(
  session: string | null,
  projectId: string,
  workspaceId: string,
  transitionId: string,
  request: DecisionRequest | null
) {
  try {
    if (!session) return;
    const key = recoveryKey(session, projectId, workspaceId, transitionId);
    if (request) window.sessionStorage.setItem(key, JSON.stringify(request));
    else window.sessionStorage.removeItem(key);
  } catch {
    // Browsers may disable session storage; the mounted hook still retains the request.
  }
}

function readDecisionRecovery(
  session: string,
  projectId: string,
  workspaceId: string,
  transitionId: string
): DecisionRequest | null {
  try {
    const value = JSON.parse(
      window.sessionStorage.getItem(recoveryKey(session, projectId, workspaceId, transitionId)) ??
        'null'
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
