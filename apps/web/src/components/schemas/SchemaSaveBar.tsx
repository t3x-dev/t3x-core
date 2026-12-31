'use client';

import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import Link from 'next/link';
import { type ReactNode, useMemo, useState } from 'react';
import { SaveBar } from '@/components/shared/SaveBar';
import type { NamedChange } from '@/domain/changes/changePresentation';
import { schemaSave } from '@/domain/schemas/schemaSave';
import { useCommitOnce, type useSaveDraft } from '@/hooks/workspaces/useSaveDraft';

/** The end of editing a schema. The schema and the values of the draft become one commit. */
export function SchemaSaveBar({
  changes,
  hidden,
  view,
  branch,
  branches,
  onNewBranch,
  needsPullRequest,
  busy,
  blocked,
  notice,
  draftHref,
  reviewHref,
  commit,
  onSave,
  onLeave,
  onDiscard,
}: {
  /** How the schema on the page differs from the committed one. */
  changes: readonly NamedChange[];
  /** Something waits in the draft, even if no row and no value differs. */
  hidden: boolean;
  view?: WorkspaceAuthoringView;
  branch: string;
  branches?: string[];
  onNewBranch?: (name: string) => Promise<void>;
  /** This branch takes changes only through a pull request, so editing starts with a branch. */
  needsPullRequest?: boolean;
  busy: boolean;
  /** Nothing can be saved in this state. */
  blocked: boolean;
  /** Why, or what the page is doing with the last edit. */
  notice?: ReactNode;
  draftHref: string;
  reviewHref: string;
  commit: Pick<ReturnType<typeof useSaveDraft>, 'saving' | 'problem' | 'commit'>;
  /** The title a person typed, or nothing. The save then names itself, with every value in it. */
  onSave: (title: string) => void;
  onLeave: () => void;
  /** Asks, then takes the schema back to how it was. */
  onDiscard?: () => void;
}) {
  const [title, setTitle] = useState('');
  const { count, suggestedTitle } = useMemo(
    () => schemaSave(changes, view, hidden),
    [changes, view, hidden]
  );
  const behind = view?.synchronization?.required === true;
  const { problem } = commit;
  const saving = busy || commit.saving;
  return (
    <>
      <SaveBar
        branch={branch}
        branches={branches}
        requestHref={needsPullRequest ? reviewHref : undefined}
        onNewBranch={onNewBranch}
        changes={count}
        title={title}
        suggestedTitle={suggestedTitle}
        onTitleChange={setTitle}
        onSave={() => onSave(title.trim())}
        onLeave={onLeave}
        onDiscard={onDiscard}
        discardAsks
        saving={saving}
        blocked={blocked || behind}
      >
        {behind ? (
          <span>
            {branch} has newer commits. <Link href={draftHref}>Open your draft</Link> to bring them
            in.
          </span>
        ) : problem?.pullRequest && !saving ? (
          <p role="alert">
            {branch} takes changes through a pull request.{' '}
            <Link href={reviewHref}>Open a pull request</Link>
          </p>
        ) : problem && !saving ? (
          <p role="alert">
            {problem.message.replace(/\.?$/, '.')}{' '}
            {problem.retry ? (
              <button type="button" onClick={problem.retry}>
                Check again
              </button>
            ) : problem.review ? (
              <Link href={reviewHref}>See why</Link>
            ) : null}
          </p>
        ) : (
          notice
        )}
      </SaveBar>
      {commit.commit ? <Commit key={commit.commit.snapshotId} {...commit.commit} /> : null}
    </>
  );
}

function Commit(props: Parameters<typeof useCommitOnce>[0]) {
  useCommitOnce(props);
  return null;
}
