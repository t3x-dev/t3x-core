'use client';

import { CircleUserRound, FolderGit2, Mail, Plus } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { useInvitationInbox } from '@/hooks/accounts/usePendingInvitations';
import { prefetchRepositoryDirectoryPage } from '@/hooks/projects/repositoryDirectory';
import { markInteraction } from '@/utils/interactionTiming';
import { beginNavigationTiming } from '@/utils/navigationTiming';
import styles from './AppHeader.module.css';
import { NavigationFeedback } from './NavigationFeedback';

function authDisabled() {
  return process.env.NEXT_PUBLIC_AUTH_DISABLED?.toLowerCase() === 'true';
}

export function appHomeHref() {
  return authDisabled() ? '/t3x-dev' : '/';
}

export function RepositoryShortcut({ owner }: { owner?: string | null }) {
  const href = owner ? `/${encodeURIComponent(owner)}/new` : '/';
  const label = owner ? 'New repository' : 'Browse repositories';
  const Icon = owner ? Plus : FolderGit2;
  return (
    <Button asChild variant="outline" size="sm" className={styles.create}>
      <Link href={href} aria-label={label} title={label}>
        <Icon aria-hidden="true" />
        <span className={styles.createLabel}>{label}</span>
      </Link>
    </Button>
  );
}

export function AppHeaderControls({
  current,
  discoverHref = '/explore',
  browseHref = '/explore/browse',
  action,
}: {
  current?: 'discover' | 'browse' | 'repositories';
  discoverHref?: string;
  browseHref?: string;
  action?: ReactNode;
}) {
  const { invitations } = useInvitationInbox();
  const hasPendingInvitations = invitations.length > 0;
  const prefetchRepositories =
    current === 'repositories' ? undefined : () => prefetchRepositoryDirectoryPage();

  return (
    <>
      {action}
      <nav aria-label="Global" className={styles.globalNav}>
        <Link href={discoverHref} aria-current={current === 'discover' ? 'page' : undefined}>
          Discover
          <NavigationFeedback />
        </Link>
        <Link href={browseHref} aria-current={current === 'browse' ? 'page' : undefined}>
          Browse
          <NavigationFeedback />
        </Link>
        <Link
          href="/repositories"
          aria-current={current === 'repositories' ? 'page' : undefined}
          onNavigate={() => beginNavigationTiming('repositories')}
          onPointerEnter={prefetchRepositories}
          onFocus={prefetchRepositories}
          onPointerDown={prefetchRepositories}
        >
          Your repositories
          <NavigationFeedback />
        </Link>
      </nav>
      <div className={styles.actions}>
        {!authDisabled() && (
          <Button asChild variant="ghost" size="icon-sm" className={styles.account}>
            <Link
              href="/invitations"
              onClick={() => markInteraction('invitations', 'click')}
              aria-label={hasPendingInvitations ? 'Invitations, pending' : 'Invitations'}
              title="Invitations"
            >
              <Mail aria-hidden="true" />
              <NavigationFeedback />
              {hasPendingInvitations && (
                <span className={styles.invitationDot} aria-hidden="true" />
              )}
            </Link>
          </Button>
        )}
        <Button asChild variant="ghost" size="icon-sm" className={styles.account}>
          <Link href="/settings/profile" aria-label="Account settings" title="Account settings">
            <CircleUserRound aria-hidden="true" />
          </Link>
        </Button>
      </div>
    </>
  );
}
