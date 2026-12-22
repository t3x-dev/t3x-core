import {
  type PublishWorkspaceAuthoringInput,
  T3xApiError,
  type TransitionProtocolValue,
} from '@t3x-dev/api-client';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { nextAuthoringRequestId } from '@/domain/workspaces/draftStructure';
import {
  assertStagedEditsCurrent,
  type StagedManualCard,
  stagedManualReason,
} from '@/domain/workspaces/manualStaging';
import {
  draftSaveSession,
  forgetDraftSave,
  readDraftSave,
  rememberDraftSave,
} from '@/infrastructure/draftSaveRecovery';
import type { useComposeActivity } from './useComposeActivity';

type Attempt = {
  edits: StagedManualCard[];
  restored?: boolean;
  input: PublishWorkspaceAuthoringInput;
  preview?: TransitionProtocolValue;
};

/** Owned by the keyed Compose surface. Only applied Content edits enter this queue. */
export function useDraftSaveQueue(
  activity: Pick<
    ReturnType<typeof useComposeActivity>,
    | 'saveScope'
    | 'view'
    | 'publish'
    | 'newActivity'
    | 'awaitingPublishRefresh'
    | 'savedWorkspaceRevision'
    | 'loading'
  >,
  blocked: boolean,
  refreshWorkspace: (revision: number) => Promise<void>
) {
  const scope = activity.saveScope;
  const [offline, setOffline] = useState(
    () => typeof navigator !== 'undefined' && navigator.onLine === false
  );
  const [reconnect, setReconnect] = useState(false);
  const interrupted = useRef(false);
  const session = useRef<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [items, setItems] = useState<StagedManualCard[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState<Attempt | null>(null);
  const [confirmed, setConfirmed] = useState<{
    revision: number;
    preview?: TransitionProtocolValue;
  }>();
  const latest = useRef(items);
  const sending = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    const disconnect = () => {
      setOffline(true);
      setReconnect(true);
    };
    const connect = () => {
      setOffline(false);
      setReconnect(true);
    };
    window.addEventListener('offline', disconnect);
    window.addEventListener('online', connect);
    return () => {
      window.removeEventListener('offline', disconnect);
      window.removeEventListener('online', connect);
    };
  }, []);
  useEffect(() => {
    const record = scope && readDraftSave(scope);
    if (!record || session.current || sending.current) return;
    setRestoring(true);
    if (offline) return;
    let active = true;
    setRestoreFailed(false);
    void draftSaveSession()
      .then((verified) => {
        if (!active) return;
        if (record.session !== verified) {
          setError(null);
          forgetDraftSave(scope, record.input.request_id);
          return;
        }
        session.current = verified;
        setRetry({ edits: record.edits, restored: true, input: record.input });
        setError('A previous save is unconfirmed. Retry to check its receipt first.');
      })
      .catch(() => {
        if (!active) return;
        setRestoreFailed(true);
        setError('Cannot verify the previous session. Reconnect or reload before editing.');
      })
      .finally(() => {
        if (active) setRestoring(false);
      });
    return () => {
      active = false;
    };
  }, [scope, offline]);
  const replace = useCallback((next: StagedManualCard[]) => {
    latest.current = next;
    setItems(next);
  }, []);
  const append = useCallback(
    (added: StagedManualCard[]) => {
      if (added.length) replace([...latest.current, ...added]);
    },
    [replace]
  );
  const view = activity.view;
  // Keep the editor usable during readback, but never use the preview as a write basis.
  const publishedCurrent = !view
    ? undefined
    : activity.awaitingPublishRefresh
      ? confirmed?.revision === activity.savedWorkspaceRevision
        ? confirmed?.preview
        : undefined
      : view.current;
  const workingCopy = useMemo(() => {
    if (restoring || retry?.restored || publishedCurrent === undefined)
      return { document: undefined, error: null };
    try {
      return { document: assertStagedEditsCurrent(publishedCurrent, items), error: null };
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : 'Could not apply local changes.';
      return { document: undefined, error: `Local preview unavailable. ${reason}` };
    }
  }, [publishedCurrent, items, restoring, retry?.restored]);
  const canSave = Boolean(
    (items.length || retry) &&
      !offline &&
      !restoring &&
      !restoreFailed &&
      (retry || workingCopy.document !== undefined) &&
      view?.current !== undefined &&
      !pending &&
      !blocked &&
      !activity.loading &&
      !activity.awaitingPublishRefresh &&
      (retry || (!activity.newActivity && !view.synchronization?.required))
  );

  async function save() {
    if (!canSave || !view || sending.current || latest.current !== items) return false;
    setReconnect(false);
    interrupted.current = false;
    sending.current = true;
    setPending(true);
    setError(null);
    let attempt = retry;
    try {
      // Verify the principal again before replay, including after a tab/session change.
      if (scope) {
        const verified = await draftSaveSession();
        if (!mounted.current) return false;
        if (!verified || (session.current && session.current !== verified)) {
          setError('Account changed. Reopen this Workspace to continue.');
          return false;
        }
        session.current = verified;
      }
      // An ambiguous response must reuse the exact request, even if more edits arrived.
      if (!attempt) {
        if (workingCopy.document === undefined) return false;
        attempt = {
          preview: workingCopy.document,
          edits: items,
          input: {
            request_id: nextAuthoringRequestId(),
            expected_workspace_revision: view.workspaceRevision,
            expected_revision: view.compositionRevision,
            expected_ref_head: view.basis.refHead,
            operations: items.map((item) => item.operation),
            reason: stagedManualReason(items),
          },
        };
      }
      if (scope && session.current)
        rememberDraftSave(scope, {
          session: session.current,
          input: attempt.input,
          edits: attempt.edits.map(({ id, operation, card, reason, createdAt }) => ({
            id,
            operation,
            card,
            reason,
            createdAt,
          })),
        });
      const outcome = retry
        ? await activity.publish(attempt.input, true)
        : await activity.publish(attempt.input);
      if (!mounted.current) return false;
      if (scope) forgetDraftSave(scope, attempt.input.request_id);
      const { edits, preview } = attempt;
      const ids = new Set(edits.map((item) => item.id));
      setConfirmed({ revision: outcome.workspaceRevision, preview });
      setRetry(null);
      replace(latest.current.filter((item) => !ids.has(item.id)));
      // A confirmed write is never retried on a read failure. The parent handles metadata errors.
      void refreshWorkspace(outcome.workspaceRevision);
      return latest.current.length === 0;
    } catch (cause) {
      if (!mounted.current) return false;
      interrupted.current = !attempt && !(cause instanceof T3xApiError);
      if (
        cause instanceof T3xApiError &&
        cause.status >= 400 &&
        cause.status < 500 &&
        cause.status !== 408
      ) {
        if (scope && attempt) forgetDraftSave(scope, attempt.input.request_id);
        if (attempt?.restored && ![401, 403, 404].includes(cause.status)) {
          // After a definite rejection, show the original values against the latest Draft.
          replace([...attempt.edits, ...latest.current]);
        }
        attempt = null;
      }
      setRetry(attempt);
      setError(
        attempt
          ? 'Save is not yet confirmed. Retry the original save before saving other changes.'
          : cause instanceof Error
            ? cause.message
            : 'Could not save your Draft.'
      );
      return false;
    } finally {
      sending.current = false;
      if (mounted.current) setPending(false);
    }
  }
  const flush = useEffectEvent((batch: StagedManualCard[]) => {
    if (items !== batch || (error && !(reconnect && (retry || interrupted.current)))) return;
    void save();
  });
  useEffect(() => {
    if (!canSave || (error && !(reconnect && (retry || interrupted.current)))) return;
    const timer = window.setTimeout(() => flush(items), 450);
    return () => window.clearTimeout(timer);
  }, [canSave, error, items, reconnect, retry]);

  const recoveryRequired = Boolean(retry) || restoring || restoreFailed;
  return {
    items,
    append,
    pending,
    error,
    offline,
    restoring,
    retryOriginal: Boolean(retry),
    recoveryRequired,
    dirty: items.length > 0 || recoveryRequired,
    save,
    canSave,
    current: publishedCurrent,
    workingCopy,
    discard() {
      // Discarding a local edit cannot cancel a write the server may already have applied.
      if (sending.current || recoveryRequired) return false;
      replace([]);
      setError(null);
      return true;
    },
  };
}
