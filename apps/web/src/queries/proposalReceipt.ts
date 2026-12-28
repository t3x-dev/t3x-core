import { recoverWorkspaceAssistantOperation } from '@/infrastructure/workspaceAssistant';

// The operation identifies the request. A successful lookup alone doesn't prove
// that this candidate was saved, or that the returned action belongs to it.
export async function readProposalReceipt(
  projectId: string,
  workspaceId: string,
  operationId: string,
  transitionId: string,
  signal: AbortSignal
) {
  const receipt = await recoverWorkspaceAssistantOperation(
    projectId,
    workspaceId,
    operationId,
    signal
  );
  if (receipt.operationId !== operationId || receipt.transitionId !== transitionId) return;
  if (receipt.status === 'candidate' || receipt.status === 'no_change')
    return { status: receipt.status, workspaceRevision: receipt.workspaceRevision } as const;
  const { changes, commit } = receipt;
  if (
    receipt.status === 'published' &&
    receipt.actionId &&
    changes?.action?.actionId === receipt.actionId &&
    changes.action.generation?.transitionId === transitionId &&
    Array.isArray(changes.cards)
  )
    return { status: 'published', changes, commit } as const;
}
