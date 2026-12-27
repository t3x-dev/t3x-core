import type { WorkspaceAssistantEvent } from '@t3x-dev/api-client';
import {
  advanceOperation,
  type OperationEvent,
  type WorkspaceAssistantActivity,
} from '@/domain/workspaces/assistantRun';
import {
  recoverWorkspaceAssistantOperation,
  streamWorkspaceAssistant,
  type WorkspaceAssistantContext,
} from '@/infrastructure/workspaceAssistant';

type Completion = Extract<WorkspaceAssistantEvent, { type: 'done' }>;
interface ReplyRequest {
  projectId: string;
  context: WorkspaceAssistantContext;
  turn: { conversationId: string; userTurnHash: string };
  options: Parameters<typeof streamWorkspaceAssistant>[3];
  assertOwner: () => void;
  currentContext: () => WorkspaceAssistantContext;
  onActivity: (activity: WorkspaceAssistantActivity) => void;
  onText: (content: string, final: boolean) => void;
  onWarning: (warning: string) => void;
}

// The server saves assistant turns. A disconnected client can look up the
// outcome of a started proposal, never rerun it or synthesize a saved reply.
export async function receiveWorkspaceReply(request: ReplyRequest) {
  const { projectId, context, turn, options, onActivity, onText, onWarning } = request;
  const { userTurnHash } = turn;
  function checkSession() {
    request.assertOwner();
    options.signal.throwIfAborted();
  }

  const operations: OperationEvent[] = [];
  const candidates = new Map<string, boolean>();
  const delivered = new Set<string>();
  let activity: WorkspaceAssistantActivity = {
    turnId: userTurnHash,
    phase: 'reading',
    operations: [],
  };
  let text = '';
  // Shown while it is being written. It never becomes part of a saved reply.
  let provisional = '';
  let lastDeltaLength = 0;
  let done: Completion | undefined;
  let failure: { cause: unknown } | undefined;

  // Only a request *started* in Compose may invoke a Compose callback.
  // On remount use the latest callback for the same Workspace and session.
  function compose() {
    const current = request.currentContext();
    if (
      !context.richMessages &&
      !current.richMessages &&
      context.workspaceId === current.workspaceId
    )
      return current;
  }
  function deliver(id: string, turnId: string) {
    if (delivered.has(id) || !candidates.has(id)) return;
    delivered.add(id);
    if (candidates.get(id)) compose()?.onCandidate?.(id, turnId, true);
    else compose()?.onCandidate?.(id, turnId);
  }

  function observeOperation(event: OperationEvent) {
    const next = advanceOperation(activity, event, !!text);
    if (!next) return;
    activity = next.activity;
    onActivity(activity);
    const { entry } = next;
    if (entry.status !== 'completed') return;
    operations.push(event);
    const { transitionId, warnings, schema } = entry;
    // Rich replies display these warnings alongside the verified preview.
    if (warnings?.length && !(context.richMessages && transitionId))
      onWarning(warnings.slice(0, 3).join(' '));
    if (schema) compose()?.onSchemaSettings?.(schema.conversationId);
    if (transitionId)
      candidates.set(transitionId, candidates.get(transitionId) === true || !!entry.previewOnly);
  }

  checkSession();
  try {
    for await (const event of streamWorkspaceAssistant(projectId, context, turn, options)) {
      checkSession();
      if (event.type === 'error') throw new Error(event.message ?? 'Assistant failed');
      if (event.type === 'done') {
        if (event.reason === 'cancelled') throw new DOMException('Cancelled', 'AbortError');
        const final = event.content ?? text;
        if (context.richMessages && final.trim() && !event.turnHash)
          throw new Error('The assistant reply could not be verified. Reopen the conversation.');
        if (final !== text) lastDeltaLength = Math.max(0, final.length - text.length);
        text = final;
        onText(text, true);
        if (event.reason === 'step_limit')
          onWarning('Assistant reached its step limit. Saved proposals remain available.');
        done = event;
        break;
      }
      switch (event.type) {
        case 'context':
          onActivity(activity);
          break;
        case 'text':
          if (activity.phase !== 'responding') {
            activity = { ...activity, phase: 'responding' };
            onActivity(activity);
          }
          lastDeltaLength = event.content.length;
          if (event.provisional) provisional += event.content;
          else {
            text += event.content;
            provisional = '';
          }
          onText(text + provisional, false);
          break;
        case 'operation':
          if (provisional) {
            provisional = '';
            onText(text, false);
          }
          observeOperation(event);
          break;
        case 'proposal_ready':
          if (candidates.has(event.transitionId) && !delivered.has(event.transitionId)) {
            activity = { ...activity, phase: 'responding' };
            onActivity(activity);
            deliver(event.transitionId, userTurnHash);
          }
          break;
      }
    }
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    failure = { cause };
  }

  checkSession();
  if (!done && !failure)
    onWarning('The reply was interrupted. Check saved proposals before retrying.');
  for (const op of activity.operations) {
    if (op.status !== 'started' || op.name !== 'requestProposal') continue;
    const receipt = await recoverWorkspaceAssistantOperation(
      projectId,
      context.workspaceId,
      op.id,
      options.signal
    ).catch(() => undefined);
    checkSession();
    if (
      receipt?.operationId === op.id &&
      receipt.status === 'candidate' &&
      typeof receipt.transitionId === 'string' &&
      receipt.transitionId.trim()
    ) {
      candidates.set(receipt.transitionId, true);
      if (context.richMessages)
        onWarning('A proposal was saved. Reopen the conversation to check its receipt.');
    } else onWarning('Connection ended. Recheck saved proposals before retrying.');
  }

  const replyId = done?.turnHash ?? (done ? `reply-${userTurnHash}` : userTurnHash);
  const turnId = delivered.size ? userTurnHash : replyId;
  for (const id of candidates.keys()) deliver(id, replyId);
  onActivity({ ...activity, turnId, phase: done ? 'complete' : 'error' });
  if (failure) throw failure.cause;
  if (!done || !text.trim()) return;
  return {
    lastDeltaLength,
    message: {
      id: replyId,
      role: 'assistant' as const,
      content: text,
      rings: {
        workspace_assistant: {
          operations,
          ...(done.richMessage !== undefined ? { richMessage: done.richMessage } : {}),
        },
      },
    },
  };
}
