import {
  type WorkspaceReconciliationDecisionInput as Input,
  type WorkspaceReconciliationResolution as Resolution,
  T3xApiError,
} from '@t3x-dev/api-client';
import { useEffect, useRef, useState } from 'react';
import {
  manualSession,
  pendingManualSave,
  readReconciliation,
  storeReconciliation,
} from '@/infrastructure/manualSaveRecovery';
import type { LiveContext } from './useLiveWorkspaceChat';

type Attempt = { input: Input; session: string };
export function useShellReconciliation({
  candidate,
  activity,
  canEdit,
}: Pick<LiveContext, 'candidate' | 'activity' | 'canEdit'>) {
  const subject = JSON.stringify([
    'workspace-reconciliation',
    candidate.projectId,
    candidate.id,
    candidate.targetBranch,
  ]);
  const [pending, setPending] = useState<Attempt>();
  const [busy, setBusy] = useState(() => pendingManualSave(subject));
  const [error, setError] = useState<string>();
  const [restoreError, setRestoreError] = useState(false);
  const [retry, setRetry] = useState(0);
  const life = useRef<AbortController | null>(null);
  const running = useRef(false);
  useEffect(() => {
    const lifetime = new AbortController();
    life.current = lifetime;
    const { signal } = lifetime;
    async function restore() {
      if (!pendingManualSave(subject)) return;
      setBusy(true);
      const session = await manualSession(signal);
      if (signal.aborted) return;
      if (!session) {
        setRestoreError(true);
        setError('Could not verify the session for a previous draft command.');
      } else {
        const input = readReconciliation(session, subject);
        const invalid = !input && pendingManualSave(subject);
        setRestoreError(invalid);
        setError(
          invalid ? 'The previous draft command could not be verified. Check Activity.' : undefined
        );
        if (input) setPending({ session, input });
      }
      setBusy(false);
    }
    void restore();
    return () => lifetime.abort();
  }, [subject, retry]);
  async function run(
    action: 'adopt' | 'resolve' | 'reset_content',
    resolutions?: Resolution[],
    original?: Attempt
  ) {
    const signal = life.current?.signal;
    const preview = activity.reconciliationPreview;
    if (
      !signal ||
      signal.aborted ||
      !canEdit ||
      busy ||
      running.current ||
      restoreError ||
      (!original && (!preview || pending || activity.newActivity || activity.error))
    )
      return false;
    const input: Input = original?.input ?? {
      request_id: crypto.randomUUID(),
      expected_workspace_revision: preview!.workspaceRevision,
      expected_ref_head: preview!.currentRefHead,
      preparation_digest: preview!.preparationDigest,
      action,
      ...(resolutions ? { resolutions } : {}),
    };
    setBusy(true);
    setError(undefined);
    running.current = true;
    try {
      const session = await manualSession(signal);
      if (signal.aborted) return false;
      if (!session || (original && original.session !== session)) {
        setError('Could not verify your session. No command was sent.');
        return false;
      }
      return await activity.decideReconciliation(input.action, input.resolutions, undefined, {
        input,
        onSend: () => storeReconciliation(session, subject, input),
        onResult: (cause) => {
          if (signal.aborted) return;
          if (
            cause === undefined ||
            (cause instanceof T3xApiError &&
              cause.status >= 400 &&
              cause.status < 500 &&
              cause.status !== 408)
          ) {
            storeReconciliation(session, subject, input, true);
            setPending(undefined);
          } else setPending({ input, session });
        },
      });
    } finally {
      running.current = false;
      if (!signal.aborted) setBusy(false);
    }
  }
  return {
    busy,
    error,
    restoreError,
    blocked: busy || !!pending || restoreError,
    run,
    pending: pending?.input,
    retryRestore: () => setRetry((n) => n + 1),
    retry: () =>
      pending
        ? run(
            pending.input.action === 'reset_content'
              ? 'reset_content'
              : pending.input.action === 'resolve'
                ? 'resolve'
                : 'adopt',
            undefined,
            pending
          )
        : Promise.resolve(false),
  };
}
