import type { LLMPrompt, LLMProvider } from '@t3x-dev/core';
import { executeMeteredInference } from '../../inference';
import type {
  AssistantModelBinding,
  AssistantModelInput,
  AssistantModelResponse,
} from '../contracts';
import { assistantProviderCapabilities } from '../policy';
import { invokeWorkspaceGenerationModel } from './generation-model';

type ToolDefinitions = Parameters<NonNullable<LLMProvider['generateWithTools']>>[1];

export function canCallTools(binding: AssistantModelBinding) {
  return binding.generationModel
    ? binding.generationModel.capabilities.includes('tool_use')
    : assistantProviderCapabilities(binding.provider).tools;
}

// A single metered inference. Only definitions travel to the provider.
// The turn controller owns tool execution, continuation and terminal events.
export async function invokeAssistantModel(
  input: AssistantModelInput,
  step: {
    runId: string;
    attemptIndex: number;
    prompt: LLMPrompt;
    maxOutputTokens: number;
    tools?: ToolDefinitions;
    streamPlainText: boolean;
    emitText: (text: string) => Promise<void>;
    emitProvisional: (text: string) => Promise<void>;
    onWebSearch?: (search: { id: string; status: 'started' | 'completed' }) => Promise<void>;
  }
): Promise<AssistantModelResponse> {
  const { prompt, maxOutputTokens, tools, emitText } = step;
  const options = {
    model: input.model,
    maxTokens: maxOutputTokens,
    reasoningEffort: input.reasoningEffort,
    signal: input.signal,
  };
  const execution = await executeMeteredInference<AssistantModelResponse>({
    runtime: input.inference.runtime,
    input: {
      runId: step.runId,
      attemptIndex: step.attemptIndex,
      feature: 'workspace.assistant.chat',
      requestedModel: input.model,
      scope: input.inference.scope,
    },
    resolvedProvider: input.generationModel?.provider ?? input.provider!.id,
    resolvedModel: input.model,
    invoke: async (attempt) => {
      if (input.generationModel)
        return invokeWorkspaceGenerationModel({
          model: input.generationModel,
          attempt,
          prompt,
          maxOutputTokens,
          tools,
          signal: input.signal,
          emitText,
        });
      input.signal?.throwIfAborted();
      const { provider } = input;
      if (tools) {
        if (!provider.generateWithTools) throw new TypeError('Tool calling is unavailable');
        const result = await provider.generateWithTools(prompt, tools, {
          ...options,
          onText: step.emitProvisional,
          ...(step.onWebSearch ? { webSearch: { onSearch: step.onWebSearch } } : {}),
        });
        return { value: result, usage: result.usage };
      }
      if (step.streamPlainText && provider.streamFromPrompt) {
        let usage: AssistantModelResponse['usage'] | undefined;
        for await (const event of provider.streamFromPrompt(prompt, options, input.signal)) {
          input.signal?.throwIfAborted();
          if (event.type === 'text' && event.text) await emitText(event.text);
          if (event.type === 'done') {
            usage = event.usage;
            break;
          }
        }
        input.signal?.throwIfAborted();
        if (!usage) throw new Error('Assistant stream ended before completion.');
        return { value: { tool_calls: [], stop_reason: 'end_turn', usage }, usage };
      }
      const result = provider.generateFromPrompt
        ? await provider.generateFromPrompt(prompt, options)
        : await provider.generate(JSON.stringify(prompt), {
            maxTokens: maxOutputTokens,
            signal: input.signal,
          });
      return {
        value: {
          tool_calls: [],
          stop_reason: 'end_turn',
          usage: result.usage,
          _rawAssistantContent: [{ type: 'text', text: result.text }],
        },
        usage: result.usage,
      };
    },
  });
  return execution.value;
}
