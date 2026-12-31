'use client';

import { type AcceptCollaborationInvitationResponse, T3xApiError } from '@t3x-dev/api-client';
import { Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { AppHeader } from '@/components/layout/AppHeader';
import { AccountFormCard } from '@/components/onboarding/AccountFormCard';
import styles from '@/components/onboarding/AccountFormCard.module.css';
import { Button } from '@/components/ui/button';
import {
  invitationTokenFromHash,
  PENDING_INVITATION_TOKEN_KEY,
} from '@/domain/collaboration/invitationLink';
import { formatUserFacingError } from '@/domain/format/errors';
import { useInvitationAcceptance } from '@/hooks/accounts/useInvitationAcceptance';
import palette from '@/styles/management-palette.module.css';

type AcceptanceState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'accepted'; response: AcceptCollaborationInvitationResponse };

export function InvitationAcceptancePage() {
  const router = useRouter();
  const { acceptInvitation } = useInvitationAcceptance();
  const attempted = useRef(false);
  const [state, setState] = useState<AcceptanceState>({ kind: 'loading' });

  useEffect(() => {
    if (attempted.current) return;
    attempted.current = true;

    // Only the fragment-free return from sign-in can resume a pending invitation.
    const { hash } = window.location;
    const token = hash
      ? invitationTokenFromHash(hash)
      : sessionStorage.getItem(PENDING_INVITATION_TOKEN_KEY);
    if (hash) {
      window.history.replaceState(window.history.state, '', '/invite');
      if (token) sessionStorage.setItem(PENDING_INVITATION_TOKEN_KEY, token);
      else sessionStorage.removeItem(PENDING_INVITATION_TOKEN_KEY);
    }

    if (!token) {
      setState({ kind: 'error', message: 'This invitation link is missing or invalid.' });
      return;
    }

    void acceptInvitation(token)
      .then((response) => {
        sessionStorage.removeItem(PENDING_INVITATION_TOKEN_KEY);
        setState({ kind: 'accepted', response });
      })
      .catch((error: unknown) => {
        if (error instanceof T3xApiError && error.status === 401 && error.code === 'UNAUTHORIZED') {
          router.replace('/login?callbackUrl=%2Finvite');
          return;
        }
        sessionStorage.removeItem(PENDING_INVITATION_TOKEN_KEY);
        setState({
          kind: 'error',
          message: formatUserFacingError(
            error,
            'This invitation could not be accepted. It may be expired, revoked, or already used.'
          ),
        });
      });
  }, [acceptInvitation, router]);

  const authority = state.kind === 'accepted' ? state.response.authority : null;
  const projectId =
    authority?.kind === 'project_grant'
      ? authority.grant.project_id
      : authority?.kind === 'project_ownership'
        ? authority.project_id
        : null;
  return (
    <main className={`${palette.scope} ${styles.page}`}>
      <AppHeader />
      <AccountFormCard
        title={
          state.kind === 'accepted'
            ? 'Invitation accepted'
            : state.kind === 'error'
              ? 'Invitation unavailable'
              : 'Joining'
        }
        description={
          state.kind === 'error'
            ? state.message
            : authority &&
              (authority.kind === 'namespace_membership'
                ? `You joined the workspace as ${authority.membership.role}.`
                : authority.kind === 'project_ownership'
                  ? 'The repository is now in your account.'
                  : `You now have ${authority.grant.role} access to the project.`)
        }
        complete={state.kind === 'accepted'}
      >
        {state.kind === 'loading' ? (
          <output className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
            <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> Accepting invitation
          </output>
        ) : state.kind === 'error' ? (
          <Button asChild variant="outline" className="w-full">
            <Link href="/">Return to projects</Link>
          </Button>
        ) : (
          <Button asChild className="w-full">
            <Link href={projectId ? `/project/${projectId}` : '/settings/members'}>
              {projectId ? 'Open project' : 'View workspace access'}
            </Link>
          </Button>
        )}
      </AccountFormCard>
    </main>
  );
}

export default function InvitePage() {
  return <InvitationAcceptancePage />;
}
