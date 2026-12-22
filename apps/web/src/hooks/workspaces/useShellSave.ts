import {
  type PublishWorkspaceAuthoringInput,
  T3xApiError,
  type WorkspaceAuthoringOutcome,
} from '@t3x-dev/api-client';
import { useRef, useState } from 'react';
import { nextAuthoringRequestId } from '@/domain/workspaces/draftStructure';
import {
  assertStagedEditsCurrent,
  type StagedManualCard,
  selectedStagedItems,
  stagedManualReason,
} from '@/domain/workspaces/manualStaging';
import type { LiveContext } from './useLiveWorkspaceChat';
import type { ShellEdits } from './useShellEdits';

interface Submission {
  input: PublishWorkspaceAuthoringInput;
  items: StagedManualCard[];
}
export interface ManualReceipt extends Submission {
  outcome: WorkspaceAuthoringOutcome;
}

export function useShellSave(
  edits: ShellEdits,
  activity: LiveContext['activity'],
  revision: number,
  blocked: boolean
) {
  const [attempt, setAttempt] = useState<Submission>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [receipt, setReceipt] = useState<ManualReceipt>();
  const running = useRef(false);
  const latest = useRef(edits);
  latest.current = edits;
  const { view, items, setItems } = edits;
  const selected = selectedStagedItems(items);
  const frozen = busy || !!attempt;
  const canSave =
    edits.canEdit &&
    !busy &&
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
    if (running.current) return;
    setItems([]);
    edits.setInputs(new Map());
    setError(undefined);
  }
  async function save() {
    if (!canSave || running.current) return false;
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
    setBusy(true);
    setError(undefined);
    try {
      const outcome = await activity.publish(batch.input);
      const ids = new Set(batch.items.map((item) => item.id));
      setReceipt({ ...batch, outcome });
      setAttempt(undefined);
      setItems((current) => current.filter((item) => !ids.has(item.id)));
      return !latest.current.inputs.size && latest.current.items.every((item) => ids.has(item.id));
    } catch (cause) {
      const refused =
        cause instanceof T3xApiError &&
        cause.status >= 400 &&
        cause.status < 500 &&
        cause.status !== 408;
      setAttempt(refused ? undefined : batch);
      setError(
        refused
          ? cause.message
          : 'Save unconfirmed. Check the original save before making another one.'
      );
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return {
    canSave,
    attempt,
    receipt,
    save,
    frozen,
    error,
    busy,
    selected,
    toggle,
    discard,
    refreshPending: activity.awaitingPublishRefresh,
    readError: activity.error,
    refresh: () => activity.refresh(),
  };
}
export type ShellSave = ReturnType<typeof useShellSave>;
