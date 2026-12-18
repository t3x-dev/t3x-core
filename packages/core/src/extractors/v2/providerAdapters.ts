import type { LLMProviderError } from '../../llm/types';
import { createExtractionFailure } from './failures';
import { normalizeExtractionText } from './normalization';

export type OpenAIChatContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface OpenAIChatMessage {
  role: string;
  content: string | OpenAIChatContentPart[];
}

export interface OpenAIChatCompletionBodyInput {
  model: string;
  temperature: number;
  maxTokens: number;
  messages: OpenAIChatMessage[];
  stop?: string[];
  response_format?: Record<string, unknown>;
  reasoningEffort?: 'low' | 'medium' | 'high';
}

function isAstra(model: string): boolean {
  return /^gpt-6\.3-astra(?:-|$)/.test(model);
}

function usesOpenAICompletionTokenField(model: string): boolean {
  return isAstra(model) || /^gpt-5(\.|-|$)/.test(model);
}

export function supportsOpenAIReasoningEffort(model: string): boolean {
  return isAstra(model) || /^(gpt-5|o[134])/.test(model);
}

// Use a supported fixed effort for interactive Astra requests, including
// structured generation without an explicit chat preference.
export function openAIReasoningEffort(
  model: string,
  effort?: OpenAIChatCompletionBodyInput['reasoningEffort']
) {
  if (isAstra(model)) return effort ?? 'low';
  return supportsOpenAIReasoningEffort(model) ? effort : undefined;
}

export function buildOpenAIChatCompletionBody(
  input: OpenAIChatCompletionBodyInput
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: input.model,
    temperature: input.temperature,
    messages: input.messages,
  };

  if (usesOpenAICompletionTokenField(input.model)) {
    body.max_completion_tokens = input.maxTokens;
  } else {
    body.max_tokens = input.maxTokens;
  }

  const reasoning = openAIReasoningEffort(input.model, input.reasoningEffort);
  if (reasoning) {
    body.reasoning_effort = reasoning;
    delete body.temperature;
  }

  if (input.stop) {
    body.stop = input.stop;
  }
  if (input.response_format) {
    body.response_format = input.response_format;
  }

  return body;
}

export function normalizeProviderDraftText(rawText: string): string {
  return normalizeExtractionText(rawText);
}

export function mapProviderErrorToExtractionFailure(
  provider: string,
  error: LLMProviderError | Error
) {
  const statusCode = error instanceof Error && 'statusCode' in error ? error.statusCode : undefined;
  const providerCode = error instanceof Error && 'code' in error ? error.code : undefined;
  const providerDetails =
    error instanceof Error &&
    'details' in error &&
    error.details &&
    typeof error.details === 'object'
      ? (error.details as Record<string, unknown>)
      : {};

  if (providerCode === 'JSON_PARSE') {
    return createExtractionFailure('draft_parse', error.message, {
      provider,
      cause: error,
      details: {
        statusCode,
        providerCode,
        ...providerDetails,
      },
    });
  }

  if (providerCode === 'SCHEMA_MISMATCH') {
    return createExtractionFailure('draft_schema', error.message, {
      provider,
      cause: error,
      details: {
        statusCode,
        providerCode,
        ...providerDetails,
      },
    });
  }

  if (providerCode === 'REFUSAL') {
    return createExtractionFailure('refusal', error.message, {
      provider,
      cause: error,
      details: {
        statusCode,
        providerCode,
        ...providerDetails,
      },
    });
  }

  return createExtractionFailure('transport', error.message, {
    provider,
    cause: error,
    details: {
      statusCode,
      providerCode,
      ...providerDetails,
    },
  });
}
