import {
  T3xApiError,
  type WorkspaceAuthoringAction,
  type WorkspaceGenerationPreview,
} from '@t3x-dev/api-client';
import { useEffect, useRef, useState } from 'react';
import type { ChatScope, ProposalBlock } from '@/domain/workspaces/richMessages';
import { readProposalReceipt } from '@/queries/proposalReceipt';
import type { useComposeActivity } from './useComposeActivity';

type Activity = ReturnType<typeof useComposeActivity>;
type Read = {
  key: string;
  preview?: WorkspaceGenerationPreview;
  saved?: WorkspaceAuthoringAction;
  unchanged?: boolean;
  error?: string;
};
type Write = {
  id: string;
  operationId: string;
  phase: 'saving' | 'checking' | 'unconfirmed' | 'refused' | 'complete';
  action?: WorkspaceAuthoringAction;
  message?: string;
  refusal?: T3xApiError;
};

export function useChatProposal(
  { projectId, workspaceId }: ChatScope,
  activity: Activity,
  revision: number | undefined,
  proposal: ProposalBlock | undefined,
  blocked: boolean,
  /** The AI is writing. The proposal stays readable, but cannot be applied yet. */
  waiting: boolean,
  readOnly: boolean,
  operationWarnings: string[] = []
) {
  const { transitionId, operationId } = proposal ?? {};
  const { compositionRevision, previewCandidate, publishCandidate, loadLatest } = activity;
  const [attempt, setAttempt] = useState(0);
  const [read, setRead] = useState<Read>();
  const [write, setWrite] = useState<Write>();
  const saving = useRef(false);
  const key = JSON.stringify([
    projectId,
    workspaceId,
    transitionId,
    operationId,
    revision,
    compositionRevision,
    attempt,
    readOnly,
    blocked,
  ]);
  const current = read?.key === key ? read : undefined;
  const result =
    write?.id === transitionId && write?.operationId === operationId ? write : undefined;
  const busy = write?.phase === 'saving' || write?.phase === 'checking';

  useEffect(() => {
    if (
      revision === undefined ||
      !transitionId ||
      !operationId ||
      blocked ||
      busy ||
      result?.phase === 'complete' ||
      result?.phase === 'refused'
    )
      return;
    setRead(undefined);
    const controller = new AbortController();
    const { signal } = controller;
    async function inspect(id: string, op: string): Promise<Read> {
      const receipt = await readProposalReceipt(projectId, workspaceId, op, id, signal);
      if (!receipt) throw new Error('The original proposal could not be verified.');
      if (receipt.status === 'published') return { key, saved: receipt.changes.action };
      if (receipt.status === 'no_change') return { key, unchanged: true };
      if (receipt.workspaceRevision !== undefined && receipt.workspaceRevision !== revision)
        throw new Error('This proposal is out of date. Request a new preview.');
      const preview = await previewCandidate(id, signal);
      if (
        preview.workspaceRevision !== revision ||
        preview.compositionRevision !== compositionRevision
      )
        throw new Error(
          'This proposal belongs to a different draft revision. Ask for a new preview.'
        );
      return { key, preview };
    }
    void inspect(transitionId, operationId).then(
      (next) => {
        if (signal.aborted) return;
        setRead(next);
        if (next.unchanged) {
          setWrite({
            id: transitionId,
            operationId,
            phase: 'complete',
            message: 'Already up to date. No action was added.',
          });
        } else if (next.saved) {
          setWrite({ id: transitionId, operationId, phase: 'complete', action: next.saved });
          // A lost acknowledgement may be recovered independently of the visible Draft.
          void loadLatest(true).catch(() => {});
        }
      },
      (cause: unknown) => {
        if (!signal.aborted)
          setRead({ key, error: cause instanceof Error ? cause.message : 'Preview unavailable.' });
      }
    );
    return () => controller.abort();
  }, [
    key,
    projectId,
    workspaceId,
    revision,
    compositionRevision,
    previewCandidate,
    loadLatest,
    operationId,
    transitionId,
    blocked,
    busy,
    result?.phase,
  ]);

  const canApply =
    !!transitionId &&
    current?.preview?.canApply === true &&
    !blocked &&
    !waiting &&
    !readOnly &&
    !busy &&
    (!result || result.phase === 'unconfirmed');
  async function apply() {
    if (!transitionId || !operationId || !canApply || saving.current) return;
    const id = transitionId;
    saving.current = true;
    setWrite({ id, operationId, phase: 'saving' });
    try {
      const outcome = await publishCandidate(id, 'compose:' + id, () =>
        setWrite({ id, operationId, phase: 'checking' })
      );
      setWrite({
        id,
        operationId,
        phase: 'complete',
        action: outcome.action,
        message:
          outcome.kind === 'no_change' ? 'Already up to date. No action was added.' : undefined,
      });
    } catch (cause) {
      const status = cause instanceof Error && 'status' in cause ? Number(cause.status) : 0;
      const refused = status >= 400 && status < 500 && status !== 408;
      setWrite({
        id,
        operationId,
        phase: refused ? 'refused' : 'unconfirmed',
        message:
          refused && cause instanceof Error
            ? 'Draft not saved. ' + cause.message
            : 'Save unconfirmed. Check its status before retrying.',
        refusal: refused && cause instanceof T3xApiError ? cause : undefined,
      });
      if (!refused) setAttempt((value) => value + 1);
    } finally {
      saving.current = false;
    }
  }
  return {
    transitionId,
    operationId,
    preview: current?.preview && {
      ...current.preview,
      canApply: !readOnly && current.preview.canApply === true,
      warnings: [...new Set([...operationWarnings, ...current.preview.warnings])],
    },
    error: current?.error,
    retry: () => setAttempt((value) => value + 1),
    busy,
    checking:
      result?.phase === 'checking' || (result?.phase === 'unconfirmed' && !blocked && !current),
    write,
    currentWrite: result,
    canApply,
    apply,
  };
}
