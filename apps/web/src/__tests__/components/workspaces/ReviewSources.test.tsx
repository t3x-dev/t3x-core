// @vitest-environment jsdom

import type {
  ReviewedDraftAction,
  TransitionProtocolValue,
  WorkspaceMove,
} from '@t3x-dev/api-client';
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { changedPlace, ReviewChangeList } from '@/components/workspaces/ReviewChangeList';
import { useReviewSources } from '@/components/workspaces/ReviewSources';
import { documentChanges } from '@/domain/workspaces/proposalChanges';

vi.mock('@/hooks/accounts/useActorLabel', () => ({
  usePerson: () => ({}),
  useActorLabel: () => (id: string) => (id === 'user:dana' ? '@dana' : 'AI agent'),
  useActorName: () => () => undefined,
  useAppNames: () => [],
}));

const { confirmSource } = vi.hoisted(() => ({ confirmSource: vi.fn() }));
vi.mock('@/infrastructure/sharedApiClient', () => ({
  getSharedApiClient: () => ({ workspaces: { authoring: { confirmSource } } }),
}));
afterEach(() => {
  cleanup();
  confirmSource.mockReset();
});

const edit = (id: number, facts: Partial<ReviewedDraftAction> = {}): ReviewedDraftAction => ({
  action_id: `a${id}`,
  channel: 'mcp',
  actor: { kind: 'agent', id: 'agent:api-key:ak_1', delegator: { kind: 'human', id: 'user:dana' } },
  reason: `Reason ${id}`,
  published_at: '2026-12-28T01:00:00.000Z',
  ...facts,
});

function Review({
  before = {},
  after,
  moves,
  actions,
}: {
  before?: TransitionProtocolValue;
  after: TransitionProtocolValue;
  moves?: WorkspaceMove[];
  actions: ReviewedDraftAction[];
}) {
  const changes = documentChanges(before, after, moves).rows;
  const reviewSources = useReviewSources({
    actions,
    fields: changes.map(changedPlace),
    workspaceId: 'ws',
    returnTo: '/team/repo/reviews/7',
    projectId: 'p',
  });
  return (
    <>
      <ReviewChangeList label="Content changes" changes={changes} sources={reviewSources} />
      {reviewSources.others}
    </>
  );
}
const row = (name: string) => screen.getByText(name, { selector: 'strong' }).closest('li')!;
const pdf = {
  material_id: 'mat_1',
  name: 'terms.pdf',
  check: 'found',
  added_by_agent: false,
} as const;

it('goes through the sources one by one and records who verified them', async () => {
  confirmSource.mockResolvedValue({ confirmation: { actorId: 'user:dana', confirmedAt: '' } });
  render(
    <Review
      after={{ fee: 'None', period: '14 days' }}
      actions={[
        edit(1, {
          paths: ['fee'],
          reported_source: {
            quote: 'Paid in 14 days',
            file: { ...pdf, page: 12, before: 'Refunds are' },
          },
        }),
        edit(2, {
          paths: ['period'],
          reported_source: { quote: 'Add the period', url: 'https://chatgpt.com/share/abc' },
        }),
      ]}
    />
  );
  expect(screen.getByText('0 of 2 sources checked')).toBeVisible();
  // The first change is open. The other one says where it came from in one line.
  const fee = within(row('Fee'));
  expect(fee.getByText('Paid in 14 days').tagName).toBe('MARK');
  expect(fee.getByText(/Refunds are/).tagName).toBe('BLOCKQUOTE');
  expect(fee.getByText('Reason 1')).toBeVisible();
  expect(fee.getByText('Not verified yet')).toBeVisible();
  // The name of the source opens it.
  expect(fee.getByRole('link', { name: 'terms.pdf, page 12' })).toHaveAttribute(
    'href',
    '/api/v1/projects/p/materials/mat_1/file#page=12'
  );
  const period = within(row('Period'));
  expect(period.queryByText('Add the period')).toBeNull();
  expect(period.getByRole('link', { name: 'ChatGPT conversation' })).toHaveAttribute(
    'href',
    'https://chatgpt.com/share/abc'
  );
  expect(period.getByText('Not verified yet')).toBeVisible();

  fireEvent.click(fee.getByRole('button', { name: 'Mark as verified' }));
  expect(await period.findByText('Add the period')).toBeVisible();
  expect(confirmSource).toHaveBeenCalledWith('p', 'ws', 'a1');
  expect(screen.getByText('1 of 2 sources checked')).toBeVisible();
  expect(fee.getByText('Verified by @dana')).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('keeps the change open when the check cannot be saved', async () => {
  confirmSource.mockRejectedValue(new Error('offline'));
  render(
    <Review
      after={{ fee: 'None' }}
      actions={[edit(1, { paths: ['fee'], reported_source: { quote: 'No fee' } })]}
    />
  );
  expect(screen.getByText(/No link was given/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Mark as verified' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save this. Try again.');
  expect(screen.getByText('No fee')).toBeVisible();
});

it('says plainly when no source was given and never links an unsafe address', () => {
  render(
    <Review
      after={{ fee: 'None', period: '14 days' }}
      actions={[
        edit(1, { paths: ['fee'] }),
        edit(2, {
          paths: ['period'],
          reported_source: { quote: 'Quoted', url: 'javascript:alert(1)' },
        }),
      ]}
    />
  );
  expect(within(row('Fee')).getByText('No source given')).toBeVisible();
  expect(screen.queryByRole('link')).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('links a generated edit to the exact turn that asked for it', () => {
  render(
    <Review
      after={{ fee: 'None' }}
      actions={[
        edit(1, {
          paths: ['fee'],
          channel: 'assistant',
          source: { conversation_id: 'conv_1', turn_hash: 'sha256:abc' },
        }),
      ]}
    />
  );
  expect(screen.getByRole('link', { name: 'Conversation in T3X' })).toHaveAttribute(
    'href',
    '/project/p/sources/conversations/conv_1?turn=sha256%3Aabc&returnTo=%2Fteam%2Frepo%2Freviews%2F7'
  );
});

it('shows a T3X conversation in the same box, without asking a person to verify it', () => {
  render(
    <Review
      after={{ date: '12 March' }}
      actions={[
        edit(1, {
          paths: ['date'],
          channel: 'assistant',
          source: { conversation_id: 'c', turn_hash: 'sha256:abc', quotes: ['on 12 March'] },
        }),
      ]}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: /date/i }));
  const box = screen.getByRole('figure');
  expect(within(box).getByText('on 12 March')).toBeVisible();
  expect(within(box).getByText('Reason 1')).toBeVisible();
  expect(within(box).getByRole('link', { name: 'Open message' })).toHaveAttribute(
    'href',
    expect.stringContaining('/conversations/c?turn=sha256%3Aabc')
  );
  expect(screen.queryByRole('button', { name: 'Mark as verified' })).toBeNull();
});

it('counts a T3X conversation beside the other sources of one change', () => {
  render(
    <Review
      after={{ plan: { date: '12 March', price: '3900' } }}
      actions={[
        edit(1, {
          paths: ['plan/date'],
          channel: 'assistant',
          source: { conversation_id: 'c', turn_hash: 'sha256:abc', quotes: ['on 12 March'] },
        }),
        edit(2, { paths: ['plan/price'], reported_source: { quote: 'The hall costs 3900' } }),
      ]}
    />
  );
  expect(screen.getAllByRole('figure')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: /plan/i }));
  expect(screen.getByText('2 sources')).toBeVisible();
  expect(screen.getByText('1 of 2 sources checked')).toBeVisible();
  expect(screen.getByText('1 not verified yet')).toBeVisible();
});

it('keeps replaced edits in one closed list and leaves out generated manual descriptions', () => {
  const manual = {
    channel: 'manual' as const,
    reason: 'set title',
    actor: { kind: 'human', id: 'user:dana' },
  };
  render(
    <Review
      after={{ fee: 'None' }}
      actions={[
        edit(1, { paths: ['fee', 'owner', 'date', 'owner'] }),
        edit(2, { ...manual, paths: ['title'] }),
        edit(3, { paths: ['fee'] }),
      ]}
    />
  );
  expect(screen.getByText('Other edits · 1')).toBeVisible();
  expect(screen.getByText('Fee, Owner and 1 more')).toBeInTheDocument();
  expect(screen.queryByText('set title')).toBeNull();
});

it('shows a moved value as one row, and its own edit as another', () => {
  render(
    <Review
      before={{ now: { fee: 'None' }, later: {} }}
      after={{ now: {}, later: { fee: '$20' } }}
      moves={[{ from: 'now/fee', to: 'later/fee' }]}
      actions={[
        edit(1, { paths: ['now/fee'], reported_source: { quote: 'The fee is $20' } }),
        edit(2, { paths: ['now/fee', 'later/fee'], reported_source: { quote: 'Do it later' } }),
      ]}
    />
  );
  const [move, value, ...rest] = screen.getAllByRole('button', { name: 'Inspect later/fee' });
  expect(rest).toHaveLength(0);
  expect(move!.closest('li')).toHaveTextContent('now/fee to later/fee');
  expect(move!.closest('li')).toHaveTextContent('Do it later');
  fireEvent.click(value!);
  expect(move).toHaveAttribute('aria-expanded', 'false');
  expect(value!.closest('li')).toHaveTextContent('The fee is $20');
});

it('names the person as the source of a value they typed, and never of one an AI tool sent', () => {
  render(
    <Review
      after={{ fee: 'None', period: '14 days' }}
      actions={[
        edit(1, {
          paths: ['fee'],
          channel: 'manual',
          actor: { kind: 'human', id: 'user:dana' },
        }),
        edit(2, {
          paths: ['period'],
          channel: 'mcp',
          actor: { kind: 'human', id: 'user:dana' },
        }),
      ]}
    />
  );
  expect(within(row('Fee')).getByText('From @dana')).toBeVisible();
  expect(within(row('Period')).getByText('No source given')).toBeVisible();
});

it('does not name the person for a group that still holds a value an AI tool sent', () => {
  const person = { channel: 'manual', actor: { kind: 'human', id: 'user:dana' } } as const;
  const sent = edit(1, { paths: ['plan'] });
  const { unmount } = render(
    <Review
      after={{ plan: { title: 'Spring', owner: 'Someone' } }}
      actions={[sent, edit(2, { ...person, paths: ['plan/title'] })]}
    />
  );
  expect(screen.queryByText('From @dana')).toBeNull();
  unmount();
  render(
    <Review
      after={{ plan: { title: 'Spring', owner: 'Dana' } }}
      actions={[sent, edit(2, { ...person, paths: ['plan'] })]}
    />
  );
  expect(screen.getByText('From @dana')).toBeVisible();
});

it('shows every source that one new section holds, and counts each of them', async () => {
  confirmSource.mockResolvedValue({ confirmation: { actorId: 'user:dana', confirmedAt: '' } });
  render(
    <Review
      after={{ plan: { date: '12 March', price: '3900' } }}
      actions={[
        edit(1, { paths: ['plan/date'], reported_source: { quote: 'An older date' } }),
        edit(2, { paths: ['plan/date'], reported_source: { quote: 'Launch on 12 March' } }),
        edit(3, { paths: ['plan/price'], reported_source: { quote: 'The hall costs 3900' } }),
      ]}
    />
  );
  expect(screen.getByText('0 of 2 sources checked')).toBeVisible();
  expect(screen.getByText('Launch on 12 March')).toBeVisible();
  expect(screen.getByText('The hall costs 3900')).toBeVisible();
  // A value that a later edit replaced stays under the other edits.
  expect(screen.getByText('Other edits · 1')).toBeVisible();
  fireEvent.click(screen.getAllByRole('button', { name: 'Mark as verified' })[0]!);
  expect(await screen.findByText('1 of 2 sources checked')).toBeVisible();
  expect(confirmSource).toHaveBeenCalledWith('p', 'ws', 'a3');
  expect(screen.getByText('Launch on 12 March')).toBeVisible();
});
