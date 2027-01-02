import {
  type PublishWorkspaceAuthoringInput,
  T3xApiError,
  type WorkspaceAuthoringAction,
  type WorkspaceAuthoringCard,
  type WorkspaceAuthoringOutcome,
  type WorkspaceAuthoringView,
  type WorkspaceLocalChanges,
  type WorkspaceReconciliationDecisionInput,
  type WorkspaceReconciliationPreparation,
  type WorkspaceReconciliationResolution,
} from '@t3x-dev/api-client';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  activityOperation,
  type ComposeActivitySelection,
  expandComposeActivityCards,
  groupComposeActivity,
} from '@/domain/composeActivity';
import { composeCardsAtPath, savedChangeCards } from '@/domain/workspaces/composeDraftChanges';
import { composeObjectChangeCards } from '@/domain/workspaces/composeObjectChanges';
import {
  composeActionOperationItems,
  type OperationStackItem,
} from '@/domain/workspaces/composeOperationStacks';
import { sameDraftEdit } from '@/domain/workspaces/draftOperations';
import { isSemanticEnvelope } from '@/domain/workspaces/draftStructure';
import { hasAuthoring } from '@/domain/workspaces/selectors';
import { useSessionReadEpoch, useSessionUserId } from '@/hooks/shared/useSession';
import { ApiError } from '@/infrastructure/core';
import { getSessionReadEpoch, getSessionUserId } from '@/infrastructure/session';
import { getSharedApiClient } from '@/infrastructure/sharedApiClient';
import type { WorkspaceCandidate } from '@/types/workspaces';
import { markInteraction } from '@/utils/interactionTiming';
import { WorkspaceActivityCacheContext } from './workspaceActivityCache';

const WORKSPACE_ACTIVITY_FRESH_MS = 30_000;

type SavedDraft = { outcome: WorkspaceAuthoringOutcome; basis?: WorkspaceAuthoringView['basis'] };

function compareDraftRevision(view: WorkspaceAuthoringView, saved: SavedDraft) {
  const workspace = view.workspaceRevision - saved.outcome.workspaceRevision;
  const content = view.compositionRevision - saved.outcome.compositionRevision;
  // A newer Workspace can restart its Content revisions after a base change or Content reset.
  const renewed =
    workspace > 0 &&
    saved.basis &&
    (view.basis.refHead !== saved.basis.refHead ||
      (view.basis.contentEpoch !== undefined &&
        saved.basis.contentEpoch !== undefined &&
        view.basis.contentEpoch !== saved.basis.contentEpoch));
  if (content < 0 && !renewed) return -1;
  return workspace || content;
}

function reconciliationFailure(cause: unknown, fallback: string): string {
  if (!(cause instanceof Error)) return fallback;
  const details = (cause as Error & { details?: { issues?: unknown } }).details;
  if (!Array.isArray(details?.issues)) return cause.message;
  const issues = details.issues.flatMap((issue) => {
    if (!issue || typeof issue !== 'object' || Array.isArray(issue)) return [];
    const value = issue as Record<string, unknown>;
    return typeof value.message === 'string'
      ? [`${typeof value.path === 'string' ? `${value.path}: ` : ''}${value.message}`]
      : [];
  });
  return issues.length ? `${cause.message} ${issues.slice(0, 3).join('; ')}` : cause.message;
}

/** Compose-owned adapter over the immutable Draft authoring command and projection APIs. */
export function useComposeActivity(candidate: WorkspaceCandidate, enabledOverride = false) {
  const enabled = hasAuthoring(candidate) || enabledOverride;
  const { revision } = candidate;
  const userId = useSessionUserId();
  const epoch = useSessionReadEpoch();
  const saveScope = JSON.stringify([
    typeof window === 'undefined' ? null : window.location.origin,
    userId,
    candidate.projectId,
    candidate.id,
    candidate.targetBranch,
  ]);
  const ownerKey = JSON.stringify([saveScope, epoch]);
  const cache = useContext(WorkspaceActivityCacheContext);
  const cacheKey =
    enabled && revision !== undefined
      ? JSON.stringify([ownerKey, revision, candidate.baseCommitHash])
      : null;
  const activeCacheKey = useRef(cacheKey);
  activeCacheKey.current = cacheKey;
  const readCached = useCallback(() => {
    const snapshot = cache?.current;
    return snapshot && snapshot.key === activeCacheKey.current && snapshot.expiresAt > Date.now()
      ? snapshot
      : null;
  }, [cache]);
  const scopeKey = JSON.stringify([ownerKey, enabled]);
  const scope = useMemo(
    () => ({
      key: scopeKey,
      active: true,
      epoch: 0,
      read: 0,
      poll: 0,
      polling: false,
      reading: false,
      latest: false,
      held: false,
      missed: false,
      node: 0,
      reconciling: false,
      confirmedRevision: 0,
      confirmedSync: null as { revision: number; head: string | null } | null,
    }),
    [scopeKey]
  );
  const activeScope = useRef(scope);
  activeScope.current = scope;
  const captureScope = useCallback(() => {
    const token = scope.epoch;
    return () =>
      scope.active &&
      activeScope.current === scope &&
      token === scope.epoch &&
      epoch === getSessionReadEpoch() &&
      userId === getSessionUserId();
  }, [scope, userId, epoch]);
  const [owner, setOwner] = useState(scope);
  const ownsState = owner === scope;
  const [view, setView] = useState<WorkspaceAuthoringView | null>(() => readCached()?.view ?? null);
  const [actions, setActions] = useState<WorkspaceAuthoringAction[]>(
    () => readCached()?.actions ?? []
  );
  const [cards, setCards] = useState<Record<string, WorkspaceAuthoringCard[]>>(
    () => readCached()?.cards ?? {}
  );
  const [operationItems, setOperationItems] = useState<OperationStackItem[]>(
    () => readCached()?.operationItems ?? []
  );
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [pageCount, setPageCount] = useState(1);
  const [cursor, setCursor] = useState<number | null>(() => readCached()?.cursor ?? null);
  const [node, setNode] = useState<WorkspaceAuthoringView['node']>(null);
  const [inspectedAction, setInspectedAction] = useState<WorkspaceAuthoringAction | null>(null);
  const [nodeLoading, setNodeLoading] = useState(false);
  const [nodeError, setNodeError] = useState<string | null>(null);
  const [nodeCursor, setNodeCursor] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [publishReceipt, setPublishReceipt] = useState<
    (SavedDraft & { refreshed: boolean }) | null
  >(null);
  const latestPublish = useRef<(SavedDraft & { scope: typeof scope }) | null>(null);
  const [held, setHeld] = useState(false);
  const [newActivity, setNewActivity] = useState<WorkspaceAuthoringView | null>(null);
  const [reconciling, setReconciling] = useState(false);
  const [reconciliationError, setReconciliationError] = useState<string | null>(null);
  const [reconciliationPreview, setReconciliationPreview] =
    useState<WorkspaceReconciliationPreparation | null>(null);
  const [reconciliationDeciding, setReconciliationDeciding] = useState(false);
  const reconciliationRequest = useRef<{ facts: string; id: string } | null>(null);
  const reconciliationDecisionRequest = useRef<{ facts: string; id: string } | null>(null);
  const viewRef = useRef(view);
  viewRef.current = ownsState ? view : null;
  useEffect(() => {
    scope.active = true;
    scope.reconciling = false;
    setOwner(scope);
    setPageCount(1);
    const snapshot = readCached();
    setView(snapshot?.view ?? null);
    setActions(snapshot?.actions ?? []);
    setCards(snapshot?.cards ?? {});
    setOperationItems(snapshot?.operationItems ?? []);
    setError(null);
    setCursor(snapshot?.cursor ?? null);
    setNode(null);
    setInspectedAction(null);
    setNodeLoading(false);
    setNodeError(null);
    setNodeCursor(null);
    setNotice(null);
    setPublishReceipt(null);
    setNewActivity(null);
    setHeld(false);
    setReconciling(false);
    setReconciliationError(null);
    setReconciliationPreview(null);
    setReconciliationDeciding(false);
    reconciliationRequest.current = null;
    reconciliationDecisionRequest.current = null;
    return () => {
      scope.active = false;
      ++scope.epoch;
    };
  }, [readCached, scope]);
  const clearDeniedAccess = useCallback(
    (cause: unknown) => {
      if (!(cause instanceof T3xApiError) || ![401, 403, 404].includes(cause.status)) return false;
      if (scope.active && activeScope.current === scope) {
        ++scope.epoch;
        scope.reading = false;
        scope.polling = false;
        if (cache) cache.current = null;
        latestPublish.current = null;
        setPublishReceipt(null);
        setNotice(null);
        setView(null);
        setActions([]);
        setCards({});
        setOperationItems([]);
        setCursor(null);
        setNewActivity(null);
        setNode(null);
        setNodeLoading(false);
        setNodeCursor(null);
        setInspectedAction(null);
        scope.reconciling = false;
        scope.confirmedSync = null;
        scope.confirmedRevision = 0;
        setReconciling(false);
        setReconciliationPreview(null);
        setReconciliationDeciding(false);
        setReconciliationError(null);
        setError(cause.message);
        setLoading(false);
      }
      return true;
    },
    [cache, scope]
  );
  const load = useCallback(
    async (preserveInspected = false) => {
      const isActive = captureScope();
      if (!enabled || !isActive()) return;
      if (preserveInspected && scope.held) {
        scope.missed = true;
        return;
      }
      if (!preserveInspected && cache?.current?.key === cacheKey) cache.current = null;
      const token = ++scope.read;
      scope.reading = true;
      // A background read can replace one that was asked to show the latest version. It still must.
      if (!preserveInspected) {
        scope.latest = true;
        scope.missed = false;
      }
      const isCurrent = () => isActive() && token === scope.read;
      setLoading(true);
      setError(null);
      try {
        const api = getSharedApiClient().workspaces.authoring;
        markInteraction('draft', 'request-start');
        markInteraction('review', 'request-start');
        const first = await api.read(candidate.projectId, candidate.id);
        if (!isCurrent()) return;
        if (first.workspaceRevision < scope.confirmedRevision)
          throw new Error('The refreshed draft is older than the confirmed workspace update.');
        const receipt = latestPublish.current?.scope === scope ? latestPublish.current : null;
        const receiptOrder = receipt ? compareDraftRevision(first, receipt) : undefined;
        if (receiptOrder !== undefined && receiptOrder < 0) {
          throw new Error('The refreshed Draft is older than the confirmed save.');
        }
        // A metadata refresh can supersede the decision read. Only adopt this exact
        // acknowledged version; unrelated updates still require explicit inspection.
        const confirmed = scope.confirmedSync;
        const matchesSync =
          confirmed &&
          first.workspaceRevision === confirmed.revision &&
          first.basis.refHead === confirmed.head &&
          !first.synchronization?.required;
        const inspected = viewRef.current;
        if (
          !scope.latest &&
          !matchesSync &&
          inspected &&
          !(
            receiptOrder === 0 &&
            (inspected.workspaceRevision < first.workspaceRevision ||
              inspected.compositionRevision < first.compositionRevision)
          ) &&
          (first.workspaceRevision !== inspected.workspaceRevision ||
            first.compositionRevision !== inspected.compositionRevision ||
            first.basis?.refHead !== inspected.basis?.refHead ||
            first.synchronization?.currentRefHead !== inspected.synchronization?.currentRefHead)
        ) {
          if (cache?.current?.key === cacheKey) cache.current = null;
          if (scope.held) scope.missed = true;
          else setNewActivity(first);
          return;
        }
        const all = [...first.actions];
        let before = first.nextBeforeSequence;
        for (let page = 1; page < pageCount && before !== null; page++) {
          const older = await api.read(candidate.projectId, candidate.id, {
            before_sequence: before,
          });
          if (!isCurrent()) return;
          if (older.workspaceRevision !== first.workspaceRevision)
            throw new Error('Draft changed. Refresh activity to load a consistent history.');
          all.push(...older.actions);
          before = older.nextBeforeSequence;
        }
        const details: Record<string, WorkspaceAuthoringCard[]> = {};
        const projectedItems: OperationStackItem[] = [];
        if (first.selected) {
          details[first.selected.action.actionId] = savedChangeCards(first.selected);
          projectedItems.push(
            ...composeActionOperationItems(first.selected.action, first.selected.before)
          );
        }
        const missing = all.filter((a) => !details[a.actionId]);
        for (let i = 0; i < missing.length; i += 4) {
          await Promise.all(
            missing.slice(i, i + 4).map(async (action) => {
              const result = await api.read(candidate.projectId, candidate.id, {
                action_id: action.actionId,
              });
              if (!isCurrent()) return;
              if (result.selected?.action.actionId !== action.actionId)
                throw new Error('Event details are unavailable. Refresh activity to retry.');
              if (result.workspaceRevision !== first.workspaceRevision)
                throw new Error('Draft changed. Refresh activity to load a consistent history.');
              details[action.actionId] = savedChangeCards(result.selected);
              projectedItems.push(
                ...composeActionOperationItems(result.selected.action, result.selected.before)
              );
            })
          );
          if (!isCurrent()) return;
        }
        if (
          cache &&
          cacheKey &&
          activeCacheKey.current === cacheKey &&
          first.workspaceRevision === revision &&
          pageCount === 1
        ) {
          cache.current = {
            key: cacheKey,
            expiresAt: Date.now() + WORKSPACE_ACTIVITY_FRESH_MS,
            view: first,
            actions: all,
            cards: details,
            operationItems: projectedItems,
            cursor: before,
          };
        }
        setView(first);
        setPublishReceipt((receipt) =>
          receipt && !receipt.refreshed ? { ...receipt, refreshed: true } : receipt
        );
        setActions(all);
        setCards(details);
        setOperationItems(projectedItems);
        setCursor(before);
        setNewActivity(null);
        setError(null);
        return first;
      } catch (error) {
        if (!isCurrent()) return;
        if (cache?.current?.key === cacheKey) cache.current = null;
        if (!clearDeniedAccess(error))
          setError(error instanceof Error ? error.message : 'Cannot load activity');
        throw error;
      } finally {
        if (isCurrent()) {
          scope.reading = false;
          scope.latest = false;
          setLoading(false);
        }
      }
    },
    [
      cache,
      cacheKey,
      candidate.id,
      candidate.projectId,
      enabled,
      pageCount,
      clearDeniedAccess,
      captureScope,
      revision,
      scope,
    ]
  );

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    void load(true).catch(() => {
      /* load owns the current error state. */
    });
    return () => {
      ++scope.read;
      scope.reading = false;
    };
  }, [enabled, candidate.revision, load, scope]);

  const latestLoad = useRef(load);
  latestLoad.current = load;
  /**
   * While the person commits this draft, the server can announce the new version before it answers.
   * That version is their own, so background reads wait until the commit has its answer.
   */
  const hold = useCallback(
    (held: boolean) => {
      if (scope.held === held) return;
      scope.held = held;
      if (activeScope.current !== scope) return;
      setHeld(held);
      if (held || !scope.missed) return;
      scope.missed = false;
      void latestLoad.current(true).catch(() => {
        /* load owns the current error state. */
      });
    },
    [scope]
  );

  const readCurrentDraft = useCallback(
    () =>
      getSharedApiClient().workspaces.authoring.read(candidate.projectId, candidate.id, {
        limit: 1,
      }),
    [candidate.projectId, candidate.id]
  );
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => {
      if (document.hidden || scope.held || scope.polling || scope.reading || !viewRef.current)
        return;
      const isActive = captureScope();
      scope.polling = true;
      const token = ++scope.poll;
      const readVersion = scope.read;
      void readCurrentDraft()
        .then((next) => {
          const inspected = viewRef.current;
          if (
            !isActive() ||
            scope.held ||
            token !== scope.poll ||
            readVersion !== scope.read ||
            !inspected
          )
            return;
          const pending = publishReceipt?.refreshed === false ? publishReceipt : null;
          if (pending && compareDraftRevision(next, pending) <= 0) return;
          if (
            next.workspaceRevision !== inspected.workspaceRevision ||
            next.compositionRevision !== inspected.compositionRevision ||
            next.basis?.refHead !== inspected.basis?.refHead ||
            next.basis?.refName !== inspected.basis?.refName ||
            next.basis?.baseDigest !== inspected.basis?.baseDigest ||
            next.synchronization?.currentRefHead !== inspected.synchronization?.currentRefHead
          ) {
            if (cache?.current?.key === cacheKey) cache.current = null;
            setNewActivity(next);
          } else if (next.fixedReview?.snapshotId !== inspected.fixedReview?.snapshotId) {
            setView({ ...inspected, fixedReview: next.fixedReview });
          }
        })
        .catch((cause: unknown) => {
          if (isActive() && token === scope.poll && readVersion === scope.read)
            clearDeniedAccess(cause);
        })
        .finally(() => {
          if (token === scope.poll) scope.polling = false;
        });
    }, 5000);
    return () => {
      ++scope.poll;
      scope.polling = false;
      window.clearInterval(timer);
    };
  }, [
    cache,
    cacheKey,
    readCurrentDraft,
    enabled,
    captureScope,
    clearDeniedAccess,
    publishReceipt,
    scope,
  ]);

  const reconcile = useCallback(async () => {
    const isCurrent = captureScope();
    if (!enabled || !isCurrent() || scope.reconciling) return false;
    scope.reconciling = true;
    setReconciling(true);
    setReconciliationError(null);
    try {
      const api = getSharedApiClient().workspaces.authoring;
      const latest = await api.read(candidate.projectId, candidate.id);
      if (!isCurrent()) return false;
      if (latest.synchronization?.required) {
        const input = {
          expected_workspace_revision: latest.workspaceRevision,
          expected_ref_head: latest.synchronization.currentRefHead,
        };
        const facts = JSON.stringify([candidate.id, candidate.projectId, input]);
        const request =
          reconciliationRequest.current?.facts === facts
            ? reconciliationRequest.current
            : { facts, id: crypto.randomUUID() };
        reconciliationRequest.current = request;
        await api.reconcile(candidate.projectId, candidate.id, {
          ...input,
          request_id: request.id,
        });
      }
      if (!isCurrent()) return false;
      await load();
      if (!isCurrent()) return false;
      reconciliationRequest.current = null;
      setNotice(
        'Workspace synced with the branch. Existing edits and earlier history are preserved.'
      );
      return true;
    } catch (cause) {
      if (!isCurrent()) return false;
      setReconciliationError(cause instanceof Error ? cause.message : 'Could not sync Workspace');
      return false;
    } finally {
      if (isCurrent()) {
        scope.reconciling = false;
        setReconciling(false);
      }
    }
  }, [candidate.id, candidate.projectId, load, enabled, captureScope, scope]);

  const prepareReconciliation = useCallback(
    async (action?: 'reset_content', local?: WorkspaceLocalChanges) => {
      const isCurrent = captureScope();
      if (!enabled || !isCurrent() || scope.reconciling) return null;
      scope.reconciling = true;
      setReconciling(true);
      setReconciliationError(null);
      setReconciliationPreview(null);
      try {
        const api = getSharedApiClient().workspaces.authoring;
        const latest =
          action === 'reset_content'
            ? viewRef.current
            : await api.read(candidate.projectId, candidate.id);
        if (!isCurrent() || !latest) return null;
        if (action === 'reset_content' && latest.synchronization?.required) {
          throw new Error('Sync the branch before resetting Draft Content.');
        }
        if (action !== 'reset_content' && !latest.synchronization?.required) {
          if (local)
            throw new Error('The branch was already synced. Return to review your local edits.');
          setNotice('Workspace already matches the latest branch head.');
          return null;
        }
        if (local && latest.workspaceRevision !== viewRef.current?.workspaceRevision)
          throw new Error(
            'The private Draft changed. Load the latest Draft before comparing edits.'
          );
        const preview = await api.prepareReconciliation(candidate.projectId, candidate.id, {
          ...(local ? { local_changes: local } : {}),
          expected_workspace_revision: latest.workspaceRevision,
          expected_ref_head: latest.synchronization
            ? latest.synchronization.currentRefHead
            : latest.basis.refHead,
        });
        if (!isCurrent()) return null;
        setReconciliationPreview(preview);
        return preview;
      } catch (cause) {
        if (!isCurrent()) return null;
        setReconciliationError(
          reconciliationFailure(cause, 'Could not preview Workspace synchronization')
        );
        return null;
      } finally {
        if (isCurrent()) {
          scope.reconciling = false;
          setReconciling(false);
        }
      }
    },
    [candidate.id, candidate.projectId, enabled, captureScope, scope]
  );

  const decideReconciliation = useCallback(
    async (
      action: 'adopt' | 'cancel' | 'discard' | 'resolve' | 'reset_content',
      resolutions?: WorkspaceReconciliationResolution[],
      local?: WorkspaceLocalChanges,
      recovery?: {
        input: WorkspaceReconciliationDecisionInput;
        onSend: () => void;
        onResult: (error?: unknown) => void;
      }
    ) => {
      const isCurrent = captureScope();
      if (
        !enabled ||
        !isCurrent() ||
        (!reconciliationPreview && !recovery) ||
        reconciliationDeciding ||
        scope.reconciling
      )
        return false;
      scope.reconciling = true;
      setReconciliationDeciding(true);
      setReconciliationError(null);
      try {
        const input =
          recovery?.input ??
          (() => {
            const { workspaceRevision, currentRefHead, preparationDigest } = reconciliationPreview!;
            const facts = JSON.stringify([
              candidate.id,
              candidate.projectId,
              workspaceRevision,
              currentRefHead,
              preparationDigest,
              action,
              resolutions,
              local,
            ]);
            const request =
              reconciliationDecisionRequest.current?.facts === facts
                ? reconciliationDecisionRequest.current
                : { facts, id: crypto.randomUUID() };
            reconciliationDecisionRequest.current = request;
            return {
              request_id: request.id,
              expected_workspace_revision: workspaceRevision,
              expected_ref_head: currentRefHead,
              preparation_digest: preparationDigest,
              ...(local ? { local_changes: local } : {}),
              action,
              ...(resolutions ? { resolutions } : {}),
            };
          })();
        recovery?.onSend();
        const outcome = await getSharedApiClient().workspaces.authoring.decideReconciliation(
          candidate.projectId,
          candidate.id,
          input
        );
        if (
          recovery &&
          (outcome.preparationDigest !== input.preparation_digest ||
            !Number.isSafeInteger(outcome.workspaceRevision) ||
            outcome.workspaceRevision < input.expected_workspace_revision ||
            ![
              'reused',
              'no_change',
              action === 'reset_content'
                ? 'discarded'
                : action === 'resolve'
                  ? 'resolved'
                  : 'reconciled',
            ].includes(outcome.kind))
        ) {
          throw new Error('The result did not match the prepared command.');
        }
        recovery?.onResult();
        if (!isCurrent()) return false;
        if (
          local &&
          (outcome.preparationDigest !== input.preparation_digest ||
            !['reconciled', 'resolved', 'reused'].includes(outcome.kind) ||
            !(outcome.workspaceRevision > input.expected_workspace_revision))
        )
          throw new Error('Sync was not confirmed for these edits. Retry the same comparison.');
        if (
          (action === 'adopt' || action === 'resolve') &&
          outcome.preparationDigest === input.preparation_digest &&
          outcome.workspaceRevision > input.expected_workspace_revision
        ) {
          scope.confirmedSync = {
            revision: outcome.workspaceRevision,
            head: input.expected_ref_head,
          };
        }
        if (recovery)
          scope.confirmedRevision = Math.max(scope.confirmedRevision, outcome.workspaceRevision);
        // An acknowledged command must never be sent again just because the follow-up read failed.
        let refreshFailed = false;
        await load().catch((error: unknown) => {
          if (!recovery && action !== 'reset_content') throw error;
          refreshFailed = true;
        });
        if (!isCurrent()) return false;
        reconciliationDecisionRequest.current = null;
        setReconciliationPreview(null);
        setNotice(
          outcome.kind === 'no_change'
            ? 'No changes were needed.'
            : refreshFailed && (action === 'adopt' || action === 'resolve')
              ? 'Draft synced. Refresh the draft to see the result.'
              : action === 'reset_content'
                ? refreshFailed
                  ? 'Draft content reset. Refresh the draft to see the result.'
                  : 'Draft content restored to its base.'
                : action === 'adopt'
                  ? 'Workspace synced to the latest branch while preserving your non-conflicting edits.'
                  : action === 'resolve'
                    ? 'Every conflict was resolved and the complete result passed Schema validation.'
                    : action === 'discard'
                      ? 'Workspace edits discarded. The Draft now matches the latest branch.'
                      : 'Synchronization cancelled. Your Draft and its original Base are unchanged.'
        );
        return !!recovery || outcome.kind !== 'no_change' || action === 'cancel';
      } catch (cause) {
        if (!isCurrent()) return false;
        recovery?.onResult(cause ?? new Error('Unknown command outcome'));
        setReconciliationError(
          reconciliationFailure(cause, 'Could not apply synchronization decision')
        );
        return false;
      } finally {
        if (isCurrent()) {
          scope.reconciling = false;
          setReconciliationDeciding(false);
        }
      }
    },
    [
      candidate.id,
      candidate.projectId,
      captureScope,
      enabled,
      load,
      reconciliationDeciding,
      reconciliationPreview,
      scope,
    ]
  );

  const inspectNode = useCallback(
    async (nodeId: string, actionId?: string) => {
      const isActive = captureScope();
      if (!enabled || !isActive()) return null;
      const requestId = ++scope.node;
      const isCurrent = () => isActive() && requestId === scope.node;
      setNode(null);
      setNodeLoading(true);
      setNodeError(null);
      try {
        const result = await getSharedApiClient().workspaces.authoring.read(
          candidate.projectId,
          candidate.id,
          { node_id: nodeId, action_id: actionId }
        );
        if (isCurrent()) {
          setNode(result.node);
          setInspectedAction(result.selected?.action ?? null);
          setNodeCursor(
            result.node?.entries.length === 20 ? result.node.entries.at(-1)!.sequence : null
          );
        }
        return isCurrent() ? result.node : null;
      } catch (error) {
        if (isCurrent())
          setNodeError(error instanceof Error ? error.message : 'Cannot load node history');
        return null;
      } finally {
        if (isCurrent()) setNodeLoading(false);
      }
    },
    [candidate.id, candidate.projectId, enabled, captureScope, scope]
  );

  const selectActionNode = useCallback(
    async (
      actionId: string,
      nodeId: string,
      path?: string
    ): Promise<ComposeActivitySelection | null> => {
      const isActive = captureScope();
      if (!enabled || !isActive()) return null;
      const token = ++scope.node;
      const isCurrent = () => isActive() && token === scope.node;
      setNode(null);
      setNodeError(null);
      setNodeLoading(true);
      try {
        const result = await getSharedApiClient().workspaces.authoring.read(
          candidate.projectId,
          candidate.id,
          { action_id: actionId, node_id: nodeId }
        );
        if (!isCurrent() || !result.selected) return null;
        const projectedCards = composeObjectChangeCards(
          result.selected.cards,
          result.selected.before,
          result.selected.after
        );
        const nodeCards = expandComposeActivityCards(projectedCards).filter(
          (item) => item.nodeId === nodeId
        );
        const card = path
          ? (projectedCards.find(
              (item) => item.path === path || item.beforePath === path || item.afterPath === path
            ) ??
            composeCardsAtPath(result.selected.cards, path).find(
              (item) => item.nodeId === nodeId
            ) ??
            nodeCards.find(
              (item) => item.path === path || item.beforePath === path || item.afterPath === path
            ) ??
            (nodeCards.length === 1 ? nodeCards[0] : undefined))
          : projectedCards.find((item) => item.nodeId === nodeId);
        if (!card) return null;
        setCards((current) => ({ ...current, [actionId]: projectedCards }));
        setNode(result.node);
        setInspectedAction(result.selected.action);
        setNodeCursor(
          result.node?.entries.length === 20 ? result.node.entries.at(-1)!.sequence : null
        );
        const action = result.selected.action;
        const eventId =
          groupComposeActivity(actions).find((event) =>
            event.actions.some((entry) => entry.actionId === action.actionId)
          )?.id ?? action.actionId;
        return {
          operation: activityOperation(card, action.reason),
          meta: {
            eventId,
            actionId: action.actionId,
            actor: action.actor.id === 'human:local-user' ? 'You' : action.actor.id,
            channel: action.channel,
            timestamp: action.publishedAt,
            comparison: 'event',
          },
        };
      } catch (error) {
        if (isCurrent())
          setNodeError(error instanceof Error ? error.message : 'Cannot open action');
        return null;
      } finally {
        if (isCurrent()) setNodeLoading(false);
      }
    },
    [actions, candidate.id, candidate.projectId, enabled, captureScope, scope]
  );

  const loadOlderNode = useCallback(
    async (nodeId: string, actionId?: string) => {
      const isActive = captureScope();
      if (!enabled || !isActive() || nodeCursor === null) return;
      const token = ++scope.node;
      const isCurrent = () => isActive() && token === scope.node;
      setNodeLoading(true);
      setNodeError(null);
      try {
        const result = await getSharedApiClient().workspaces.authoring.read(
          candidate.projectId,
          candidate.id,
          { node_id: nodeId, action_id: actionId, before_sequence: nodeCursor }
        );
        if (!isCurrent()) return;
        setNode((current) =>
          current && result.node
            ? { ...current, entries: [...current.entries, ...result.node.entries] }
            : current
        );
        setNodeCursor(
          result.node?.entries.length === 20 ? result.node.entries.at(-1)!.sequence : null
        );
      } catch (error) {
        if (isCurrent())
          setNodeError(error instanceof Error ? error.message : 'Cannot load older node history');
      } finally {
        if (isCurrent()) setNodeLoading(false);
      }
    },
    [candidate.id, candidate.projectId, enabled, nodeCursor, captureScope, scope]
  );

  const confirmPublish = useCallback(
    (outcome: WorkspaceAuthoringOutcome, basis?: WorkspaceAuthoringView['basis']) => {
      const saved = { outcome, basis };
      latestPublish.current = { scope, ...saved };
      setPublishReceipt({ ...saved, refreshed: false });
      setNewActivity(null);
      if (cache?.current?.key === cacheKey) cache.current = null;
      void load(true).catch(() => {
        // The write is confirmed. The read owns its separate error and retry.
      });
    },
    [cache, cacheKey, load, scope]
  );
  const lookupManualSave = useCallback(
    async (
      input: PublishWorkspaceAuthoringInput,
      signal?: AbortSignal
    ): Promise<WorkspaceAuthoringOutcome | undefined> => {
      const isCurrent = captureScope();
      const base = viewRef.current?.basis;
      if (!enabled || !isCurrent() || !base || signal?.aborted) return;
      const data = await getSharedApiClient()
        .workspaces.authoring.read(candidate.projectId, candidate.id, {
          action_id: input.request_id,
          limit: 1,
        })
        .catch(() => null);
      if (!isCurrent() || signal?.aborted || !data) return;
      const action = data.selected?.action;
      if (
        !action ||
        action.actionId !== input.request_id ||
        action.channel !== 'manual' ||
        action.beforeRevision !== input.expected_revision ||
        action.afterRevision > data.compositionRevision ||
        data.workspaceRevision < input.expected_workspace_revision ||
        data.basis.refName !== base.refName ||
        data.basis.refHead !== input.expected_ref_head ||
        data.basis.contentEpoch !== base.contentEpoch ||
        data.basis.baseDigest !== base.baseDigest ||
        !sameDraftEdit(data.selected?.before, action.operations, input.operations)
      )
        return;
      const result: WorkspaceAuthoringOutcome = {
        kind: 'reused',
        workspaceRevision: data.workspaceRevision,
        compositionRevision: action.afterRevision,
        action,
      };
      confirmPublish(result, base);
      return result;
    },
    [candidate.projectId, candidate.id, enabled, captureScope, confirmPublish]
  );

  const publish = useCallback(
    async (
      input:
        | PublishWorkspaceAuthoringInput
        | Omit<
            PublishWorkspaceAuthoringInput,
            'expected_workspace_revision' | 'expected_revision' | 'expected_ref_head'
          >,
      recover = false
    ) => {
      const isCurrent = captureScope();
      if (!view || !ownsState || !isCurrent()) throw new Error('Draft activity is not ready');
      setNotice(null);
      const api = getSharedApiClient().workspaces.authoring;
      const command =
        'expected_revision' in input
          ? input
          : {
              ...input,
              expected_workspace_revision: view.workspaceRevision,
              expected_revision: view.compositionRevision,
              expected_ref_head: view.basis.refHead,
            };
      const ensureCurrent = () => {
        if (!isCurrent()) throw new Error('Workspace changed. Refresh its Draft activity.');
      };
      let outcome: WorkspaceAuthoringOutcome | undefined;
      try {
        if (recover) {
          // An action lookup has a different 404 meaning from a missing Workspace.
          const found = await api
            .read(candidate.projectId, candidate.id, {
              action_id: command.request_id,
              limit: 1,
            })
            .catch((cause: unknown) => {
              if (cause instanceof T3xApiError && cause.status === 404) return null;
              // A failed lookup is not a rejection of the original write.
              if (
                cause instanceof T3xApiError &&
                cause.status < 500 &&
                ![401, 403].includes(cause.status)
              )
                throw new Error(cause.message, { cause });
              throw cause;
            });
          ensureCurrent();
          if (found) {
            const action = found.selected?.action;
            if (!action || action.afterRevision > found.compositionRevision)
              throw new Error('No matching save receipt was returned.');
            outcome = {
              kind: 'reused',
              action,
              workspaceRevision: found.workspaceRevision,
              compositionRevision: action.afterRevision,
            };
          }
          // No-change receipts have no action. An exact replay also resolves those;
          // the server checks identity and all preconditions before any new write.
        }
        outcome ??= await api.publish(candidate.projectId, candidate.id, command);
        ensureCurrent();
      } catch (cause) {
        ensureCurrent();
        if (cause instanceof T3xApiError && cause.status === 409) {
          await load(true).catch(() => undefined);
        } else clearDeniedAccess(cause);
        throw cause;
      }
      const matches =
        outcome.kind === 'no_change'
          ? outcome.receipt?.actionId === command.request_id &&
            outcome.receipt.outcome === 'no_change'
          : (outcome.kind === 'published' || outcome.kind === 'reused') &&
            outcome.action?.actionId === command.request_id &&
            outcome.action.beforeRevision === command.expected_revision &&
            // Where content is stored as trees, the server saves each edit at its stored path.
            (isSemanticEnvelope(view.current) ||
              sameDraftEdit(view.current, outcome.action.operations, command.operations));
      if (
        !matches ||
        (outcome.receipt && outcome.receipt.actionId !== command.request_id) ||
        !Number.isSafeInteger(outcome.workspaceRevision) ||
        !Number.isSafeInteger(outcome.compositionRevision) ||
        outcome.workspaceRevision < command.expected_workspace_revision ||
        outcome.compositionRevision < command.expected_revision
      ) {
        throw new ApiError('UNCONFIRMED', 'The receipt does not match this Draft save.');
      }
      confirmPublish(
        outcome,
        'expected_ref_head' in input
          ? { ...view.basis, refHead: input.expected_ref_head }
          : view.basis
      );
      setNotice(
        outcome.kind === 'no_change'
          ? 'The current Draft already has this value. No action was added.'
          : outcome.kind === 'reused'
            ? 'The original Draft save was confirmed.'
            : 'Saved as a new Draft action.'
      );
      return outcome;
    },
    [
      candidate.id,
      candidate.projectId,
      confirmPublish,
      view,
      ownsState,
      captureScope,
      load,
      clearDeniedAccess,
    ]
  );

  /** Fills an empty draft with the content of an older commit. */
  const restore = useCallback(
    async (commit: string) => {
      const isCurrent = captureScope();
      if (!view || !ownsState || !isCurrent()) throw new Error('Draft activity is not ready');
      try {
        const outcome = await getSharedApiClient().workspaces.authoring.restoreContent(
          candidate.projectId,
          candidate.id,
          {
            request_id: crypto.randomUUID(),
            source_commit_digest: commit,
            expected_workspace_revision: view.workspaceRevision,
            expected_ref_head: view.basis.refHead,
          }
        );
        if (isCurrent()) confirmPublish(outcome, view.basis);
        return outcome;
      } catch (cause) {
        if (isCurrent()) clearDeniedAccess(cause);
        throw cause;
      }
    },
    [
      candidate.id,
      candidate.projectId,
      captureScope,
      clearDeniedAccess,
      confirmPublish,
      ownsState,
      view,
    ]
  );

  const previewCandidate = useCallback(
    (transitionId: string, signal: AbortSignal) =>
      getSharedApiClient().workspaces.authoring.previewCandidate(
        candidate.projectId,
        candidate.id,
        transitionId,
        { signal }
      ),
    [candidate.id, candidate.projectId]
  );
  const publishCandidate = useCallback(
    async (transitionId: string, requestId: string, onConfirming?: () => void) => {
      const isCurrent = captureScope();
      if (!enabled || !isCurrent()) throw new Error('Draft activity is not ready');
      const api = getSharedApiClient().workspaces.authoring;
      const basis = viewRef.current?.basis;
      const outcome = await api
        .publishCandidate(candidate.projectId, candidate.id, transitionId, {
          request_id: requestId,
        })
        .then((result) => {
          if (
            result.kind !== 'no_change' &&
            (result.action?.actionId !== requestId ||
              result.action.generation?.transitionId !== transitionId)
          )
            throw new ApiError('UNCONFIRMED', 'The returned receipt does not match this proposal.');
          return result;
        })
        .catch(async (error: unknown): Promise<WorkspaceAuthoringOutcome> => {
          if (
            error instanceof T3xApiError &&
            error.status >= 400 &&
            error.status < 500 &&
            error.status !== 408
          )
            throw error;
          if (!isCurrent()) throw new Error('Workspace changed. Refresh its Draft activity.');
          onConfirming?.();
          const confirmed = await api
            .read(candidate.projectId, candidate.id, {
              action_id: requestId,
              limit: 1,
            })
            .catch(() => null);
          const action = confirmed?.selected?.action;
          if (
            !confirmed ||
            action?.actionId !== requestId ||
            action.generation?.transitionId !== transitionId
          )
            throw new ApiError(
              'TIMEOUT',
              'The Draft save could not be confirmed. Retry publication to check the same change.'
            );
          return {
            kind: 'reused',
            workspaceRevision: confirmed.workspaceRevision,
            compositionRevision: confirmed.compositionRevision,
            action,
          };
        });
      if (!isCurrent()) throw new Error('Workspace changed. Refresh its Draft activity.');
      confirmPublish(outcome, basis);
      setNotice(
        outcome.kind === 'no_change'
          ? 'This proposal is already reflected in the current Draft.'
          : outcome.kind === 'reused'
            ? 'The original Draft save was confirmed.'
            : 'Verified proposal published as a new Draft action.'
      );
      return outcome;
    },
    [candidate.id, candidate.projectId, confirmPublish, enabled, captureScope]
  );

  return {
    enabled,
    ownerKey,
    saveScope,
    confirmDeletion: async (actionId: string) => {
      const isCurrent = captureScope();
      const current = viewRef.current;
      if (!current || !enabled || !isCurrent())
        throw new Error('Refresh the Draft before confirming deletion.');
      await getSharedApiClient().workspaces.authoring.confirmDeletion(
        candidate.projectId,
        candidate.id,
        actionId,
        {
          expected_workspace_revision: current.workspaceRevision,
          expected_revision: current.compositionRevision,
          expected_ref_head: current.basis.refHead,
        }
      );
      if (!isCurrent()) throw new Error('Workspace changed. Refresh its Draft activity.');
      await load();
      if (!isCurrent()) throw new Error('Workspace changed. Refresh its Draft activity.');
      setNotice('Deletion confirmed by you. Prepare a new Review to include this authorization.');
    },
    view: ownsState ? view : null,
    actions: ownsState ? actions : [],
    cards: ownsState ? cards : {},
    ...(ownsState && operationItems.length ? { operationItems } : {}),
    error: ownsState ? error : null,
    loading: ownsState ? loading : enabled,
    cursor: ownsState ? cursor : null,
    node: ownsState ? node : null,
    inspectedAction: ownsState ? inspectedAction : null,
    nodeLoading: ownsState ? nodeLoading : false,
    nodeError: ownsState ? nodeError : null,
    nodeCursor: ownsState ? nodeCursor : null,
    notice: ownsState ? notice : null,
    clearDeniedAccess,
    savedOutcome: ownsState ? publishReceipt?.outcome.kind : undefined,
    savedRequestId: ownsState
      ? (publishReceipt?.outcome.action?.actionId ?? publishReceipt?.outcome.receipt?.actionId)
      : undefined,
    savedWorkspaceRevision: ownsState ? publishReceipt?.outcome.workspaceRevision : undefined,
    awaitingPublishRefresh: ownsState && publishReceipt?.refreshed === false,
    newActivity: ownsState ? newActivity : null,
    reconciling: ownsState ? reconciling : false,
    reconciliationError: ownsState ? reconciliationError : null,
    reconciliationPreview: ownsState ? reconciliationPreview : null,
    reconciliationDeciding: ownsState ? reconciliationDeciding : false,
    reconcile,
    prepareReconciliation,
    closeComparison: () => {
      setReconciliationPreview(null);
      setReconciliationError(null);
    },
    decideReconciliation,
    compositionRevision: ownsState ? view?.compositionRevision : undefined,
    workspaceRevision: ownsState ? view?.workspaceRevision : undefined,
    basis: ownsState ? view?.basis : undefined,
    refresh: (preserveInspected = false) => void load(preserveInspected).catch(() => {}),
    loadOlder: () => setPageCount((value) => value + 1),
    loadLatest: load,
    hold,
    held: ownsState && held,
    readCurrentDraft,
    inspectNode,
    selectActionNode,
    loadOlderNode,
    publish,
    restore,
    lookupManualSave,
    previewCandidate,
    publishCandidate,
  };
}
