'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, type MouseEvent, useEffect, useState } from 'react';
import { AppHeader } from '@/components/layout/AppHeader';
import { GuestHeaderControls } from '@/components/layout/AppHeaderControls';
import { AccountFormCard } from '@/components/onboarding/AccountFormCard';
import styles from '@/components/onboarding/AccountFormCard.module.css';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { accountAccessHref } from '@/domain/authCallback';
import { isAgentEntry } from '@/domain/mcpDelegation';
import { safeExploreReturn } from '@/domain/project/exploreLocation';
import { publicRepositoryRoute } from '@/domain/project/publicRepository';
import { useClipboard } from '@/hooks/shared/useClipboard';
import { type LocalAuthMode, useLocalAuth } from '@/hooks/shared/useLocalAuth';
import { useSessionUserId } from '@/hooks/shared/useSession';
import palette from '@/styles/management-palette.module.css';

function publicAddress(address: string) {
  const { pathname, search } = new URL(address, 'https://t3x.invalid');
  return publicRepositoryRoute(pathname, search);
}

export function LoginForm({
  callbackUrl,
  mode,
  agentEntry,
}: {
  callbackUrl: string;
  mode: LocalAuthMode;
  agentEntry: boolean;
}) {
  const router = useRouter();
  const returnsTo = publicAddress(callbackUrl);
  const registering = mode === 'register';
  const accountOnly = agentEntry || isAgentEntry(callbackUrl.split(/[?#]/, 1)[0]);
  const { authenticate, persistSession, getErrorMessage, destinationAfterLogin } = useLocalAuth();
  const { copy } = useClipboard();
  const [copyFeedback, setCopyFeedback] = useState('');
  const sessionUserId = useSessionUserId();

  // A sign-in in another tab updates the local profile. Only the server can confirm the session.
  useEffect(() => {
    if (agentEntry && sessionUserId) router.refresh();
  }, [agentEntry, sessionUserId, router]);

  useEffect(() => {
    if (!agentEntry) return;
    // Another tab may have signed in while this authorization request was open.
    const recheck = () => router.refresh();
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) recheck();
    };
    window.addEventListener('focus', recheck);
    window.addEventListener('pageshow', onShow);
    return () => {
      window.removeEventListener('focus', recheck);
      window.removeEventListener('pageshow', onShow);
    };
  }, [agentEntry, router]);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<{ mode: LocalAuthMode; message: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [signedIn, setSignedIn] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    setError(null);
    setLoading(true);

    try {
      const session = await authenticate({ mode, username, password, name });

      // The session credential stays in the BFF's HttpOnly cookie.
      persistSession(session);
      setSignedIn(true);
      const destination = await destinationAfterLogin(mode, callbackUrl);
      // A page that visitors can read chose what to show on the server. Load it with the new session.
      if (safeExploreReturn(destination) || publicAddress(destination))
        window.location.assign(destination);
      else router.push(destination);
    } catch (cause) {
      setError({ mode, message: getErrorMessage(cause) });
    } finally {
      setLoading(false);
    }
  }

  function handleModeLink(event: MouseEvent<HTMLAnchorElement>) {
    if (loading) event.preventDefault();
    else setError(null);
  }

  const alternateMode = registering ? 'login' : 'register';

  return (
    <div className={`${palette.scope} ${styles.page}`}>
      <AppHeader
        homeHref={accountOnly ? undefined : '/explore'}
        end={
          <GuestHeaderControls
            callbackUrl={callbackUrl}
            mode={mode}
            loading={loading}
            onModeClick={handleModeLink}
            accountOnly={accountOnly}
          />
        }
      />
      <AccountFormCard
        title={registering ? 'Create your account' : 'Welcome back'}
        description={returnsTo ? `Then straight back to ${returnsTo.name}.` : undefined}
        complete={signedIn}
      >
        {agentEntry && (
          <div className="mb-4 space-y-1 text-sm">
            <p>Already signed in elsewhere? Open this request in that browser.</p>
            <button
              type="button"
              className={styles.modeLink}
              onClick={async () => {
                const copied = await copy(new URL(callbackUrl, window.location.origin).href);
                setCopyFeedback(copied ? 'Link copied.' : 'Copy the address of this page instead.');
              }}
            >
              Copy Agent access link
            </button>
            <output className="ml-2">{copyFeedback}</output>
          </div>
        )}
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="space-y-2">
            <label htmlFor="username" className="text-sm font-medium">
              Username
            </label>
            <Input
              id="username"
              type="text"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              required
              minLength={registering ? 2 : 1}
              maxLength={32}
              autoCapitalize="none"
              autoComplete="username"
              spellCheck={false}
              className="h-9 pointer-coarse:h-11"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="password" className="text-sm font-medium">
              Password
            </label>
            <Input
              id="password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              minLength={registering ? 6 : 1}
              maxLength={128}
              autoComplete={registering ? 'new-password' : 'current-password'}
              aria-describedby={registering ? 'password-hint' : undefined}
              className="h-9 pointer-coarse:h-11"
            />
            {registering && (
              <p id="password-hint" className="text-xs text-[var(--text-secondary)]">
                Use at least 6 characters.
              </p>
            )}
          </div>

          {registering && (
            <div className="space-y-2">
              <label htmlFor="name" className="text-sm font-medium">
                Display name{' '}
                <span className="font-normal text-[var(--text-secondary)]">(optional)</span>
              </label>
              <Input
                id="name"
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={64}
                autoComplete="name"
                className="h-9 pointer-coarse:h-11"
              />
            </div>
          )}

          {error?.mode === mode && (
            <p
              role="alert"
              className="rounded-md bg-[var(--status-error-muted)] px-3 py-2 text-sm text-[var(--status-error)]"
            >
              {error.message}
            </p>
          )}

          <Button type="submit" disabled={loading} className="h-9 w-full pointer-coarse:h-11">
            {registering
              ? loading
                ? 'Creating account…'
                : 'Create account'
              : loading
                ? 'Signing in…'
                : 'Sign in'}
          </Button>
        </form>
        <p className="mt-4 text-center text-[13px] text-[var(--text-secondary)]">
          {registering ? 'Already have an account?' : 'New to T3X?'}{' '}
          <Link
            href={accountAccessHref(alternateMode, callbackUrl)}
            aria-disabled={loading || undefined}
            onClick={handleModeLink}
            className={`${styles.modeLink} focus-visible:outline-2 focus-visible:outline-[var(--ring)]`}
          >
            {registering ? 'Sign in' : 'Create an account'}
          </Link>
        </p>
      </AccountFormCard>
    </div>
  );
}
