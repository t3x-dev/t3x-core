// @vitest-environment jsdom

import '@testing-library/jest-dom';
import type { AcceptCollaborationInvitationResponse } from '@t3x-dev/api-client';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InvitationAcceptancePage } from '@/app/invite/page';
import { PENDING_INVITATION_TOKEN_KEY } from '@/domain/collaboration/invitationLink';

const TOKEN = `t3xi_v1_${'a'.repeat(43)}`;
const routerReplace = vi.fn();
const send = vi.fn<typeof fetch>();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: routerReplace }),
}));

const acceptedResponse: AcceptCollaborationInvitationResponse = {
  authority: {
    kind: 'project_grant',
    grant: {
      grant_id: 'pg_1',
      project_id: 'proj_1',
      principal: {
        kind: 'human',
        principal_id: 'user_1',
        display_name: 'Ada',
        email: 'ada@example.com',
        avatar_url: null,
      },
      role: 'editor',
      status: 'active',
      expires_at: null,
      created_at: '2026-08-31T00:00:00.000Z',
      updated_at: '2026-08-31T00:00:00.000Z',
    },
  },
  mutation: {
    request_id: 'req_1',
    kind: 'invitation.accept',
    outcome: 'applied',
    evaluated_at: '2026-08-31T00:00:00.000Z',
  },
};

describe('InvitationAcceptancePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_AUTH_DISABLED', 'false');
    sessionStorage.clear();
    window.history.replaceState(null, '', `/invite#token=${TOKEN}`);
    routerReplace.mockClear();
    send
      .mockReset()
      .mockImplementation(async () => Response.json({ success: true, data: acceptedResponse }));
    vi.stubGlobal('fetch', send);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    sessionStorage.clear();
  });

  function expectAcceptRequest(index: number) {
    const [url, init] = send.mock.calls[index];
    expect(url).toBe(window.location.origin + '/api/v1/invitations/accept');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ token: TOKEN });
  }

  it('removes the secret fragment and accepts the invitation once', async () => {
    render(<InvitationAcceptancePage />);

    await screen.findByRole('heading', { name: 'Invitation accepted' });
    expect(window.location.hash).toBe('');
    expect(send).toHaveBeenCalledTimes(1);
    expectAcceptRequest(0);
    expect(sessionStorage.getItem(PENDING_INVITATION_TOKEN_KEY)).toBeNull();
    expect(screen.getByRole('link', { name: 'Open project' })).toHaveAttribute(
      'href',
      '/project/proj_1'
    );
  });

  it('keeps the token in this tab on a client 401 and resumes once after sign-in', async () => {
    send.mockResolvedValueOnce(
      Response.json(
        { success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required' } },
        { status: 401 }
      )
    );
    const guest = render(<InvitationAcceptancePage />);
    await waitFor(() => expect(routerReplace).toHaveBeenCalledWith('/login?callbackUrl=%2Finvite'));
    expect(window.location.hash).toBe('');
    expect(sessionStorage.getItem(PENDING_INVITATION_TOKEN_KEY)).toBe(TOKEN);
    expect(send).toHaveBeenCalledTimes(1);
    expectAcceptRequest(0);
    guest.unmount();

    window.history.replaceState(null, '', '/invite');
    render(<InvitationAcceptancePage />);
    await screen.findByRole('heading', { name: 'Invitation accepted' });
    expect(routerReplace).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(2);
    expectAcceptRequest(1);
    expect(sessionStorage.getItem(PENDING_INVITATION_TOKEN_KEY)).toBeNull();
  });

  it.each([
    [403, 'FORBIDDEN'],
    [410, 'INVITATION_EXPIRED'],
  ])('clears a rejected token without a login loop on %i', async (status, code) => {
    send.mockResolvedValueOnce(
      Response.json({ success: false, error: { code, message: 'Invitation rejected' } }, { status })
    );
    render(<InvitationAcceptancePage />);

    await screen.findByRole('heading', { name: 'Invitation unavailable' });
    expect(screen.getByText('Invitation rejected')).toBeInTheDocument();
    expect(routerReplace).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(PENDING_INVITATION_TOKEN_KEY)).toBeNull();
  });

  it('never falls back to a pending token when another link is malformed', async () => {
    sessionStorage.setItem(PENDING_INVITATION_TOKEN_KEY, TOKEN);
    window.history.replaceState(null, '', '/invite#token=invalid');
    render(<InvitationAcceptancePage />);

    await screen.findByText('This invitation link is missing or invalid.');
    expect(send).not.toHaveBeenCalled();
    expect(window.location.hash).toBe('');
    expect(sessionStorage.getItem(PENDING_INVITATION_TOKEN_KEY)).toBeNull();
  });
});
