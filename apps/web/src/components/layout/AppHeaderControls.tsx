'use client';

import { CircleUserRound, FolderGit2, Mail, Plus } from 'lucide-react';
import Link from 'next/link';
import type { MouseEventHandler, ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { accountAccessHref } from '@/domain/authCallback';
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
      <Link href={href} draggable={false} prefetch={false} aria-label={label} title={label}>
        <Icon aria-hidden="true" />
        <span className={styles.createLabel}>{label}</span>
      </Link>
    </Button>
  );
}

function ExploreLinks({
  current,
  discoverHref = '/explore',
  browseHref = '/explore/browse',
}: {
  current?: 'discover' | 'browse' | 'repositories';
  discoverHref?: string;
  browseHref?: string;
}) {
  return (
    <>
      <Link
        href={discoverHref}
        draggable={false}
        prefetch={false}
        aria-current={current === 'discover' ? 'page' : undefined}
      >
        Discover
        <NavigationFeedback />
      </Link>
      <Link
        href={browseHref}
        draggable={false}
        prefetch={false}
        aria-current={current === 'browse' ? 'page' : undefined}
      >
        Browse
        <NavigationFeedback />
      </Link>
    </>
  );
}

export function GuestHeaderControls({
  current,
  discoverHref,
  browseHref,
  callbackUrl,
  mode,
  loading,
  onModeClick,
  accountOnly = false,
}: {
  current?: 'discover' | 'browse';
  discoverHref?: string;
  browseHref?: string;
  callbackUrl: string;
  mode?: 'login' | 'register';
  loading?: boolean;
  onModeClick?: MouseEventHandler<HTMLAnchorElement>;
  accountOnly?: boolean;
}) {
  return (
    <>
      {!accountOnly && (
        <nav aria-label="Global" className={styles.globalNav}>
          <ExploreLinks current={current} discoverHref={discoverHref} browseHref={browseHref} />
        </nav>
      )}
      <nav aria-label="Account access" className="flex flex-wrap justify-end gap-1">
        {(['login', 'register'] as const).map((option) => (
          <Link
            key={option}
            href={accountAccessHref(option, callbackUrl)}
            draggable={false}
            aria-current={mode === option ? 'page' : undefined}
            aria-disabled={loading || undefined}
            onClick={onModeClick}
            className="inline-flex min-h-8 items-center rounded-md px-2 text-[13px] font-medium hover:bg-[var(--hover-bg)] focus-visible:outline-2 focus-visible:outline-[var(--ring)] aria-[current=page]:bg-[var(--management-selected-bg)] pointer-coarse:min-h-11"
          >
            {option === 'login' ? 'Sign in' : 'Create account'}
          </Link>
        ))}
      </nav>
    </>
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
        <ExploreLinks current={current} discoverHref={discoverHref} browseHref={browseHref} />
        <Link
          href="/repositories"
          draggable={false}
          prefetch={false}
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
              draggable={false}
              prefetch={false}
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
          <Link
            href="/settings/profile"
            draggable={false}
            prefetch={false}
            aria-label="Account settings"
            title="Account settings"
          >
            <CircleUserRound aria-hidden="true" />
          </Link>
        </Button>
      </div>
    </>
  );
}
