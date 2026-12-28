// @vitest-environment jsdom

import type { ReviewedDraftAction } from '@t3x-dev/api-client';
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ReviewDraftActions } from '@/components/workspaces/ReviewDraftActions';

vi.mock('@/hooks/accounts/useActorLabel', () => ({
  useActorLabel: () => (id: string) => (id === 'user:dana' ? '@dana' : 'AI agent'),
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
      returnTo="/team/repo/reviews/7"
      projectId="p"
      actions={[edit(1, { reason: undefined }), edit(2, manual)]}
    />
  );
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  expect(screen.getByText('No reason given')).toBeVisible();
  rerender(
    <ReviewDraftActions returnTo="/team/repo/reviews/7" projectId="p" actions={[edit(2, manual)]} />
  );
  expect(container).toBeEmptyDOMElement();
});

it('links a generated edit to the exact turn that asked for it', () => {
  const source = { conversation_id: 'conv_1', turn_hash: 'sha256:abc' };
  render(
    <ReviewDraftActions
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
