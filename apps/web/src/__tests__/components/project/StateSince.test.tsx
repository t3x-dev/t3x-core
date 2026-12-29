// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { StateSince } from '@/components/project/StateSince';
import type { ApiCommit } from '@/types/api';

const mocks = vi.hoisted(() => ({ since: vi.fn(), mark: vi.fn(), commit: vi.fn(), list: vi.fn() }));
vi.mock('@/infrastructure/stateSince', () => ({
  fetchStateSince: mocks.since,
  markStateSeen: mocks.mark,
}));
vi.mock('@/infrastructure/commits', () => ({ fetchCommits: mocks.list }));
vi.mock('@/queries/commitByHash', () => ({ fetchCommitByHash: mocks.commit }));
vi.mock('@/hooks/accounts/useActorLabel', () => ({ useActorName: () => () => '@mia' }));

function commit(hash: string, slots: Record<string, unknown>, parents: string[] = []) {
  return {
    hash,
    project_id: 'p',
    parents,
    content: { trees: [{ key: 'plan', slots, children: [] }], relations: [] },
  } as unknown as ApiCommit;
}
const before = commit('a', { price: 19 });
const head = commit('b', { price: 24 }, ['a']);
const mia = { kind: 'human', id: 'user:mia' };
const reply = (extra = {}) => ({
  person_id: 'user:ana',
  branch: 'main',
  head: 'b',
  last_seen: { digest: 'a', at: new Date().toISOString() },
  commits: [
    { digest: 'b', committed_at: new Date().toISOString(), committed_by: mia, decided_by: mia },
  ],
  complete: true,
  moves: [],
  ...extra,
});
const show = () =>
  render(
    <StateSince projectId="p" branch="main" head={head} commitHref={(digest) => `/c/${digest}`} />
  );

beforeEach(() => {
  vi.resetAllMocks();
  mocks.since.mockResolvedValue(reply());
  mocks.commit.mockResolvedValue(before);
  mocks.mark.mockResolvedValue({});
});

it('shows what others changed until the person says they have seen it', async () => {
  show();
  const list = await screen.findByRole('region', { name: 'Since you were last here' });
  expect(list).toHaveTextContent('1 change');
  expect(list).toHaveTextContent('19');
  expect(list).toHaveTextContent('24');
  expect(screen.getByRole('link', { name: /@mia/ })).toHaveAttribute('href', '/c/b');
  expect(mocks.mark).not.toHaveBeenCalled();

  mocks.mark.mockRejectedValueOnce(new Error('offline'));
  fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save that');
  fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
  await waitFor(() => expect(screen.queryByRole('region')).toBeNull());
  expect(mocks.mark).toHaveBeenLastCalledWith('p', 'main', 'b');
});

it.each([
  ['on the first visit', { last_seen: null, commits: [] }],
  ['after only their own changes', { person_id: 'user:mia' }],
])('stays quiet and remembers this version %s', async (_when, extra) => {
  mocks.since.mockResolvedValue(reply(extra));
  show();
  await waitFor(() => expect(mocks.mark).toHaveBeenCalledWith('p', 'main', 'b'));
  expect(screen.queryByRole('region')).toBeNull();
});

it('stays quiet when nothing is new or the list cannot load', async () => {
  mocks.since.mockResolvedValueOnce(reply({ last_seen: { digest: 'b', at: '' }, commits: [] }));
  const first = show();
  await waitFor(() => expect(mocks.since).toHaveBeenCalledTimes(1));
  first.unmount();
  mocks.since.mockRejectedValueOnce(new Error('offline'));
  show();
  await waitFor(() => expect(mocks.since).toHaveBeenCalledTimes(2));
  expect(mocks.mark).not.toHaveBeenCalled();
  expect(screen.queryByRole('region')).toBeNull();
});
