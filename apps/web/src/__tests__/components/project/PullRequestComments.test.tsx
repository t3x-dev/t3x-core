// @vitest-environment jsdom

import '@testing-library/jest-dom';
import type { PullRequestComment } from '@t3x-dev/api-client';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ChangeComments, PullRequestComments } from '@/components/project/PullRequestComments';

const comment = (id: string, more: Partial<PullRequestComment> = {}): PullRequestComment => ({
  id,
  pull_request_number: 3,
  body: `Words of ${id}`,
  author_id: 'user:kim',
  created_at: '2026-12-31T10:00:00.000Z',
  about: null,
  resolved: null,
  answered: null,
  ...more,
});
const about = (change_id: string) => ({
  change_id,
  node: 'trip/hotel',
  path: '/price',
  value: 95,
  commit: 'sha256:1',
});

it('sends a comment, and keeps the words when that fails', async () => {
  const send = vi
    .fn()
    .mockRejectedValueOnce(new Error('Connection lost'))
    .mockResolvedValue(undefined);
  render(<PullRequestComments projectId="p" comments={[]} actions={{ send, resolve: vi.fn() }} />);
  const box = screen.getByRole('textbox', { name: 'Add a comment' });
  const button = screen.getByRole('button', { name: 'Comment' });
  expect(button).toBeDisabled();
  fireEvent.change(box, { target: { value: 'Why now?' } });
  fireEvent.click(button);
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(box).toHaveValue('Why now?');
  fireEvent.click(button);
  await waitFor(() => expect(box).toHaveValue(''));
  expect(send).toHaveBeenLastCalledWith('Why now?');
});

it('names the change, and resolves or opens a comment again', async () => {
  const resolve = vi.fn().mockResolvedValue(undefined);
  render(
    <PullRequestComments
      projectId="p"
      comments={[
        comment('a', { about: about('one') }),
        comment('b', { resolved: { by: 'user:sam', at: '2026-12-31T11:00:00.000Z' } }),
      ]}
      actions={{ send: vi.fn(), resolve }}
    />
  );
  const [open, done] = screen.getAllByRole('listitem');
  expect(open).toHaveTextContent('Hotel › Price');
  fireEvent.click(within(open).getByRole('button', { name: /^Resolve/ }));
  await waitFor(() => expect(resolve).toHaveBeenCalledWith('a', true));
  expect(done).toHaveTextContent('Resolved by');
  fireEvent.click(within(done).getByRole('button', { name: /^Unresolve/ }));
  await waitFor(() => expect(resolve).toHaveBeenCalledWith('b', false));
});

it('shows only words to a person who cannot edit, and nothing when nobody wrote', () => {
  const { container, rerender } = render(<PullRequestComments projectId="p" comments={[]} />);
  expect(container).toBeEmptyDOMElement();
  rerender(<PullRequestComments projectId="p" comments={[comment('a')]} />);
  expect(screen.getByText('Words of a')).toBeVisible();
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
});

it('keeps the comments of one change with that change', async () => {
  const send = vi.fn().mockResolvedValue(undefined);
  render(
    <ChangeComments
      projectId="p"
      changeId="one"
      name="trip.hotel.price"
      comments={[comment('a', { about: about('one') }), comment('b', { about: about('two') })]}
      actions={{ send, resolve: vi.fn() }}
    />
  );
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Comment on this change: trip.hotel.price' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Too early' } });
  fireEvent.click(screen.getByRole('button', { name: 'Comment' }));
  await waitFor(() => expect(send).toHaveBeenCalledWith('Too early', 'one'));
  expect(
    await screen.findByRole('button', { name: 'Comment on this change: trip.hotel.price' })
  ).toBeVisible();
});

it('shows the commit that answered a comment, also to a person who only reads', () => {
  const commit = `sha256:${'a'.repeat(64)}`;
  render(
    <PullRequestComments
      projectId="p"
      comments={[
        comment('a', { answered: { commit, by: 'user:sam', at: '2026-12-31T11:00:00.000Z' } }),
      ]}
    />
  );
  const row = screen.getByRole('listitem');
  expect(row).toHaveTextContent(/Answered by .+ in commit aaaaaaa/);
  expect(within(row).getByRole('link')).toHaveAttribute(
    'href',
    expect.stringContaining(encodeURIComponent(commit))
  );
});
