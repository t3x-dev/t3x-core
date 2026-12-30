'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { composeDraftChangeCards } from '@/domain/workspaces/composeDraftChanges';
import { draftFileChanges } from '@/domain/workspaces/draftFileChanges';
import { proposalChanges } from '@/domain/workspaces/proposalChanges';
import { getWorkspaceYOpsRootKey } from '@/domain/workspaces/yopsPaths';
import { useStateDraft } from '@/hooks/workspaces/useStateDraft';
import type { WorkspaceCandidate } from '@/types/workspaces';
import styles from './StateDraft.module.css';
import since from './StateSince.module.css';

const SHOWN = 5;
const count = (value: number, one: string) => `${value} ${one}${value === 1 ? '' : 's'}`;

/** What waits in this person's draft. It is decided in the review, not here. */
export function StateDraft({
  workspace,
  reviewHref,
  onEdit,
}: {
  workspace: WorkspaceCandidate;
  reviewHref: string;
  /** Opens one file to type in. */
  onEdit?: (path: string) => void;
}) {
  const [all, setAll] = useState(false);
  const view = useStateDraft(workspace);
  const draft = useMemo(() => {
    if (!view || view.hasChanges === false) return null;
    const { files, other } = draftFileChanges(
      view,
      getWorkspaceYOpsRootKey(workspace.schemaBindings)
    );
    const values = other
      ? proposalChanges(composeDraftChangeCards(view.netDiff, view.base, view.current, view.moves))
          .total
      : 0;
    return { files, values };
  }, [view, workspace.schemaBindings]);
  if (!draft) return null;
  const { files, values } = draft;
  const shown = all ? files : files.slice(0, SHOWN);
  const summary = files.length
    ? `${count(files.length, 'file')}${values ? ' and other values' : ''}`
    : values
      ? count(values, 'change')
      : 'Changes';
  return (
    <section aria-label="Your draft" className={since.since}>
      <header>
        <div>
          <h2>Your draft</h2>
          <p>{summary} not committed yet</p>
        </div>
        <Button asChild size="sm">
          <Link href={reviewHref}>Review</Link>
        </Button>
      </header>
      {files.length > 0 && (
        <ul className={styles.files} aria-label="Files in your draft">
          {shown.map(({ path, kind, from }) => (
            <li key={path} data-kind={kind}>
              {onEdit && kind !== 'Deleted' ? (
                <button type="button" title="Edit" onClick={() => onEdit(path)}>
                  {path}
                </button>
              ) : (
                <span>{path}</span>
              )}
              <span title={from ? `From ${from}` : undefined}>{kind}</span>
            </li>
          ))}
        </ul>
      )}
      {files.length > shown.length && (
        <button type="button" className={since.more} onClick={() => setAll(true)}>
          Show {files.length - shown.length} more
        </button>
      )}
    </section>
  );
}
