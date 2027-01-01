'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { SchemaContentPreparationDialog } from '@/components/schemas/SchemaContentPreparationDialog';
import { SaveBar } from '@/components/shared/SaveBar';
import { formatUserFacingError } from '@/domain/format/errors';
import type { PlannedEdit } from '@/domain/project/plannedEdit';
import { composeDraftChangeCards } from '@/domain/workspaces/composeDraftChanges';
import { proposalChanges } from '@/domain/workspaces/proposalChanges';
import { changeMessage } from '@/domain/workspaces/reviewTitle';
import { type DraftSession, useDraftSession } from '@/hooks/workspaces/useDraftSession';
import { useCommitOnce, useSaveDraft } from '@/hooks/workspaces/useSaveDraft';
import type { OpenDraftProps } from './OpenDraft';

const CURRENT_SCHEMA = { kind: 'current' } as const;

/** What the card with the open value still holds back from the draft. */
export type Unsaved = 'saving' | 'open' | null;

/** Keeps this person's draft open while State is in Edit mode, and saves all of it at once. */
export function StateEditBar({
  draft,
  branches,
  onNewBranch,
  needsPullRequest,
  restore,
  fill,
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
  /** The draft starts with the content of this older commit. */
  restore?: PlannedEdit['restore'];
  /** Begins with the list of what the schema asks for. */
  fill?: boolean;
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
  const restoring = useRestoredContent(session, restore, setTitle);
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
  const [filling, setFilling] = useState(!!fill);
  // The schema can be the only thing that changed.
  const count = changes?.total || (view?.schemaHasChanges ? 1 : 0);
  return (
    <>
      <SaveBar
        branch={draft.branch}
        branches={branches}
        requestHref={needsPullRequest ? reviewHref : undefined}
        onNewBranch={view && settled && !restoring.busy ? onNewBranch : undefined}
        changes={count}
        title={title}
        suggestedTitle={changes ? changeMessage(changes, view?.schemaHasChanges) : ''}
        onTitleChange={setTitle}
        onSave={() => setAsked('save')}
        onLeave={() => setAsked('leave')}
        onDiscard={changes?.total ? () => setAsked('discard') : undefined}
        saving={saving || asked === 'save' || asked === 'discard' || discarded}
        blocked={unsaved === 'open' || session.behind || !!session.error || restoring.busy}
      >
        {restoring.busy ? (
          <span>Going back to commit {restore?.label}…</span>
        ) : session.behind && !session.follow ? (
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
            ) : problem.missing ? (
              <button type="button" onClick={() => setFilling(true)}>
                Fill it in
              </button>
            ) : problem.review ? (
              <Link href={reviewHref}>See why</Link>
            ) : null}
          </p>
        ) : restoring.message ? (
          <span role="alert">{restoring.message}</span>
        ) : undefined}
      </SaveBar>
      {commit ? <Commit key={commit.snapshotId} {...commit} /> : null}
      {filling && view && session.settled && !session.behind ? (
        <SchemaContentPreparationDialog
          projectId={workspace.projectId}
          workspaceId={workspace.id}
          revision={view.workspaceRevision}
          target={CURRENT_SCHEMA}
          next="draft"
          open
          onOpenChange={setFilling}
          onPrepared={async () => {
            await session.reload();
          }}
        />
      ) : null}
    </>
  );
}

/** Going back never touches what is already in the draft. It waits until the draft is empty. */
function useRestoredContent(
  session: DraftSession,
  restore: PlannedEdit['restore'],
  onTitle: (title: string) => void
) {
  const [state, setState] = useState<'waiting' | 'sent' | 'done'>(restore ? 'waiting' : 'done');
  const [message, setMessage] = useState<string>();
  /** Why the old content does not fit the Schema of today. */
  const [misfit, setMisfit] = useState<string>();
  const cleared = useRef(false);
  const { view, settled, behind, error, discard, restore: fill } = session;
  useEffect(() => {
    if (!restore || state !== 'waiting' || !view || !settled || behind || error) return;
    if (view.hasChanges !== false) {
      setState('done');
      setMessage(
        `Your draft already has changes. Save or discard them, then go back to commit ${restore.label} again.`
      );
      return;
    }
    // Changes that were taken back by hand still count as steps of this draft.
    if (view.compositionRevision > 0) {
      if (!cleared.current) void discard();
      cleared.current = true;
      return;
    }
    setState('sent');
    fill(restore.commit)
      .then(({ kind, issues }) => {
        if (kind === 'no_change') {
          setMessage(`Commit ${restore.label} has the same content.`);
          return;
        }
        onTitle(`Go back to commit ${restore.label}`);
        if (issues?.length)
          setMisfit(
            `Commit ${restore.label} does not fit the Schema of today. ${issues[0].message.replace(/\.?$/, '.')}${issues.length > 1 ? ` ${issues.length - 1} more.` : ''} Change it here before you save.`
          );
      })
      .catch((cause) => setMessage(formatUserFacingError(cause, 'The content was not restored.')))
      .finally(() => setState('done'));
  }, [restore, state, view, settled, behind, error, discard, fill, onTitle]);
  // Going back is the first step of the draft. After the next one, Save checks the content again.
  const untouched = view?.compositionRevision === 1;
  return { busy: state !== 'done' && !error, message: message ?? (untouched ? misfit : undefined) };
}

function Commit(props: Parameters<typeof useCommitOnce>[0]) {
  useCommitOnce(props);
  return null;
}
