'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { composeDraftChangeCards } from '@/domain/workspaces/composeDraftChanges';
import { proposalChanges } from '@/domain/workspaces/proposalChanges';
import { useStateDraft } from '@/hooks/workspaces/useStateDraft';
import type { WorkspaceCandidate } from '@/types/workspaces';
import styles from './StateLine.module.css';

/** Points to this person's draft. Its changes are read and decided there, not here. */
export function StateDraft({
  workspace,
  reviewHref,
}: {
  workspace: WorkspaceCandidate;
  reviewHref: string;
}) {
  const view = useStateDraft(workspace);
  const count = useMemo(
    () =>
      view && view.hasChanges !== false
        ? proposalChanges(
            composeDraftChangeCards(view.netDiff, view.base, view.current, view.moves)
          ).rows.length
        : 0,
    [view]
  );
  if (!view || view.hasChanges === false) return null;
  return (
    <section aria-label="Your draft" className={styles.line}>
      <p>
        You have a draft
        {count > 0 && (
          <>
            {' '}
            with <strong>{`${count} ${count === 1 ? 'change' : 'changes'}`}</strong>
          </>
        )}
        . Only you see it.
      </p>
      <Button asChild size="sm" variant="canvas-outline">
        <Link href={reviewHref}>Open draft</Link>
      </Button>
    </section>
  );
}
