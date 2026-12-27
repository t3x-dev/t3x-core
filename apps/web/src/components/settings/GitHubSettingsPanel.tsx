'use client';

import { ChevronRight, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatUserFacingError } from '@/domain/format/errors';
import { useGitHubConnection } from '@/hooks/settings/useGitHubConnection';
import styles from './ProfileSettingsPanel.module.css';

const TOKEN_PAGE = 'https://github.com/settings/personal-access-tokens/new';

export function GitHubSettingsPanel() {
  const { connection, busy, error, load, connect, disconnect } = useGitHubConnection();
  const [token, setToken] = useState('');
  return (
    <div className={styles.page}>
      <div className={styles.inner}>
        <nav className={styles.breadcrumb} aria-label="Breadcrumb">
          <Link href="/settings" draggable={false}>
            Settings
          </Link>
          <ChevronRight size={16} aria-hidden="true" />
          <h1 aria-current="page">GitHub</h1>
        </nav>
        {!connection && busy && (
          <div className={styles.loading}>
            <Loader2 size={22} className={styles.spin} />
            Loading connection
          </div>
        )}
        {error !== undefined && (
          <div className={styles.error} role="alert">
            <span>{formatUserFacingError(error, 'GitHub could not be reached.')}</span>
            {!connection && (
              <button type="button" onClick={() => void load()}>
                Retry
              </button>
            )}
          </div>
        )}
        {connection && (
          <section className={styles.card} aria-labelledby="github-connection">
            <div className={styles.identity}>
              <div className={styles.identityText}>
                <h2 id="github-connection">
                  {connection.connected
                    ? `Connected as ${connection.login}`
                    : 'Private repositories'}
                </h2>
                <p>
                  Workspace chat reads public GitHub without this. Add a key if you also want it to
                  read your private repositories or prepare changes. Nothing is sent to GitHub until
                  you press the button on its card.
                </p>
              </div>
            </div>
            {connection.connected ? (
              <Button variant="outline" disabled={busy} onClick={() => void disconnect()}>
                Disconnect
              </Button>
            ) : (
              <form
                onSubmit={async (event) => {
                  event.preventDefault();
                  if (await connect(token.trim())) setToken('');
                }}
              >
                <div className={styles.formGrid}>
                  <label>
                    GitHub key (personal access token)
                    <Input
                      type="password"
                      autoComplete="off"
                      spellCheck={false}
                      value={token}
                      onChange={(event) => setToken(event.target.value)}
                    />
                  </label>
                  <div>
                    <Button type="submit" disabled={busy || !token.trim()}>
                      {busy ? 'Checking…' : 'Connect'}
                    </Button>
                  </div>
                </div>
                <p className="mt-3 text-sm text-[var(--text-secondary)]">
                  <a className={styles.link} href={TOKEN_PAGE} target="_blank" rel="noreferrer">
                    Create a key on GitHub
                  </a>{' '}
                  for only the repositories you want to use here. Give it read access to Contents,
                  Issues, Pull requests and Checks. Add write access to the first three only if you
                  want to send changes. T3X stores it encrypted and never shows it again.
                </p>
              </form>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
