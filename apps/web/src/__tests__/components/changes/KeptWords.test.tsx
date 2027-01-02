// @vitest-environment jsdom
import '@testing-library/jest-dom';
import type { KeptWords } from '@t3x-dev/api-client';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { RemoveWords, KeptWords as Words } from '@/components/changes/KeptWords';
import { ReportedSource } from '@/components/changes/ReportedSource';

const removeCommittedWords = vi.hoisted(() => vi.fn());
vi.mock('@/infrastructure/commits', () => ({ removeCommittedWords }));
vi.mock('@/hooks/accounts/useActorLabel', () => ({ useActorLabel: () => () => '@dana' }));

afterEach(() => {
  cleanup();
  removeCommittedWords.mockReset();
});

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

it('says who removed the words', () => {
  render(
    <Words
      projectId="p"
      action={{
        words: 'removed',
        wordsRemoval: { actorId: 'user:dana', removedAt: '2027-01-02T00:00:00.000Z' },
      }}
    />
  );
  expect(screen.getByText(/Words removed by @dana/)).toBeVisible();
});

const button = (wordsRemovable = true, onRemoved = vi.fn()) => {
  render(
    <RemoveWords
      projectId="p"
      commit="sha256:a"
      action={{ actionId: 'a1', wordsRemovable }}
      onRemoved={onRemoved}
    />
  );
  return onRemoved;
};
const confirm = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Remove words' }));
  expect(screen.getByText('Remove these words?')).toBeVisible();
  expect(removeCommittedWords).not.toHaveBeenCalled();
  fireEvent.click(screen.getAllByRole('button', { name: 'Remove words' }).at(-1)!);
};

it('offers no removal to a person who may not', () => {
  button(false);
  expect(screen.queryByRole('button')).toBeNull();
});

it('asks before it removes the words', async () => {
  removeCommittedWords.mockResolvedValue(undefined);
  const onRemoved = button();
  confirm();
  await waitFor(() => expect(onRemoved).toHaveBeenCalledOnce());
  expect(removeCommittedWords).toHaveBeenCalledWith('p', 'sha256:a', 'a1');
});

it('says when the words could not be removed', async () => {
  removeCommittedWords.mockRejectedValue(new Error('offline'));
  const onRemoved = button();
  confirm();
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(onRemoved).not.toHaveBeenCalled();
});
