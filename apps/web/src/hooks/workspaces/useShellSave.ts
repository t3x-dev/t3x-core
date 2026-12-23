import {
  type PublishWorkspaceAuthoringInput,
  T3xApiError,
  type WorkspaceAuthoringCard,
  type WorkspaceAuthoringOutcome,
} from '@t3x-dev/api-client';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { nextAuthoringRequestId } from '@/domain/workspaces/draftStructure';
import {
  assertStagedEditsCurrent,
  type StagedManualCard,
  stagedManualReason,
} from '@/domain/workspaces/manualStaging';
import type { ChatScope } from '@/domain/workspaces/richMessages';
import {
  manualSession,
  manualSubject,
  pendingManualSave,
  readManualSave,
  storeManualSave,
} from '@/infrastructure/manualSaveRecovery';
import type { LiveContext } from './useLiveWorkspaceChat';
import type { ShellEdits } from './useShellEdits';

interface Submission {
  input: PublishWorkspaceAuthoringInput;
  items: StagedManualCard[];
  session?: string;
  subject: string;
}
export interface ManualReceipt {
  cards: WorkspaceAuthoringCard[];
  input: PublishWorkspaceAuthoringInput;
  outcome: WorkspaceAuthoringOutcome;
  subject: string;
}

const unknownSave =
  'Save unconfirmed. Your changes may already be in the draft. Check the save status before retrying.';

export function useShellSave(
  edits: ShellEdits,
  activity: LiveContext['activity'],
  scope: ChatScope,
  revision: number,
  blocked: boolean
) {
  const subject = manualSubject(scope.projectId, scope.workspaceId, edits.view.basis);
  const [restoring, setRestoring] = useState(() => edits.canEdit && pendingManualSave(subject));
  const [restoreError, setRestoreError] = useState<string>();
  const [retry, setRetry] = useState(0);
  const lifetime = useRef<AbortController | undefined>(undefined);
  const [attempt, setAttempt] = useState<Submission>();
  const [phase, setPhase] = useState<'saving' | 'checking'>();
  const busy = phase !== undefined;
  const [error, setError] = useState<string | T3xApiError>();
  const [receipt, setReceipt] = useState<ManualReceipt>();
  const running = useRef(false);
  const latest = useRef(edits);
  latest.current = edits;
  const { view, items, setItems } = edits;
  const selected = items.filter((item) => item.selected);
  function acknowledge(batch: Submission, outcome: WorkspaceAuthoringOutcome) {
    const ids = new Set(batch.items.map((item) => item.id));
    storeManualSave(batch.session, batch.subject, batch.input, true);
    setReceipt({
      input: batch.input,
      outcome,
      subject: batch.subject,
      cards: batch.items.map((item) => item.card),
    });
    setAttempt(undefined);
    setError(undefined);
    setItems((current) => current.filter((item) => !ids.has(item.id)));
    return !latest.current.inputs.size && latest.current.items.every((item) => ids.has(item.id));
  }
  const recover = useEffectEvent(async (signal: AbortSignal) => {
    if (!edits.canEdit || running.current || attempt || !pendingManualSave(subject)) {
      setRestoring(false);
      return;
    }
    setRestoring(true);
    setRestoreError(undefined);
    try {
      const session = await manualSession(signal);
      if (signal.aborted) return;
      if (!session) {
        setRestoreError('Unable to verify the session for a previous save.');
        return;
      }
      const input = readManualSave(session, subject);
      if (!input || input.expected_ref_head !== view.basis.refHead) {
        if (pendingManualSave(subject))
          setRestoreError('The previous save cannot be reconstructed. Check Activity.');
        return;
      }
      const batch = { session, subject, input, items: [] };
      const confirmed = await activity.lookupManualSave(input, signal);
      if (signal.aborted) return;
      if (confirmed) acknowledge(batch, confirmed);
      else {
        setAttempt(batch);
        setError(unknownSave);
      }
    } finally {
      if (!signal.aborted) setRestoring(false);
    }
  });
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    void recover(controller.signal);
    return () => controller.abort();
  }, [subject, retry, edits.canEdit]);
  const frozen = busy || !!attempt || restoring || !!restoreError;
  const canSave =
    edits.canEdit &&
    !busy &&
    !restoring &&
    !restoreError &&
    (!attempt || attempt.subject === subject) &&
    !blocked &&
    !activity.awaitingPublishRefresh &&
    (!!attempt ||
      (!activity.error &&
        !view.synchronization?.required &&
        !edits.preview.error &&
        selected.length > 0));
  function toggle(id: string) {
    if (frozen) return;
    setError(undefined);
    setItems((current) =>
      current.map((item) => (item.id === id ? { ...item, selected: !item.selected } : item))
    );
  }
  function discard() {
    if (running.current || frozen) return false;
    setItems([]);
    edits.setInputs(new Map());
    setError(undefined);
    return true;
  }
  async function check() {
    const signal = lifetime.current?.signal;
    if (!attempt || attempt.subject !== subject || !signal || signal.aborted || running.current)
      return;
    running.current = true;
    setPhase('checking');
    setError(undefined);
    try {
      if (attempt.session && attempt.session !== (await manualSession(signal))) {
        if (!signal.aborted) setError('Unable to verify the original save session.');
        return;
      }
      if (signal.aborted) return;
      const confirmed = await activity.lookupManualSave(attempt.input, signal);
      if (signal.aborted) return;
      if (confirmed) acknowledge(attempt, confirmed);
      else setError(unknownSave);
    } finally {
      running.current = false;
      setPhase(undefined);
    }
  }
  async function save() {
    if (!canSave || running.current) return false;
    const signal = lifetime.current?.signal;
    if (!signal || signal.aborted) return false;
    let batch = attempt;
    if (!batch) {
      try {
        // A later edit may depend on one that is staying local, or vice versa.
        const after = assertStagedEditsCurrent(view.current, selected);
        assertStagedEditsCurrent(
          after,
          items.filter((item) => !item.selected)
        );
      } catch {
        setError('Some changes depend on one another. Select them together before saving.');
        return false;
      }
      batch = {
        items: selected,
        subject,
        input: {
          request_id: nextAuthoringRequestId(),
          expected_workspace_revision: revision,
          expected_revision: view.compositionRevision,
          expected_ref_head: view.basis.refHead,
          operations: selected.map((item) => item.operation),
          reason: stagedManualReason(selected),
        },
      };
    }
    running.current = true;
    setPhase('saving');
    setError(undefined);
    try {
      const session = await manualSession(signal);
      if (signal.aborted) return false;
      if (!session || (attempt && attempt.session !== session)) {
        setError('Unable to verify your session. No changes were sent.');
        return false;
      }
      batch = { ...batch, session };
      storeManualSave(session, subject, batch.input);
      try {
        const outcome = await activity.publish(batch.input);
        if (signal.aborted) return false;
        return acknowledge(batch, outcome);
      } catch (cause) {
        if (signal.aborted) return false;
        const refused =
          cause instanceof T3xApiError &&
          cause.status >= 400 &&
          cause.status < 500 &&
          cause.status !== 408;
        if (refused) {
          storeManualSave(session, subject, batch.input, true);
          setAttempt(undefined);
          setError(cause);
          return false;
        }
        setPhase('checking');
        const confirmed = await activity.lookupManualSave(batch.input, signal);
        if (signal.aborted) return false;
        if (confirmed) return acknowledge(batch, confirmed);
        setAttempt(batch);
        setError(unknownSave);
        return false;
      }
    } finally {
      running.current = false;
      setPhase(undefined);
    }
  }
  return {
    canSave,
    attempt,
    receipt: receipt?.subject === subject ? receipt : undefined,
    check,
    save,
    frozen,
    error: error instanceof T3xApiError ? 'Draft not saved. ' + error.message : error,
    refusal: error instanceof T3xApiError ? error : undefined,
    busy,
    checking: phase === 'checking',
    selected,
    toggle,
    discard,
    restoring,
    restoreError,
    retryRestore: () => setRetry((n) => n + 1),
    refreshPending:
      receipt?.subject === subject &&
      activity.awaitingPublishRefresh &&
      (activity.savedRequestId
        ? activity.savedRequestId === receipt.input.request_id
        : activity.savedWorkspaceRevision === receipt.outcome.workspaceRevision),
    readError: activity.error,
    refreshing: activity.loading,
    refresh: () => activity.refresh(),
  };
}
export type ShellSave = ReturnType<typeof useShellSave>;
