// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DraftStory } from '@/components/changes/DraftStory';

const read = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ usePathname: () => '/team/trip/reviews/7' }));
vi.mock('@/queries/commitByHash', () => ({ fetchCommitByHash: read }));
vi.mock('@/hooks/accounts/useActorLabel', () => ({
  usePerson: () => ({}),
  useActorName: () => () => '@dana',
  useAppNames: () => [],
}));
vi.mock('@/hooks/workspaces/useWorkspaceCommitChanges', () => ({
  useWorkspaceCommitChanges: () => ({ loading: false }),
}));

const commit = (hash: string, food: number, parents: string[] = []) => ({
  hash,
  parents,
  project_id: 'p',
  branch: 'main',
  message: `Food is ${food}`,
  committed_at: '2026-12-28T01:00:00.000Z',
  author: { type: 'human', id: 'user:dana' },
  content: { trees: [{ key: 'budget', slots: { food }, children: [] }], relations: [] },
});
const base = { projectId: 'p', branch: 'main', head: 'sha256:draftbase', newTab: true };

beforeEach(() => read.mockReset());
afterEach(cleanup);

it('names the commit that gave the value the draft would replace', async () => {
  const commits = [commit('sha256:draftbase', 560, ['sha256:first']), commit('sha256:first', 500)];
  read.mockImplementation(async (hash: string) => commits.find((item) => item.hash === hash));
  render(<DraftStory base={base} path="budget/food" words={{ author: 'Edited by Claude' }} />);
  const main = await screen.findByRole('region', { name: 'On main' });
  const link = within(main).getByRole('link', { name: 'Food is 560' });
  // Beside the chat, a link must not replace the Workspace.
  expect(link).toHaveAttribute('target', '_blank');
  expect(screen.getByText('Edited by Claude')).toBeVisible();
  expect(screen.getByText('budget/food')).toBeVisible();
});

it('does not look for an earlier value of something new', () => {
  render(<DraftStory added base={base} path="budget/taxi" />);
  expect(screen.getByRole('region', { name: 'On main' })).toHaveTextContent('Not there yet');
  expect(read).not.toHaveBeenCalled();
});

it('offers to read again when the branch could not be read', async () => {
  read.mockRejectedValueOnce(new Error('offline'));
  render(<DraftStory base={{ ...base, head: 'sha256:retry' }} path="budget/food" />);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not read where this comes from'
  );
  read.mockResolvedValue(commit('sha256:retry', 560));
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('link', { name: 'Food is 560' })).toBeVisible();
});

it('copies the path on the line that shows it', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  render(<DraftStory added base={base} path="budget/taxi" />);
  fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
  expect(await screen.findByText('Path copied')).toBeVisible();
  expect(writeText).toHaveBeenCalledWith('budget/taxi');
  vi.unstubAllGlobals();
});
