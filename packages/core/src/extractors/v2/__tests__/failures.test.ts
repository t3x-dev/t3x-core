import { describe, expect, it } from 'vitest';
import { EXTRACTION_FAILURE_CODES, getRetryStrategy } from '../failures';

describe('extractors/v2 failures', () => {
  it('exposes the canonical failure taxonomy', () => {
    expect(EXTRACTION_FAILURE_CODES).toEqual([
      'transport',
      'refusal',
      'draft_parse',
      'draft_schema',
      'provenance',
      'compile',
      'executable_structure',
      'domain_schema',
      'unverifiable_quote',
    ]);
  });

  it('returns a deterministic retry strategy per failure code', () => {
    expect(getRetryStrategy('transport')).toEqual({
      retryable: true,
      strategy: 'backoff',
      maxAttempts: 3,
    });
    expect(getRetryStrategy('draft_schema')).toEqual({
      retryable: true,
      strategy: 'targeted_reask',
      maxAttempts: 2,
    });
    expect(getRetryStrategy('compile')).toEqual({
      retryable: false,
      strategy: 'none',
      maxAttempts: 0,
    });
  });
});
