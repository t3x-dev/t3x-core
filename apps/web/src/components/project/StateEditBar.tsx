'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { SaveBar } from '@/components/shared/SaveBar';
import { composeDraftChangeCards } from '@/domain/workspaces/composeDraftChanges';
import { proposalChanges } from '@/domain/workspaces/proposalChanges';
import { changeMessage } from '@/domain/workspaces/reviewTitle';
import { type DraftSession, useDraftSession } from '@/hooks/workspaces/useDraftSession';
import { useCommitOnce, useSaveDraft } from '@/hooks/workspaces/useSaveDraft';
import type { OpenDraftProps } from './OpenDraft';

/** What the card with the open value still holds back from the draft. */
export type Unsaved = 'saving' | 'open' | null;

/** Keeps this person's draft open while State is in Edit mode, and saves all of it at once. */
export function StateEditBar({
  draft,
  branches,
  onNewBranch,
  needsPullRequest,
  unsaved,
  reviewHref,
  onSession,
  onLeave,
  onSaved,
}: {
  draft: OpenDraftProps;
  branches?: string[];
  /** Makes a branch and goes on editing there. */
  onNewBranch?: (name: string) => Promise<void>;
  /** This branch takes changes only through a pull request, so editing starts with a branch. */
  needsPullRequest?: boolean;
  unsaved: Unsaved;
  reviewHref: string;
  onSession: (session: DraftSession | null) => void;
  onLeave: () => void;
  onSaved: (commit: string) => void;
}) {
  const session = useDraftSession(draft);
  useEffect(() => onSession(session), [onSession, session]);
  useEffect(() => () => onSession(null), [onSession]);
  const { view, workspace } = session;
  const [title, setTitle] = useState('');
  const changes = useMemo(
    () =>
      view && view.hasChanges !== false
        ? proposalChanges(
            composeDraftChangeCards(view.netDiff, view.base, view.current, view.moves)
          )
        : undefined,
    [view]
  );
  const { save, reset, saving, problem, commit } = useSaveDraft({
    projectId: workspace.projectId,
    workspaceId: workspace.id,
    onSaved,
  });
  const revision = view?.compositionRevision;
  useEffect(() => {
    if (revision !== undefined) reset();
  }, [revision, reset]);
  // Pressing Save also ends the typing. What was typed last belongs to this save.
  const [asked, setAsked] = useState<'save' | 'leave' | 'discard'>();
  const settled = session.settled && unsaved === null;
  useEffect(() => {
    if (!asked) return;
    // What cannot go into the draft is given up with the rest.
    if (asked === 'discard') {
      if (!session.settled || unsaved === 'saving') return;
      setAsked(undefined);
      setDiscarded(true);
      void session.discard();
      return;
    }
    const stopped = unsaved === 'open' || !!session.error;
    if (!stopped && (!settled || !view)) return;
    setAsked(undefined);
    if (asked === 'leave') onLeave();
    else if (!stopped && view) void save(view, title);
  }, [asked, settled, unsaved, session.error, view, title, save, onLeave]);
  // The page goes back to how it was before Edit.
  const [discarded, setDiscarded] = useState(false);
  const empty = changes?.total === 0 || view?.hasChanges === false;
  useEffect(() => {
    if (!discarded) return;
    if (session.error) setDiscarded(false);
    else if (empty) onLeave();
  }, [discarded, empty, session.error, onLeave]);
  // The schema can be the only thing that changed.
  const count = changes?.total || (view?.schemaHasChanges ? 1 : 0);
  return (
    <>
      <SaveBar
        branch={draft.branch}
        branches={branches}
        requestHref={needsPullRequest ? reviewHref : undefined}
        onNewBranch={view && settled ? onNewBranch : undefined}
        changes={count}
        title={title}
        suggestedTitle={changes ? changeMessage(changes, view?.schemaHasChanges) : ''}
        onTitleChange={setTitle}
        onSave={() => setAsked('save')}
        onLeave={() => setAsked('leave')}
        onDiscard={changes?.total ? () => setAsked('discard') : undefined}
        saving={saving || asked === 'save' || asked === 'discard' || discarded}
        blocked={unsaved === 'open' || session.behind || !!session.error}
      >
        {session.behind && !session.follow ? (
          <span>
            {session.asks
              ? `${draft.branch} and your draft changed the same value.`
              : `${draft.branch} has newer commits.`}{' '}
            <Link href={draft.draftHref}>
              {session.asks ? 'Choose which one to keep' : 'Update your draft'}
            </Link>
          </span>
        ) : unsaved === 'open' && count ? (
          <span>Finish what you are changing first.</span>
        ) : problem?.pullRequest && !saving ? (
          <p role="alert">
            {draft.branch} takes changes through a pull request.{' '}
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
        ) : undefined}
      </SaveBar>
      {commit ? <Commit key={commit.snapshotId} {...commit} /> : null}
    </>
  );
}

function Commit(props: Parameters<typeof useCommitOnce>[0]) {
  useCommitOnce(props);
  return null;
}
