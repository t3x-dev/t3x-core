import type { WorkspaceAuthoringAction, WorkspaceGenerationPreview } from '@t3x-dev/api-client';
import { useEffect, useRef, useState } from 'react';
import type { ChatScope, ProposalBlock } from '@/domain/workspaces/richMessages';
import { recoverWorkspaceAssistantOperation } from '@/infrastructure/workspaceAssistant';
import type { useComposeActivity } from './useComposeActivity';

type Activity = ReturnType<typeof useComposeActivity>;
type Read = {
  key: string;
  preview?: WorkspaceGenerationPreview;
  saved?: WorkspaceAuthoringAction;
  error?: string;
};
type Write = {
  id: string;
  phase: 'saving' | 'checking' | 'unconfirmed' | 'refused' | 'complete';
  action?: WorkspaceAuthoringAction;
  message?: string;
};

export function useChatProposal(
  { projectId, workspaceId }: ChatScope,
  activity: Activity,
  revision: number,
  proposal: ProposalBlock | undefined,
  blocked: boolean,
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
  const result = write?.id === transitionId ? write : undefined;
  const busy = write?.phase === 'saving' || write?.phase === 'checking';

  useEffect(() => {
    if (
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
      const receipt = await recoverWorkspaceAssistantOperation(projectId, workspaceId, op, signal);
      if (receipt.operationId !== op || receipt.transitionId !== id)
        throw new Error('The original proposal could not be verified.');
      const action = receipt.changes?.action;
      if (
        receipt.status === 'published' &&
        action &&
        action.actionId === receipt.actionId &&
        action.generation?.transitionId === id
      )
        return { key, saved: action };
      if (
        receipt.status !== 'candidate' ||
        (receipt.workspaceRevision !== undefined && receipt.workspaceRevision !== revision)
      )
        throw new Error('This proposal is out of date. Request a new preview.');
      const preview = await previewCandidate(id, signal);
      if (
        preview.workspaceRevision !== revision ||
        preview.compositionRevision !== compositionRevision
      )
        throw new Error('This proposal belongs to a different Draft revision.');
      return { key, preview };
    }
    void inspect(transitionId, operationId).then(
      (next) => {
        if (signal.aborted) return;
        setRead(next);
        if (next.saved) {
          setWrite({ id: transitionId, phase: 'complete', action: next.saved });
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
    !readOnly &&
    !busy &&
    (!result || result.phase === 'unconfirmed');
  async function apply() {
    if (!transitionId || !canApply || saving.current) return;
    const id = transitionId;
    saving.current = true;
    setWrite({ id, phase: 'saving' });
    try {
      const outcome = await publishCandidate(id, 'compose:' + id, () =>
        setWrite({ id, phase: 'checking' })
      );
      setWrite({
        id,
        phase: 'complete',
        action: outcome.action,
        message: outcome.kind === 'no_change' ? 'No change to the saved Draft.' : undefined,
      });
    } catch (cause) {
      const status = cause instanceof Error && 'status' in cause ? Number(cause.status) : 0;
      const refused = status >= 400 && status < 500 && status !== 408;
      setWrite({
        id,
        phase: refused ? 'refused' : 'unconfirmed',
        message: cause instanceof Error ? cause.message : 'Draft save unconfirmed.',
      });
      if (!refused) setAttempt((value) => value + 1);
    } finally {
      saving.current = false;
    }
  }
  return {
    transitionId,
    preview: current?.preview && {
      ...current.preview,
      canApply: !readOnly && current.preview.canApply === true,
      warnings: [...new Set([...operationWarnings, ...current.preview.warnings])],
    },
    error: current?.error,
    retry: () => setAttempt((value) => value + 1),
    busy,
    write,
    canApply,
    apply,
  };
}
