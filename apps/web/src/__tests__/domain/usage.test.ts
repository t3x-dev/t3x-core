import { expect, it } from 'vitest';
import { formatBytes, tokensPerDay } from '@/domain/usage';

it.each([
  [0, '0 bytes'],
  [999, '999 bytes'],
  [1_000, '1 KB'],
  [14_400_000, '14.4 MB'],
  [999_600_000, '1 GB'],
  [212_400_000, '212 MB'],
])('writes %i bytes as %s', (bytes, text) => expect(formatBytes(bytes)).toBe(text));

it('gives every UTC day a total, oldest first', () => {
  const row = (period: string, tokens: number) => ({
    period,
    input_tokens: tokens,
    output_tokens: 1,
  });
  expect(
    tokensPerDay(
      [row('2026-12-26T00:00:00Z', 4), row('2026-12-28T00:00:00Z', 9)],
      3,
      Date.parse('2026-12-28T00:30:00Z')
    )
  ).toEqual([5, 0, 10]);
});
