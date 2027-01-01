import { LLMProviderError } from '@t3x-dev/core';
import { describe, expect, it } from 'vitest';
import { type InferenceAttempt, InferenceExecutionError } from '../lib/inference';
import { describeProviderFailure } from '../lib/provider-failure';

const failed = (status: number | undefined, body: string, provider = 'openai') =>
  new LLMProviderError(provider, status, body);

describe('describeProviderFailure', () => {
  it.each([
    [401, '{"error":"Incorrect API key"}', 'did not accept the API key'],
    [403, '{}', 'does not have access'],
    [404, '{"error":"model_not_found"}', 'does not offer this model'],
    [429, '{"error":{"code":"rate_limit_exceeded"}}', 'limiting requests'],
    [429, '{"error":{"code":"insufficient_quota"}}', 'no credit left'],
    [400, '{"error":"Your credit balance is too low"}', 'no credit left'],
    [400, '{"error":{"code":"context_length_exceeded"}}', 'too long for the selected model'],
    [400, '{"error":"unknown"}', 'could not process this request'],
    [503, '<html>', 'temporarily unavailable'],
    [529, '{"type":"overloaded_error"}', 'temporarily unavailable'],
    [undefined, 'Request timeout after 120000ms', 'took too long'],
    [undefined, 'Request failed: fetch failed', 'could not be reached'],
    [undefined, 'Provider stream failed', 'stopped in the middle of its answer'],
    [402, 'Provider stream failed (insufficient_quota)', 'no credit left'],
  ])('explains %s %s', (status, body, expected) => {
    const failure = describeProviderFailure(failed(status, body));
    expect(failure?.message).toContain(expected);
    expect(failure?.message).not.toMatch(/[{<]|error/);
    expect(JSON.stringify(failure?.log)).not.toContain(body);
  });

  it('reads through the inference wrapper and names unknown providers plainly', () => {
    const wrapped = new InferenceExecutionError(
      failed(500, '{}', 'custom'),
      {} as InferenceAttempt,
      { kind: 'failed' } as never
    );
    expect(describeProviderFailure(wrapped)?.message).toMatch(
      /^The AI provider is temporarily unavailable/
    );
  });

  it('leaves other errors to their own message', () => {
    expect(describeProviderFailure(new Error('401'))).toBeUndefined();
    expect(describeProviderFailure(failed(undefined, 'No content in response'))).toBeUndefined();
    expect(
      describeProviderFailure(new LLMProviderError('openai', undefined, 'x', 'SCHEMA_MISMATCH'))
    ).toBeUndefined();
  });
});
