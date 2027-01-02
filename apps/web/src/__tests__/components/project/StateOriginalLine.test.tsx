// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { StateOriginalLine } from '@/components/project/StateOriginalLine';
import { clearQueryCache } from '@/hooks/shared/useQuery';

const read = vi.hoisted(() => vi.fn());
vi.mock('@/queries/projectOriginal', () => ({
  fetchProjectOriginal: read,
  sendToOriginal: vi.fn(),
}));

const original = {
  name: 'mira/trip',
  changes: 1,
  pull_request: null,
  up_to_date: false,
  head: 'h1',
  base: 'h0',
  branch: 'fix/my-trip',
  branch_exists: false,
};
const line = (branch = 'main') =>
  render(
    <StateOriginalLine projectId="p1" branch={branch} head="h1" repositoryPath="/ben/my-trip" />
  );
beforeEach(() => {
  clearQueryCache();
  read.mockReset();
});

it('leads to the page for a new pull request into the original', async () => {
  read.mockResolvedValue(original);
  line('feature/food');
  expect(await screen.findByRole('link', { name: 'New pull request' })).toHaveAttribute(
    'href',
    '/ben/my-trip/pull-requests?new=1&into=original&from=feature%2Ffood'
  );
  expect(screen.getByRole('region')).toHaveTextContent('1 change is not in mira/trip yet.');
});

it('leads to the open pull request, or to adding what it does not have yet', async () => {
  read.mockResolvedValue({ ...original, pull_request: 7, up_to_date: true });
  const sent = line();
  expect(await screen.findByRole('link', { name: 'Open pull request #7' })).toHaveAttribute(
    'href',
    expect.stringContaining('/mira/trip/pull-requests?pr=7')
  );
  sent.unmount();
  clearQueryCache();
  read.mockResolvedValue({ ...original, pull_request: 7 });
  line();
  expect(await screen.findByRole('link', { name: 'Add to pull request #7' })).toBeVisible();
});

it('says nothing without changes, or when the original takes none', async () => {
  for (const answer of [null, { ...original, changes: 0 }]) {
    clearQueryCache();
    read.mockClear();
    read.mockResolvedValue(answer);
    const shown = line();
    await waitFor(() => expect(read).toHaveBeenCalled());
    expect(shown.container).toBeEmptyDOMElement();
    shown.unmount();
  }
});
