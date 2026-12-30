'use client';

import { Check, CirclePlay, Download, Ellipsis, History, Link2, PanelTop } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { StateExportButton } from '@/components/shared/StateExportButton';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { shortHash } from '@/domain/format/formatters';
import { useClipboard } from '@/hooks/shared/useClipboard';
import styles from './StateInspection.module.css';

export function StateVersionActions({
  href,
  shareHref,
  historyHref,
  runsHref,
  projectId,
  commitDigest,
}: {
  href: string;
  shareHref?: string;
  historyHref?: string;
  /** The checks that ran for this version. */
  runsHref?: string;
  projectId: string;
  commitDigest: string;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <StateExportButton
      projectId={projectId}
      commitDigest={commitDigest}
      restoreFocus={() => trigger.current?.focus()}
      renderTrigger={({ open, supported, show }) => (
        <Popover open={menuOpen} onOpenChange={setMenuOpen}>
          <PopoverTrigger asChild>
            <button
              ref={trigger}
              type="button"
              title="Version actions"
              aria-label="Version actions"
              className={styles.versionTrigger}
            >
              <Ellipsis aria-hidden="true" />
            </button>
          </PopoverTrigger>
          <PopoverContent
            aria-label="Version actions"
            align="end"
            collisionPadding={12}
            className={styles.versionMenu}
            onCloseAutoFocus={(event) => {
              if (open) event.preventDefault();
            }}
          >
            <h2>
              Version <code title={commitDigest}>{shortHash(commitDigest)}</code>
            </h2>
            {historyHref && (
              <div>
                <Link href={historyHref}>
                  <History aria-hidden="true" /> History
                </Link>
              </div>
            )}
            {runsHref && (
              <div>
                <Link prefetch={false} href={runsHref}>
                  <CirclePlay aria-hidden="true" /> Checks of this version
                </Link>
              </div>
            )}
            <CopyVersionLink href={href} />
            {shareHref && (
              <div>
                <Link href={shareHref} prefetch={false}>
                  <PanelTop aria-hidden="true" /> Open share card
                </Link>
                <p>Preview this version in Workspace and download the card as HTML or PNG.</p>
              </div>
            )}
            <div>
              <button
                type="button"
                aria-haspopup="dialog"
                disabled={!supported}
                onClick={() => {
                  setMenuOpen(false);
                  show();
                }}
              >
                <Download aria-hidden="true" /> Export State
              </button>
              <p>
                {supported
                  ? 'A plain file, the full State, or both State and schema.'
                  : 'Full export is unavailable for this revision.'}
              </p>
            </div>
          </PopoverContent>
        </Popover>
      )}
    />
  );
}

function CopyVersionLink({ href }: { href: string }) {
  const { copy } = useClipboard();
  const [status, setStatus] = useState<'idle' | 'pending' | 'copied' | 'failed'>('idle');
  const link = new URL(href, window.location.origin).href;
  const copyLink = async () => {
    setStatus('pending');
    setStatus((await copy(link)) ? 'copied' : 'failed');
  };
  return (
    <div>
      <button type="button" disabled={status === 'pending'} onClick={copyLink}>
        {status === 'copied' ? <Check aria-hidden="true" /> : <Link2 aria-hidden="true" />}
        Copy version link
      </button>
      <p>Opens this exact commit. Recipients need repository access.</p>
      {status === 'copied' ? <output>Version link copied.</output> : null}
      {status === 'failed' ? (
        <div>
          <p role="alert">Could not copy. Select the link to copy it manually.</p>
          <input
            type="text"
            readOnly
            aria-label="Version link"
            value={link}
            onFocus={(event) => event.currentTarget.select()}
          />
        </div>
      ) : null}
    </div>
  );
}
