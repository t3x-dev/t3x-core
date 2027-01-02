// @vitest-environment jsdom
import '@testing-library/jest-dom';
import type { KeptWords } from '@t3x-dev/api-client';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { ReportedSource } from '@/components/changes/ReportedSource';

afterEach(cleanup);

const show = (words?: KeptWords, quote: string | undefined = 'At most 4,500') =>
  render(
    <ReportedSource
      action={{ channel: 'mcp', words }}
      projectId="p"
      source={quote ? { quote } : undefined}
    />
  );

it.each([
  ['same', 'Same words as in the commit'],
  ['changed', 'Changed after the commit'],
  ['missing', 'Words missing'],
] as const)('says when the words are %s', (words, text) => {
  show(words);
  expect(screen.getByText(text)).toBeVisible();
  expect(screen.getByText('At most 4,500')).toBeVisible();
});

it('says nothing about a commit without kept words', () => {
  show();
  expect(screen.queryByText(/commit|missing/)).toBeNull();
});

it('does not call missing words a missing source', () => {
  show('missing', '');
  expect(screen.getByText('Words missing')).toBeVisible();
  expect(screen.queryByText('No source given.')).toBeNull();
});
