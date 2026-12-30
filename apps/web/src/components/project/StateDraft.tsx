'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ChangeRow, ChangeRows } from '@/components/changes/ChangeRow';
import { DraftStory } from '@/components/changes/DraftStory';
import { Button } from '@/components/ui/button';
import { authoringSemanticPath } from '@/domain/workspaces/authoringSemanticPath';
import { composeDraftChangeCards } from '@/domain/workspaces/composeDraftChanges';
import { proposalChanges } from '@/domain/workspaces/proposalChanges';
import { useStateDraft } from '@/hooks/workspaces/useStateDraft';
import type { WorkspaceCandidate } from '@/types/workspaces';
import since from './StateSince.module.css';

const SHOWN = 5;
const semantic = (path: string) => authoringSemanticPath(path) || path;

/** What waits in this person's draft, change by change. It is decided in the review, not here. */
export function StateDraft({
  workspace,
  reviewHref,
  repositoryPath,
}: {
  workspace: WorkspaceCandidate;
  reviewHref: string;
  repositoryPath?: string;
}) {
  const [all, setAll] = useState(false);
  const [opened, setOpened] = useState<string>();
  const view = useStateDraft(workspace);
  const rows = useMemo(
    () =>
      view && view.hasChanges !== false
        ? proposalChanges(
            composeDraftChangeCards(view.netDiff, view.base, view.current, view.moves)
          ).rows
        : [],
    [view]
  );
  if (!view || view.hasChanges === false) return null;
  const { refHead, refName } = view.basis;
  return (
    <section aria-label="Your draft" className={since.since}>
      <header>
        <div>
          <h2>Your draft</h2>
          <p>
            {rows.length ? `${rows.length} ${rows.length === 1 ? 'change' : 'changes'}` : 'Changes'}{' '}
            not committed yet
          </p>
        </div>
        <Button asChild size="sm">
          <Link href={reviewHref}>Review</Link>
        </Button>
      </header>
      {rows.length > 0 && (
        <ChangeRows label="Changes in your draft">
          {(all ? rows : rows.slice(0, SHOWN)).map((row) => (
            <ChangeRow
              key={row.key}
              kind={row.kind}
              crumbs={row.crumbs}
              before={row.before}
              after={row.after}
              expanded={opened === row.key}
              toggleLabel={row.crumbs.join(', ')}
              onToggle={() => setOpened(opened === row.key ? undefined : row.key)}
            >
              <DraftStory
                base={
                  refHead
                    ? {
                        projectId: workspace.projectId,
                        repositoryPath,
                        head: refHead,
                        branch: refName,
                      }
                    : undefined
                }
                path={semantic(row.path)}
                beforePath={row.beforePath === undefined ? undefined : semantic(row.beforePath)}
                added={row.kind === 'added'}
                after={row.after}
              />
            </ChangeRow>
          ))}
        </ChangeRows>
      )}
      {rows.length > SHOWN && (
        <button type="button" className={since.more} onClick={() => setAll((value) => !value)}>
          {all ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      )}
    </section>
  );
}
