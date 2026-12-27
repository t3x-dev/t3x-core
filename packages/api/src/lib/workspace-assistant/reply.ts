import { type WorkspaceRichMessage, WorkspaceRichMessageSchema } from '@t3x-dev/api-client';
import { insertTurn } from '@t3x-dev/storage';
import { InferenceExecutionError } from '../inference';
import { chatWithWorkspace, type WorkspaceChatInput } from './chat';
import type { WorkspaceChatEvent } from './contracts';

type Progress = Exclude<WorkspaceChatEvent, { type: 'done' }>;
type Terminal = Extract<WorkspaceChatEvent, { type: 'done' }> & {
  turnHash?: string;
  richMessage?: WorkspaceRichMessage;
  content: string;
};

// A provider finishing its response is distinct from the application
// acknowledging a durable assistant turn. Keep the latter behind insertTurn.
export async function deliverWorkspaceReply(
  input: WorkspaceChatInput,
  send: (event: Progress | Terminal) => Promise<void>
) {
  const { projectId, conversationId } = input.context;
  const operations: Extract<Progress, { type: 'operation' }>[] = [];
  let richMessage: WorkspaceRichMessage | undefined;
  let content = '';
  const progress: { candidate?: { id: string; ready: boolean }; reason?: Terminal['reason'] } = {};
  async function observe(event: WorkspaceChatEvent) {
    switch (event.type) {
      case 'context':
        if (event.subject) richMessage = WorkspaceRichMessageSchema.parse(event.subject);
        break;
      case 'text':
        if (!event.provisional) content += event.content;
        break;
      case 'proposal_ready':
        if (progress.candidate?.id !== event.transitionId)
          throw new TypeError('The proposal receipt does not match this reply.');
        progress.candidate.ready = true;
        break;
      case 'operation': {
        if (event.status !== 'completed') break;
        if (richMessage && event.block) {
          if (richMessage.block) throw new TypeError('Only one interaction is allowed per reply.');
          richMessage = WorkspaceRichMessageSchema.parse({ ...richMessage, block: event.block });
        }
        operations.push(event);
        const { result } = event;
        if (
          event.name === 'requestProposal' &&
          result &&
          typeof result === 'object' &&
          'transitionId' in result &&
          typeof result.transitionId === 'string'
        )
          progress.candidate = { id: result.transitionId, ready: false };
        break;
      }
      case 'done':
        progress.reason = event.reason;
        return;
    }
    await send(event);
  }

  try {
    await chatWithWorkspace({ ...input, emit: observe });
  } catch (error) {
    const cause = error instanceof InferenceExecutionError ? error.cause : error;
    const deadline =
      cause instanceof Error && 'code' in cause && cause.code === 'managed_run_deadline_exceeded';
    if (input.signal?.aborted || !(progress.candidate?.ready || (progress.candidate && deadline)))
      throw error;
    // The proposal already exists. A failed text-only follow-up must never
    // create another candidate or discard the receipt for the original.
    const notice = deadline
      ? 'The proposal was generated. The follow-up reply timed out.'
      : 'The proposal was generated. The follow-up reply could not be completed.';
    content = content.trim() ? content.trim() + '\n\n' + notice : notice;
    progress.reason = input.context.richMessages ? 'awaiting_confirmation' : 'completed';
  }
  const { reason, candidate } = progress;
  if (input.signal?.aborted || reason === 'cancelled') return;
  if (!reason) throw new Error('Assistant stream ended before completion.');
  if (candidate?.ready && !content.trim())
    content = 'The proposal was generated. The assistant returned no explanation.';
  if (input.context.richMessages && !content.trim() && reason !== 'step_limit') {
    throw new Error('The assistant returned an empty reply. Try again.');
  }

  await input.authorize('read');
  if (input.signal?.aborted) return;
  const turn = content.trim()
    ? await insertTurn(input.db, {
        projectId,
        conversationId,
        role: 'assistant',
        content,
        rings: {
          workspace_assistant: {
            schema: 't3x.application/workspace-assistant-transcript/v1',
            requestId: input.requestId,
            operations,
            delivery: 'provider_response',
            ...(richMessage ? { richMessage } : {}),
          },
        },
      })
    : null;
  await send({
    type: 'done',
    turnHash: turn?.turnHash,
    ...(richMessage ? { richMessage } : {}),
    content,
    reason,
  });
}
