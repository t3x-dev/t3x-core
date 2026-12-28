// @vitest-environment jsdom

import type { ReviewedDraftAction } from '@t3x-dev/api-client';
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ReviewDraftActions } from '@/components/workspaces/ReviewDraftActions';

vi.mock('@/hooks/accounts/useActorLabel', () => ({
  useActorLabel: () => (id: string) => (id === 'user:dana' ? '@dana' : 'AI agent'),
}));

const { confirmSource } = vi.hoisted(() => ({ confirmSource: vi.fn() }));
vi.mock('@/infrastructure/sharedApiClient', () => ({
  getSharedApiClient: () => ({ workspaces: { authoring: { confirmSource } } }),
}));

const edit = (id: number, facts: Partial<ReviewedDraftAction> = {}): ReviewedDraftAction => ({
  action_id: `a${id}`,
  channel: 'mcp',
  actor: { kind: 'agent', id: 'agent:api-key:ak_1', delegator: { kind: 'human', id: 'user:dana' } },
  reason: `Reason ${id}`,
  published_at: '2026-12-28T01:00:00.000Z',
  ...facts,
});

it('shows the newest reasons with the agent and the person it works for', () => {
  render(
    <ReviewDraftActions
      workspaceId="ws"
      returnTo="/team/repo/reviews/7"
      projectId="p"
      actions={[1, 2, 3, 4].map((id) => edit(id))}
    />
  );
  const section = screen.getByRole('region', { name: 'Reasons for this change' });
  expect(within(section).getAllByRole('listitem', { hidden: true })[0]).toHaveTextContent(
    /Reason 4.*AI agent for @dana · MCP/
  );
  expect(within(section).getByText('Earlier edits · 1')).toBeVisible();
});

it('says when an agent gave no reason and leaves out generated manual descriptions', () => {
  const manual = {
    channel: 'manual' as const,
    reason: 'set title',
    actor: { kind: 'human', id: 'user:dana' },
  };
  const { rerender, container } = render(
    <ReviewDraftActions
      workspaceId="ws"
      returnTo="/team/repo/reviews/7"
      projectId="p"
      actions={[edit(1, { reason: undefined }), edit(2, manual)]}
    />
  );
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  expect(screen.getByText('No reason given')).toBeVisible();
  rerender(
    <ReviewDraftActions
      workspaceId="ws"
      returnTo="/team/repo/reviews/7"
      projectId="p"
      actions={[edit(2, manual)]}
    />
  );
  expect(container).toBeEmptyDOMElement();
});

it('links a generated edit to the exact turn that asked for it', () => {
  const source = { conversation_id: 'conv_1', turn_hash: 'sha256:abc' };
  render(
    <ReviewDraftActions
      workspaceId="ws"
      returnTo="/team/repo/reviews/7"
      projectId="p"
      actions={[edit(1), edit(2, { source })]}
    />
  );
  expect(screen.getByRole('link', { name: 'Open conversation' })).toHaveAttribute(
    'href',
    '/project/p/sources/conversations/conv_1?turn=sha256%3Aabc&returnTo=%2Fteam%2Frepo%2Freviews%2F7'
  );
});

it('shows what an outside chat reported and lets a person confirm it', async () => {
  confirmSource.mockResolvedValue({ confirmation: { actorId: 'user:dana', confirmedAt: '' } });
  const reported_source = { quote: 'Please add the city', url: 'https://chatgpt.com/share/abc' };
  render(
    <ReviewDraftActions
      workspaceId="ws"
      returnTo="/team/repo/reviews/7"
      projectId="p"
      actions={[edit(1, { reported_source })]}
    />
  );
  expect(screen.getByText('Please add the city')).toBeVisible();
  expect(screen.getByText(/Source reported by AI, not confirmed/)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Open link' })).toHaveAttribute(
    'href',
    'https://chatgpt.com/share/abc'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Confirm this is right' }));
  expect(await screen.findByText(/Source confirmed by @dana/)).toBeVisible();
  expect(confirmSource).toHaveBeenCalledWith('p', 'ws', 'a1');
  expect(screen.queryByRole('button', { name: 'Confirm this is right' })).toBeNull();
});

it('warns when an AI edit has no source and never links an unsafe address', () => {
  const reported_source = { quote: 'Quoted', url: 'javascript:alert(1)' };
  render(
    <ReviewDraftActions
      workspaceId="ws"
      returnTo="/team/repo/reviews/7"
      projectId="p"
      actions={[edit(1), edit(2, { reported_source })]}
    />
  );
  expect(screen.getByText(/No source given/)).toBeVisible();
  expect(screen.getByText('1 of 2 edits have no source.')).toBeVisible();
  expect(screen.queryByRole('link', { name: /Open (link|page)/ })).toBeNull();
});

it('opens the original at the quoted page and says what T3X could check', () => {
  const file = { material_id: 'mat_1', name: 'terms.pdf', added_by_agent: false };
  render(
    <ReviewDraftActions
      workspaceId="ws"
      returnTo="/team/repo/reviews/7"
      projectId="p"
      actions={[
        edit(1, {
          reported_source: {
            quote: 'Paid in 14 days',
            file: { ...file, page: 12, check: 'found', before: 'Refunds are' },
          },
        }),
        edit(2, {
          reported_source: {
            quote: 'Signed by Dana',
            file: { ...file, name: 'scan.pdf', page: 3, check: 'unreadable', added_by_agent: true },
          },
        }),
      ]}
    />
  );
  expect(screen.getByText('terms.pdf, page 12')).toBeVisible();
  expect(screen.getAllByRole('link', { name: 'Open page' })[1]).toHaveAttribute(
    'href',
    '/api/v1/projects/p/materials/mat_1/file#page=12'
  );
  // The original words are marked apart from the text around them and from the AI's note.
  expect(screen.getByText('Paid in 14 days').tagName).toBe('MARK');
  expect(screen.getByText(/Refunds are/).tagName).toBe('BLOCKQUOTE');
  expect(screen.getAllByText('AI note, not part of the source')).toHaveLength(2);
  expect(screen.getByText('T3X found these words on this page')).toBeVisible();
  expect(
    screen.getByText('T3X could not check these words. Look at the original. · File added by AI')
  ).toBeVisible();
  // Finding the words is not the same as a person agreeing that they justify the change.
  expect(screen.getAllByRole('button', { name: 'Confirm this is right' })).toHaveLength(2);
});

it('names the fields each edit changed', () => {
  const at = (slot: string) => `content/trees/[key=candidate]/children/[key=terms]/slots/${slot}`;
  render(
    <ReviewDraftActions
      workspaceId="ws"
      returnTo="/team/repo/reviews/7"
      projectId="p"
      actions={[
        edit(1, { paths: [at('cancel_period')] }),
        edit(2, { paths: ['fee', 'fee', 'owner', 'date', 'place'].map(at) }),
      ]}
    />
  );
  expect(screen.getByText('Terms › Cancel period')).toBeVisible();
  expect(screen.getByText('Terms › Fee, Terms › Owner and 2 more')).toBeVisible();
});
