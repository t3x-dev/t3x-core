// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Person } from '@/components/shared/Person';
import { clearQueryCache } from '@/hooks/shared/useQuery';

const identity = vi.hoisted(() => ({
  resolveCollaborationUsers: vi.fn(),
  resolveProjectActors: vi.fn(),
}));
vi.mock('@/infrastructure/sharedApiClient', () => ({ getSharedApiClient: () => identity }));

const maya = { user_id: 'user_m', username: 'maya', display_name: 'Maya', avatar_url: null };

beforeEach(() => {
  clearQueryCache();
  identity.resolveCollaborationUsers.mockReset().mockResolvedValue({
    users: [{ ...maya, namespace: 'maya-travels' }],
  });
});
afterEach(cleanup);

it('leads from the name of a person to their own page, which can have another address', async () => {
  render(<Person id="user:user_m" />);
  expect(await screen.findByRole('link', { name: '@maya' })).toHaveAttribute(
    'href',
    '/maya-travels'
  );
});

it('leads from an app to the person it works for', async () => {
  identity.resolveProjectActors.mockResolvedValue({
    actors: [
      {
        actor_id: 'agent:api-key:k1',
        kind: 'agent',
        name: 'Claude',
        delegator: { user_id: 'user_m', username: 'maya' },
      },
    ],
  });
  const { container } = render(<Person id="agent:api-key:k1" projectId="p1" />);
  expect(await screen.findByRole('link', { name: '@maya' })).toBeVisible();
  expect(container).toHaveTextContent('Claude for @maya');
});

it('never makes up a link for a person without a page', async () => {
  identity.resolveCollaborationUsers.mockResolvedValue({ users: [{ ...maya, namespace: null }] });
  render(<Person id="user:user_m" />);
  expect(await screen.findByText('@maya')).toBeVisible();
  expect(screen.queryByRole('link')).toBeNull();
});
