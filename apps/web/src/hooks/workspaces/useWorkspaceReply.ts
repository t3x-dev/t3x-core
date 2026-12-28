import type { WorkspaceAssistantReceipt } from '@t3x-dev/api-client';
import { useEffect, useState } from 'react';
import type { ReplyTarget } from '@/domain/workspaces/chatReferences';
import { getSharedApiClient } from '@/infrastructure/sharedApiClient';
import { readProposalReceipt } from '@/queries/proposalReceipt';

type Result = {
  changes?: WorkspaceAssistantReceipt['changes'];
  commit?: WorkspaceAssistantReceipt['commit'];
  status?: 'candidate' | 'no_change';
  workspaceRevision?: number;
  error?: string;
};

async function readReply(
  projectId: string,
  workspaceId: string,
  target: Extract<ReplyTarget, { kind: 'turn' }>,
  signal: AbortSignal
): Promise<Result> {
  const { actionId, operationId, transitionId } = target;
  if (operationId && transitionId) {
    const receipt = await readProposalReceipt(
      projectId,
      workspaceId,
      operationId,
      transitionId,
      signal
    );
    if (!receipt || (actionId && receipt.status !== 'published'))
      throw new Error('The original receipt could not be verified.');
    if (receipt.status !== 'published') return receipt;
    if (!actionId || receipt.changes.action.actionId === actionId)
      return { changes: receipt.changes, commit: receipt.commit };
  } else if (actionId) {
    const { selected } = await getSharedApiClient().workspaces.authoring.read(
      projectId,
      workspaceId,
      { action_id: actionId, limit: 1 }
    );
    if (
      selected?.action.actionId === actionId &&
      (!transitionId || selected.action.generation?.transitionId === transitionId)
    )
      return { changes: selected };
  }
  throw new Error(
    'The original Draft action is unavailable. Check the recorded operations in Changes.'
  );
}

export function useReplyResult(projectId: string, workspaceId: string, target: ReplyTarget) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result & { target: ReplyTarget }>();
  useEffect(() => {
    if (target.kind !== 'turn') return;
    const controller = new AbortController();
    void readReply(projectId, workspaceId, target, controller.signal).then(
      (next) => {
        if (!controller.signal.aborted) setResult({ target, ...next });
      },
      (cause: unknown) => {
        if (!controller.signal.aborted)
          setResult({
            target,
            error:
              cause instanceof Error ? cause.message : 'Could not read the original Draft action.',
          });
      }
    );
    return () => controller.abort();
  }, [projectId, workspaceId, target, attempt]);
  return {
    ...(result?.target === target ? result : {}),
    retry: () => {
      setResult(undefined);
      setAttempt((n) => n + 1);
    },
  };
}

// Existing action readers only accept recorded changes. The Shell receipt can
// also present a verified proposal that has no saved action.
export function useWorkspaceReply(projectId: string, workspaceId: string, target: ReplyTarget) {
  const result = useReplyResult(projectId, workspaceId, target);
  if (result.status)
    return {
      ...result,
      error: 'No Draft save was found for this proposal. Request a fresh preview to continue.',
    };
  return result;
}
