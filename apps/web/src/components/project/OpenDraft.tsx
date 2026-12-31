'use client';

import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import Link from 'next/link';
import { createContext, type ReactNode, useContext } from 'react';
import type { ProjectFiles } from '@/domain/workspaces/projectFiles';
import { type DraftSession, useDraftSession } from '@/hooks/workspaces/useDraftSession';
import type { WorkspaceCandidate } from '@/types/workspaces';
import styles from './AddFiles.module.css';

export type OpenDraftProps = {
  projectId: string;
  branch: string;
  head: string | null;
  workspaces: WorkspaceCandidate[];
  /** This person's draft on the branch. */
  draftHref: string;
};

export interface OpenedDraft {
  files: ProjectFiles;
  schema: WorkspaceAuthoringView['currentSchema'];
  /** Goes up with every change of the draft. */
  revision: number;
  /** Nothing is on its way, so what is shown is what the draft holds. */
  settled: boolean;
  /** Resolves with the revision that holds the change. */
  change: DraftSession['change'];
}

/** The draft that is open while a page is in Edit mode. Null while it opens. */
export const EditSession = createContext<DraftSession | null | undefined>(undefined);

type Children = { children: (draft: OpenedDraft) => ReactNode };

/** Opens this person's draft, or uses the one that Edit mode has open. */
export function OpenDraft(props: OpenDraftProps & Children) {
  const session = useContext(EditSession);
  if (session === undefined) return <OwnDraft {...props} />;
  return <Opened {...props} session={session} />;
}

function OwnDraft(props: OpenDraftProps & Children) {
  return <Opened {...props} session={useDraftSession(props)} />;
}

function Opened({
  session,
  branch,
  draftHref,
  children,
}: OpenDraftProps & Children & { session: DraftSession | null }) {
  if (session?.error)
    return (
      <p role="alert" className={styles.message}>
        {session.error}
      </p>
    );
  if (!session?.view || session.view.current === undefined || session.follow)
    return <output className={styles.message}>Opening your draft…</output>;
  if (session.behind)
    return (
      <p className={styles.message}>
        {session.asks
          ? `${branch} and your draft changed the same value.`
          : `${branch} has newer commits than your draft.`}{' '}
        <Link href={draftHref}>
          {session.asks ? 'Choose which one to keep' : 'Update your draft'}
        </Link>
      </p>
    );
  return children({
    files: session.files,
    schema: session.view.currentSchema,
    revision: session.view.compositionRevision,
    settled: session.settled,
    change: session.change,
  });
}
