import { LLMProviderError } from '@t3x-dev/core';
import { InferenceExecutionError } from './inference';

const PROVIDER_NAMES: Record<string, string> = {
  anthropic: 'Anthropic',
  claude: 'Anthropic',
  gemini: 'Google AI',
  google: 'Google AI',
  'google-ai': 'Google AI',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
};

export interface ProviderFailure {
  message: string;
  /** Safe to log. The provider's response body may repeat request data or part of a key. */
  log: { provider: string; status?: number; code: string };
}

/**
 * Explain a failed model request in terms of what the person can do next.
 * Returns undefined for errors that are not provider request failures, such as
 * an invalid generated draft, so their own message stays in place.
 */
export function describeProviderFailure(error: unknown): ProviderFailure | undefined {
  let cause = error;
  while (cause instanceof InferenceExecutionError) cause = cause.cause;
  if (!(cause instanceof LLMProviderError)) return;
  const { code, message: raw, providerId, statusCode: status } = cause;
  if (status === undefined && code !== 'NETWORK_ERROR') return;
  // Providers also report an unusable reply as a network error without a status.
  if (status === undefined && !/request failed|request timeout|timed out|stream failed/i.test(raw))
    return;
  const name = PROVIDER_NAMES[providerId] ?? 'the AI provider';
  return {
    message: sentence(failureMessage(name, status, raw)),
    log: { provider: providerId, ...(status === undefined ? {} : { status }), code },
  };
}

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function failureMessage(name: string, status: number | undefined, raw: string): string {
  if (status === undefined)
    return /time(?:d )?out/i.test(raw)
      ? `${name} took too long to answer. Try again.`
      : /stream failed/i.test(raw)
        ? `${name} stopped in the middle of its answer. Try again or choose another model.`
        : `${name} could not be reached. Check the network connection and try again.`;
  if (status === 402 || /insufficient_quota|credit balance is too low/i.test(raw))
    return `The account for ${name} has no credit left. Add credit with the provider or choose another model.`;
  if (status === 401)
    return `${name} did not accept the API key. Update the key for this provider or choose another model.`;
  if (status === 403)
    return `The API key does not have access to this model. Choose another model or check the key's permissions.`;
  if (status === 404) return `${name} does not offer this model. Choose another model.`;
  if (status === 429)
    return `${name} is limiting requests right now. Wait a moment and try again, or choose another model.`;
  if (status === 413 || /context_length_exceeded|prompt is too long/i.test(raw))
    return 'This request is too long for the selected model. Shorten it or choose another model.';
  if (status >= 500)
    return `${name} is temporarily unavailable. Try again shortly or choose another model.`;
  return `${name} could not process this request. Try again or choose another model.`;
}
