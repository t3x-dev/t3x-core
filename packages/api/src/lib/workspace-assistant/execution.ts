import { createHash } from 'node:crypto';
import { type LLMPrompt, promptTextLength } from '@t3x-dev/core';
import { canCallTools, invokeAssistantModel } from './adapters/provider-tools';
import type {
  AssistantCapabilities,
  AssistantEvent,
  AssistantModelInput,
  AssistantToolCall,
} from './contracts';
import { MAX_MISTAKES, makeRoom, mistakeFeedback } from './mistakes';
import { afterTool, type Explanation, explanationInstructions, planToolBatch } from './tool-policy';

type TurnInput = AssistantModelInput & {
  prompt: LLMPrompt;
  capabilities: AssistantCapabilities;
  operationNamespace: string;
  assertCurrent: () => Promise<void>;
  authorizeContinuation?: () => Promise<void>;
  emit: (event: AssistantEvent) => Promise<void>;
  maxSteps?: number;
  richMessages?: boolean;
  webSearch?: boolean;
};

const PROMPT_CHARS = 128_000;

type StopReason = Extract<AssistantEvent, { type: 'done' }>['reason'];

// Candidate values are for the model continuation. Chat receives a pointer
// and reads its diff through the authorized preview.
function operationReceipt(name: string, result: unknown) {
  if (
    name === 'requestProposal' &&
    result &&
    typeof result === 'object' &&
    ('generatedEdits' in result || 'previousEdits' in result)
  ) {
    const {
      generatedEdits: _edits,
      previousEdits: _previous,
      ...summary
    } = result as Record<string, unknown>;
    return summary;
  }
  return result;
}

const writes = (input: unknown) => !!input && typeof input === 'object' && 'edits' in input;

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
  const maxSteps = Math.min(8, Math.max(1, input.maxSteps ?? 8));
  const seen = new Set<string>();
  let dispatched = 0;
  let mistakes = 0;
  let explanation: Explanation | undefined;
  let textOnly = false;
  const emitText = (content: string) => emit({ type: 'text', content });
  // Until the response is complete it may still turn into a tool request.
  const emitProvisional = async (content: string) => {
    if (!signal?.aborted) await emit({ type: 'text', content, provisional: true });
  };
  const operationIdFor = (key: string | number) =>
    'assistant:' +
    createHash('sha256')
      .update(input.operationNamespace + ':' + key)
      .digest('hex');
  // The provider runs the search. This only shows that it is happening.
  const searches = new Map<string, string>();
  const onWebSearch = async (search: { id: string; status: 'started' | 'completed' }) => {
    if (signal?.aborted) return;
    const known = searches.get(search.id);
    if (search.status === 'completed' && !known) return;
    const operationId = known ?? operationIdFor('web:' + searches.size);
    searches.set(search.id, operationId);
    await emit({ type: 'operation', name: 'searchWeb', operationId, status: search.status });
  };
  function explain(what: Explanation) {
    explanation = what;
    // At the end, so that providers can reuse everything they have read before it.
    prompt.messages.push({ role: 'user', content: explanationInstructions[what] });
  }
  // The last step runs no tools, so work that runs long still ends with an answer.
  const endStep = (step: number) => {
    if (!explanation && (mistakes > MAX_MISTAKES || (maxSteps > 1 && step === maxSteps - 2)))
      explain('stopped');
  };
  async function finish(reason: StopReason, text?: string) {
    if (text) await emitText(text);
    await emit({ type: 'done', reason });
  }
  // A proposal has one separately metered, text-only follow-up, even
  // if the candidate was the final permitted tool step.
  for (let step = 0; step < maxSteps || explanation === 'proposal' || textOnly; step++) {
    if (signal?.aborted) return finish('cancelled');
    await (explanation && input.authorizeContinuation
      ? input.authorizeContinuation()
      : input.assertCurrent());
    if (signal?.aborted) return finish('cancelled');
    makeRoom(prompt, PROMPT_CHARS);
    if (promptTextLength(prompt) > PROMPT_CHARS)
      throw new TypeError('Assistant continuation exceeds context budget');
    const proposalReply = explanation === 'proposal';
    const allowTools = !explanation && !!tools.length;
    // The reply is short. Reasoning counts against its limit, so a high effort could use it all.
    const model = proposalReply ? { ...input, reasoningEffort: 'low' as const } : input;
    const response = await invokeAssistantModel(model, {
      runId: proposalReply ? input.inference.runId + ':proposal-reply' : input.inference.runId,
      attemptIndex: proposalReply ? Number(textOnly) : step,
      prompt,
      maxOutputTokens: proposalReply ? 512 : 4096,
      // An explanation keeps the tools it may not use: without them it would be read anew.
      tools: tools.length && !textOnly ? tools : undefined,
      streamPlainText: !tools.length || textOnly,
      emitText,
      emitProvisional,
      onWebSearch: allowTools && input.webSearch ? onWebSearch : undefined,
    });
    if (signal?.aborted) return finish('cancelled');
    const calls = response.tool_calls;
    const blocks = response._rawAssistantContent ?? [];
    if (!calls.length) {
      // A tool-bearing response can include a premature success claim. Only
      // render free text on a response without tool requests.
      if (response.text?.trim()) await emitText(response.text);
      else
        for (const block of blocks)
          if (block.type === 'text' && typeof block.text === 'string') await emitText(block.text);
      const awaiting =
        explanation === 'settings' || (explanation === 'proposal' && input.richMessages);
      return finish(awaiting ? 'awaiting_confirmation' : 'completed');
    }
    if (!allowTools) {
      if (!tools.length || textOnly) throw new TypeError('Invalid Assistant tool response');
      // Nothing it asked for runs. It answers again without tools.
      textOnly = true;
      continue;
    }
    const plan = planToolBatch(calls, capabilities, seen);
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
      mistakes += 1;
      prompt.messages.push({
        role: 'user',
        content: calls.map((call) => toolResult(call, plan.feedback)),
      });
      endStep(step);
      continue;
    }
    const results = [];
    let next: Explanation | undefined;
    for (const planned of plan.batch) {
      const { call, capability, role } = planned;
      if (signal?.aborted) return finish('cancelled');
      // Provider call IDs never become application operation identities.
      const operationId = operationIdFor(dispatched++);
      await emit({ type: 'operation', name: call.name, operationId, status: 'started' });
      if (signal?.aborted) return finish('cancelled');
      let result: unknown;
      try {
        result = await capability.execute(call.input, operationId);
      } catch (failure) {
        if (signal?.aborted) return finish('cancelled');
        const feedback = mistakeFeedback(call.name, failure);
        if (!feedback) throw failure;
        // An edit written by a second model already paid for its own attempts.
        // It may be repeated only once.
        mistakes += role === 'proposal' && !writes(call.input) ? 2 : 1;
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
      const outcome = afterTool(planned, result);
      await emit({
        type: 'operation',
        name: call.name,
        operationId,
        status: 'completed',
        // Reads supply model context. Rich transcripts retain progress without
        // copying source excerpts, conversation pages or Draft values.
        ...(input.richMessages && role === 'read'
          ? {}
          : { result: operationReceipt(call.name, result) }),
      });
      if (outcome.kind === 'finish') return finish(outcome.reason, outcome.text);
      if (outcome.kind === 'candidate') {
        await emit({ type: 'proposal_ready', transitionId: outcome.transitionId });
        next = 'proposal';
      } else if (outcome.kind === 'explain') next = outcome.what;
      results.push(toolResult(call, result));
    }
    prompt.messages.push({ role: 'user', content: results });
    if (next) explain(next);
    endStep(step);
  }
  return finish('step_limit');
}
