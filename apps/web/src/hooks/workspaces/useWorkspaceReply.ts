import type { WorkspaceAssistantReceipt } from '@t3x-dev/api-client';
import { useEffect, useState } from 'react';
import type { ReplyTarget } from '@/domain/workspaces/chatReferences';
import { getSharedApiClient } from '@/infrastructure/sharedApiClient';
import { recoverWorkspaceAssistantOperation } from '@/infrastructure/workspaceAssistant';

type Result = { changes?: WorkspaceAssistantReceipt['changes']; error?: string };

async function readReply(
  projectId: string,
  workspaceId: string,
  target: Extract<ReplyTarget, { kind: 'turn' }>,
  signal: AbortSignal
) {
  const { actionId, operationId, transitionId } = target;
  if (operationId && transitionId) {
    const receipt = await recoverWorkspaceAssistantOperation(
      projectId,
      workspaceId,
      operationId,
      signal
    );
    if (receipt.operationId !== operationId || receipt.transitionId !== transitionId)
      throw new Error(
        'The original receipt could not be verified. Check the recorded operations in Changes.'
      );
    if (receipt.status === 'candidate')
      throw new Error(
        'No Draft save was found for this proposal. Request a fresh preview to continue.'
      );
    if (
      receipt.status === 'published' &&
      receipt.changes &&
      receipt.changes.action.generation?.transitionId === transitionId &&
      receipt.changes.action.actionId === receipt.actionId &&
      (!actionId || receipt.actionId === actionId)
    )
      return receipt.changes;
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
      return selected;
  }
  throw new Error(
    'The original Draft action is unavailable. Check the recorded operations in Changes.'
  );
}

export function useWorkspaceReply(projectId: string, workspaceId: string, target: ReplyTarget) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result & { target: ReplyTarget }>();
  useEffect(() => {
    if (target.kind !== 'turn') return;
    const controller = new AbortController();
    void readReply(projectId, workspaceId, target, controller.signal).then(
      (changes) => {
        if (!controller.signal.aborted) setResult({ target, changes });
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
