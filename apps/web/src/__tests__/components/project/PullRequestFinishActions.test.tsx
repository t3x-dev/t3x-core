// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PullRequestActivityPanel } from '@/components/project/PullRequestActivityPanel';
import { PullRequestFinishActions } from '@/components/project/PullRequestFinishActions';

vi.mock('@/hooks/accounts/useActorLabel', () => ({
  usePerson: () => ({}),
  useActorName: () => (id: string) => (id === 'human:local-user' ? 'You' : undefined),
}));

afterEach(cleanup);

function confirmMerge(unreviewed: number) {
  const none = vi.fn();
  render(
    <PullRequestFinishActions
      number={2}
      source="slower-days"
      target="main"
      sourceId="a"
      targetId="b"
      checkSummary="6 of 6 checks passed"
      unreviewed={unreviewed}
      mergeAllowed
      busy={false}
      merging={false}
      localOnly={false}
      error={null}
      onRefresh={none}
      onVerifyError={none}
      onMerge={none}
      tone="ready"
    >
      {null}
    </PullRequestFinishActions>
  );
  expect(screen.getByText('slower-days').closest('p')).toHaveTextContent('slower-daysintomain');
  fireEvent.click(screen.getByRole('button', { name: 'Merge PR' }));
  expect(screen.getByText('Only main changes. slower-days stays as it is.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Confirm merge' })).toBeEnabled();
}

describe('Finish a pull request', () => {
  it.each([
    [1, 'Includes 1 change not reviewed yet.'],
    [72, 'Includes 72 changes not reviewed yet.'],
  ])('says before the merge that %i changes were not reviewed', (count, words) => {
    confirmMerge(count);
    expect(screen.getByText(words)).toBeVisible();
  });

  it('says nothing about reviews once every change has an answer', () => {
    confirmMerge(0);
    expect(screen.queryByText(/not reviewed/)).toBeNull();
  });

  it('names a known person in Activity and keeps an unknown identity exact', () => {
    render(
      <PullRequestActivityPanel
        number={2}
        activity={[
          { id: '1', kind: 'created', label: 'Created', detail: '', actor: 'human:local-user' },
          { id: '2', kind: 'merged', label: 'Merged', detail: '', actor: 'user:gone' },
        ]}
      />
    );
    expect(screen.getByText('You')).toHaveAttribute('title', 'human:local-user');
    expect(screen.getByText('user:gone')).toBeVisible();
  });
});
