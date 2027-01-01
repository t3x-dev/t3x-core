// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { StateOriginalLine } from '@/components/project/StateOriginalLine';
import { clearQueryCache } from '@/hooks/shared/useQuery';

const mocks = vi.hoisted(() => ({ read: vi.fn(), send: vi.fn(), push: vi.fn() }));
vi.mock('@/queries/projectOriginal', () => ({
  fetchProjectOriginal: mocks.read,
  sendToOriginal: mocks.send,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push }),
  usePathname: () => '/ben/my-trip',
  useSearchParams: () => new URLSearchParams(),
}));

const original = { name: 'mira/trip', changes: 1, pull_request: null, up_to_date: false };
const review = {
  nodes: [],
  changes: [
    {
      id: 'c1',
      node: 'trip',
      path: '/hotel',
      kind: 'updated',
      from: 'source',
      conflict: false,
      source: 'Near the river',
      target: 'Near Gion',
    },
  ],
};
const line = () => render(<StateOriginalLine projectId="p1" head="h1" />);
beforeEach(() => {
  clearQueryCache();
  vi.resetAllMocks();
});

it('shows what goes to the original, and sends it only after a press', async () => {
  mocks.read.mockImplementation(async (_id, changes) => ({
    ...original,
    ...(changes && { review }),
  }));
  mocks.send
    .mockRejectedValueOnce(new Error('Connection lost'))
    .mockResolvedValue({ name: 'mira/trip', number: 7 });
  line();
  fireEvent.click(await screen.findByRole('button', { name: 'Send as pull request' }));
  expect(await screen.findByText('Near the river')).toBeVisible();
  expect(screen.getByText(/Everyone can read them there/)).toBeVisible();
  const send = screen.getByRole('button', { name: 'Send pull request' });
  expect(send).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'A quieter hotel' } });
  expect(mocks.send).not.toHaveBeenCalled();
  fireEvent.click(send);
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(screen.getByLabelText('Title')).toHaveValue('A quieter hotel');
  fireEvent.click(send);
  await waitFor(() => expect(mocks.push).toHaveBeenCalledTimes(1));
  expect(mocks.push.mock.calls[0]![0]).toContain('/mira/trip/pull-requests?pr=7');
});

it('leads to the open pull request, and adds what it does not have yet', async () => {
  mocks.read.mockResolvedValue({ ...original, pull_request: 7, up_to_date: true });
  const sent = line();
  expect(await screen.findByRole('link', { name: 'Open pull request #7' })).toHaveAttribute(
    'href',
    expect.stringContaining('/mira/trip/pull-requests?pr=7')
  );
  sent.unmount();
  clearQueryCache();
  mocks.read.mockResolvedValue({ ...original, pull_request: 7 });
  line();
  expect(await screen.findByRole('button', { name: 'Add to pull request #7' })).toBeVisible();
});

it('says nothing without changes, or when the original takes none', async () => {
  for (const answer of [null, { ...original, changes: 0 }]) {
    clearQueryCache();
    mocks.read.mockClear();
    mocks.read.mockResolvedValue(answer);
    const shown = line();
    await waitFor(() => expect(mocks.read).toHaveBeenCalled());
    expect(shown.container).toBeEmptyDOMElement();
    shown.unmount();
  }
});
