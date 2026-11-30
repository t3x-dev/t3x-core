// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { ExploreViewerPage } from '@/app/explore/ExploreViewerPage';
import { invalidateSessionReads } from '@/infrastructure/session';

vi.mock('@/components/explore/ExploreExperience', () => ({
  ExploreExperience: ({ viewer }: { viewer: string }) => <span>{viewer} catalog</span>,
}));
vi.mock('@/hooks/accounts/usePendingInvitations', () => ({
  InvitationInboxProvider: ({ children }: { children: ReactNode }) => (
    <div>
      <span>Member inbox</span>
      {children}
    </div>
  ),
}));
afterEach(() => vi.unstubAllGlobals());

it('keeps a guest catalog outside the member providers despite a stale local profile', () => {
  window.localStorage.setItem('t3x-user', JSON.stringify({ id: 'old-user' }));
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  render(<ExploreViewerPage session={{ viewer: 'guest' }} />);
  expect(screen.getByText('guest catalog')).toBeVisible();
  expect(screen.queryByText('Member inbox')).not.toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalled();
  window.localStorage.clear();
});

it('drops the member catalog and inbox when an open page learns its session has expired', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ viewer: 'guest' })));
  render(<ExploreViewerPage session={{ viewer: 'member', scope: 'session-a' }} />);
  expect(screen.getByText('member catalog')).toBeVisible();
  await act(async () => invalidateSessionReads());
  expect(await screen.findByText('guest catalog')).toBeVisible();
  expect(screen.queryByText('Member inbox')).not.toBeInTheDocument();
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    '/api/session/viewer',
    expect.objectContaining({ cache: 'no-store' })
  );
});
