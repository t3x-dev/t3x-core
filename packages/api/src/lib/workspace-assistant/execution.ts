import { createHash } from 'node:crypto';
import { WorkspaceClarificationSchema } from '@t3x-dev/api-client';
import { type LLMPrompt, promptTextLength } from '@t3x-dev/core';
import { canCallTools, invokeAssistantModel } from './adapters/provider-tools';
import type { AssistantCapabilities } from './capabilities';
import type { AssistantEvent, AssistantModelInput, AssistantToolCall } from './contracts';
import {
  type Explanation,
  explanationInstructions,
  invalidDefinitionFeedback,
  planToolBatch,
} from './tool-policy';

type TurnInput = AssistantModelInput & {
  prompt: LLMPrompt;
  capabilities: AssistantCapabilities;
  operationNamespace: string;
  assertCurrent: () => Promise<void>;
  authorizeContinuation?: () => Promise<void>;
  emit: (event: AssistantEvent) => Promise<void>;
  maxSteps?: number;
  proposalCard?: boolean;
};

type StopReason = Extract<AssistantEvent, { type: 'done' }>['reason'];

// Candidate values are for the model continuation. Chat receives a pointer
// and reads its diff through the authorized preview.
function operationReceipt(name: string, result: unknown) {
  if (
    name === 'requestProposal' &&
    result &&
    typeof result === 'object' &&
    'generatedEdits' in result
  ) {
    const { generatedEdits: _edits, ...summary } = result;
    return summary;
  }
  return result;
}

function afterTool(
  call: AssistantToolCall,
  result: unknown
):
  | { kind: 'read' }
  | { kind: 'finish'; reason: StopReason; text?: string }
  | { kind: 'explain'; what: Explanation }
  | { kind: 'candidate'; transitionId: string } {
  switch (call.name) {
    case 'presentWorkspace':
      if (
        !result ||
        typeof result !== 'object' ||
        !('message' in result) ||
        typeof result.message !== 'string'
      )
        throw new TypeError('Invalid display result');
      return { kind: 'finish', reason: 'completed', text: result.message };
    case 'askClarification':
      return {
        kind: 'finish',
        reason: 'awaiting_answer',
        text: WorkspaceClarificationSchema.parse(call.input).question,
      };
    case 'applyUserEdit':
      return { kind: 'finish', reason: 'completed' };
    case 'showSchemaChangeCard':
      return { kind: 'explain', what: 'settings' };
    case 'requestProposal':
      if (!result || typeof result !== 'object' || !('kind' in result)) break;
      if ('status' in result) {
        if (
          (result.status === 'blocked' ||
            (result.kind === 'content' && result.status === 'no_change')) &&
          'message' in result &&
          typeof result.message === 'string'
        )
          return { kind: 'finish', reason: 'completed', text: result.message };
        if (
          result.kind === 'content' &&
          result.status === 'candidate' &&
          'transitionId' in result &&
          typeof result.transitionId === 'string' &&
          result.transitionId
        )
          return { kind: 'candidate', transitionId: result.transitionId };
      }
      if (result.kind === 'schema') return { kind: 'explain', what: 'schema' };
  }
  return { kind: 'read' };
}

function toolResult(call: AssistantToolCall, value: unknown) {
  return { type: 'tool_result', tool_use_id: call.id, content: JSON.stringify(value) };
}

// The model chooses an intent. Only this bounded turn owns dispatch and
// decides whether the next inference may still call tools.
export async function runAssistantTurn(input: TurnInput) {
  const { capabilities, emit, signal } = input;
  const tools = canCallTools(input) ? Object.values(capabilities).map((c) => c.definition) : [];
  await emit({
    type: 'capabilities',
    tools: !!tools.length,
    proposal: !!tools.length && !!capabilities.requestProposal,
  });
  const prompt = structuredClone(input.prompt);
  const maxSteps = Math.min(8, Math.max(1, input.maxSteps ?? 5));
  const seen = new Set<string>();
  let dispatched = 0;
  let corrected = false;
  let explanation: Explanation | undefined;
  const emitText = (content: string) => emit({ type: 'text', content });
  async function finish(reason: StopReason, text?: string) {
    if (text) await emitText(text);
    await emit({ type: 'done', reason });
  }
  // Legacy proposals have one separately metered, text-only follow-up, even
  // if the candidate was the final permitted tool step.
  for (let step = 0; step < maxSteps || explanation === 'proposal'; step++) {
    if (signal?.aborted) return finish('cancelled');
    await (explanation && input.authorizeContinuation
      ? input.authorizeContinuation()
      : input.assertCurrent());
    if (signal?.aborted) return finish('cancelled');
    if (promptTextLength(prompt) > 128_000)
      throw new TypeError('Assistant continuation exceeds context budget');
    const proposalReply = explanation === 'proposal';
    const allowTools = !explanation && !!tools.length;
    const response = await invokeAssistantModel(input, {
      runId: proposalReply ? input.inference.runId + ':proposal-reply' : input.inference.runId,
      attemptIndex: proposalReply ? 0 : step,
      prompt,
      maxOutputTokens: proposalReply ? 128 : 4096,
      tools: allowTools ? tools : undefined,
      streamPlainText: !allowTools && !explanation,
      emitText,
    });
    if (signal?.aborted) return finish('cancelled');
    const calls = response.tool_calls;
    const blocks = response._rawAssistantContent ?? [];
    if (!calls.length) {
      // A tool-bearing response can include a premature success claim. Only
      // render free text on a response without tool requests.
      for (const block of blocks)
        if (block.type === 'text' && typeof block.text === 'string') await emitText(block.text);
      return finish(explanation === 'settings' ? 'awaiting_confirmation' : 'completed');
    }
    if (!allowTools) throw new TypeError('Invalid Assistant tool response');
    const plan = planToolBatch(calls, capabilities, seen, corrected);
    for (const call of calls) seen.add(call.id);
    prompt.messages.push({
      role: 'assistant',
      content: blocks.length
        ? blocks
        : calls.map((call) => ({
            type: 'tool_use',
            id: call.id,
            name: call.name,
            input: call.input,
          })),
    });
    if (plan.kind === 'correct') {
      corrected = true;
      prompt.messages.push({
        role: 'user',
        content: calls.map((call) => toolResult(call, plan.feedback)),
      });
      continue;
    }
    const results = [];
    for (const { call, capability } of plan.batch) {
      if (signal?.aborted) return finish('cancelled');
      // Provider call IDs never become application operation identities.
      const operationId =
        'assistant:' +
        createHash('sha256')
          .update(input.operationNamespace + ':' + dispatched++)
          .digest('hex');
      await emit({ type: 'operation', name: call.name, operationId, status: 'started' });
      if (signal?.aborted) return finish('cancelled');
      let result: unknown;
      try {
        result = await capability.execute(call.input, operationId);
      } catch (failure) {
        const feedback = invalidDefinitionFeedback(call.name, failure, corrected);
        corrected = true;
        await emit({
          type: 'operation',
          name: call.name,
          operationId,
          status: 'completed',
          result: feedback,
        });
        results.push(toolResult(call, feedback));
        continue;
      }
      await emit({
        type: 'operation',
        name: call.name,
        operationId,
        status: 'completed',
        result: operationReceipt(call.name, result),
      });
      const next = afterTool(call, result);
      if (next.kind === 'finish') return finish(next.reason, next.text);
      if (next.kind === 'candidate') {
        await emit({ type: 'proposal_ready', transitionId: next.transitionId });
        if (input.proposalCard) return finish('awaiting_confirmation', 'Proposed draft changes.');
        explanation = 'proposal';
      } else if (next.kind === 'explain') explanation = next.what;
      results.push(toolResult(call, result));
    }
    prompt.messages.push({ role: 'user', content: results });
    if (explanation)
      prompt.system = (prompt.system ?? '') + '\n' + explanationInstructions[explanation];
  }
  return finish('step_limit');
}
