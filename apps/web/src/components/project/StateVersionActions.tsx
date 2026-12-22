'use client';

import { Check, Ellipsis, Link2 } from 'lucide-react';
import { useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { shortHash } from '@/domain/format/formatters';
import { useClipboard } from '@/hooks/shared/useClipboard';
import styles from './StateInspection.module.css';

export function StateVersionActions({
  href,
  commitDigest,
}: {
  href: string;
  commitDigest: string;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" title="Version actions">
          <Ellipsis aria-hidden="true" /> Version actions
        </button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Version actions"
        align="end"
        collisionPadding={12}
        className={styles.versionMenu}
      >
        <h2>
          Version <code title={commitDigest}>{shortHash(commitDigest)}</code>
        </h2>
        <CopyVersionLink href={href} />
      </PopoverContent>
    </Popover>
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
