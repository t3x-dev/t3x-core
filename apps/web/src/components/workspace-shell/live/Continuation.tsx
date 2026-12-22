import type {
  WorkspaceReconciliationPreparation as Preview,
  WorkspaceReconciliationResolution,
} from '@t3x-dev/api-client';
import { ArrowUpRight, GitCompareArrows } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useContext, useEffect, useRef, useState } from 'react';
import { StateValueReader } from '@/components/project/StateValueReader';
import { WorkspaceReconciliationResolver } from '@/components/workspaces/WorkspaceReconciliationResolver';
import { shortHash } from '@/domain/format/formatters';
import { comparisonHref } from '@/domain/project/historyLocation';
import { stateVersionHref } from '@/domain/project/objectLocation';
import {
  getCanonicalRepositoryPath,
  getProjectIdHistoryPath,
  getProjectIdRepoPath,
  workspaceShellLocation,
} from '@/domain/project/repoPath';
import { composeDraftChangeCards } from '@/domain/workspaces/composeDraftChanges';
import { useWorkspaceFlow } from '@/hooks/workspaces/useWorkspaceFlow';
import type { WorkspaceCandidate } from '@/types/workspaces';
import type { Tool } from '../shell';
import { ToolCard } from '../ToolCard';
import { useReadingPosition } from '../useReadingPosition';
import styles from './Editing.module.css';
import { LiveEditing } from './FieldEditor';
import { LiveDraft } from './LiveDraft';
import { ChangeRows } from './ReadCards';
import ui from './RichMessage.module.css';

export function StateLink({ candidate, hash }: { candidate: WorkspaceCandidate; hash: string }) {
  const repository = getCanonicalRepositoryPath(usePathname());
  const href = stateVersionHref(
    repository,
    { project_id: candidate.projectId, hash, branch: candidate.targetBranch },
    'overview'
  );
  return (
    <Link prefetch={false} href={href} className={ui.link} title={hash}>
      View {shortHash(hash)} in State <ArrowUpRight aria-hidden="true" size={14} />
    </Link>
  );
}

function CommitLink({ candidate, hash }: { candidate: WorkspaceCandidate; hash: string }) {
  const repositoryPath = getCanonicalRepositoryPath(usePathname());
  const { projectId, targetBranch: branch } = candidate;
  const href = getProjectIdHistoryPath(projectId, {
    repositoryPath,
    branch,
    commit: hash,
    returnTo: workspaceShellLocation(repositoryPath ?? getProjectIdRepoPath(projectId), branch),
  });
  return (
    <Link prefetch={false} href={href} title={hash} className={ui.link}>
      Result commit <code>{shortHash(hash)}</code>
      <ArrowUpRight aria-hidden="true" size={14} />
    </Link>
  );
}

export function ContinueDraft({
  candidate,
  head,
  canEdit,
  onContinue,
  refresh,
}: {
  candidate: WorkspaceCandidate;
  head: string | null;
  canEdit: boolean;
  onContinue: (draft: WorkspaceCandidate) => void;
  refresh: () => void;
}) {
  const { continueAtHead } = useWorkspaceFlow();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  async function start() {
    if (!canEdit || !head || request.current) return;
    if (candidate.authoringLedger) return onContinue(candidate);
    const ticket = new AbortController();
    request.current = ticket;
    setBusy(true);
    try {
      const draft = await continueAtHead(candidate, head, ticket.signal);
      if (!ticket.signal.aborted) onContinue(draft);
    } catch (cause) {
      if (!ticket.signal.aborted)
        setError(
          cause instanceof Error
            ? cause.message
            : 'Could not verify the new draft. Reload before continuing.'
        );
    } finally {
      if (!ticket.signal.aborted) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <>
      {candidate.lastCommitHash && (
        <>
          <CommitLink candidate={candidate} hash={candidate.lastCommitHash} />
          <StateLink candidate={candidate} hash={candidate.lastCommitHash} />
        </>
      )}
      <p>
        {head ? (
          <>
            Continue on <strong>{candidate.targetBranch}</strong> from{' '}
            <code>{shortHash(head)}</code>.
          </>
        ) : (
          'The current branch head is unavailable.'
        )}
      </p>
      {error && <p role="alert">{error}</p>}
      {error || !head ? (
        <button
          className={ui.link}
          type="button"
          onClick={() => {
            setError(undefined);
            refresh();
          }}
        >
          Reload workspace
        </button>
      ) : canEdit ? (
        <button type="button" className={ui.primary} disabled={busy} onClick={() => void start()}>
          {busy ? 'Opening draft…' : 'Continue on ' + candidate.targetBranch}
        </button>
      ) : (
        <p>Editing requires write access.</p>
      )}
    </>
  );
}

export function CommitNext({ hash, reviewedRevision }: { hash: string; reviewedRevision: number }) {
  const { candidate, canEdit, commit, working, activity } = useContext(LiveDraft)!;
  const { open, saving, dirty } = useContext(LiveEditing)!;
  const [error, setError] = useState<string>();
  const current = useRef(true);
  useEffect(() => {
    current.current = true;
    return () => {
      current.current = false;
    };
  }, []);
  async function resume() {
    setError(undefined);
    const next = await activity.loadLatest().catch(() => undefined);
    if (!current.current) return;
    if (
      !next ||
      next.basis.refName !== candidate.targetBranch ||
      next.workspaceRevision <= reviewedRevision
    ) {
      setError('Commit recorded. Refresh the draft to continue.');
      return;
    }
    open(next.synchronization?.required ? 'sync' : 'edit');
  }
  return (
    <>
      <CommitLink candidate={candidate} hash={hash} />
      <StateLink candidate={candidate} hash={hash} />
      <button type="button" className={ui.link} onClick={() => open(commit(hash))}>
        View commit changes
      </button>
      {canEdit &&
        (dirty || saving.frozen ? (
          <button type="button" className={ui.link} onClick={() => open('save')}>
            {saving.frozen ? 'Check save status' : 'Review local changes'}
          </button>
        ) : (
          <button
            type="button"
            className={ui.link}
            disabled={activity.loading || working}
            onClick={() => void resume()}
          >
            Continue on {candidate.targetBranch}
          </button>
        ))}
      {error && <p role="alert">{error}</p>}
    </>
  );
}

export function syncTool(required = false): Tool {
  return {
    id: 'sync',
    label: 'Branch changes',
    icon: GitCompareArrows,
    tone: 'blue',
    entries: [
      {
        section: required ? 'current' : 'more',
        keywords: 'sync branch compare synchronize baseline',
      },
    ],
    render: () => <BranchChanges />,
  };
}

export function BranchComparison({ preview }: { preview: Preview }) {
  const { base, theirs, schemaBase, schemaTheirs } = preview;
  const changes = composeDraftChangeCards(
    [{ nodeId: 'root', path: '', before: base, after: theirs }],
    base,
    theirs
  );
  return (
    <>
      <h3>Changes on {preview.refName}</h3>
      <ChangeRows cards={changes} />
      {schemaBase &&
        schemaTheirs &&
        (schemaBase.status !== schemaTheirs.status ||
          schemaBase.schemaHash !== schemaTheirs.schemaHash) && (
          <details>
            <summary>Schema changes</summary>
            <p>Base · {schemaBase.status}</p>
            <StateValueReader value={schemaBase.definition} compact />
            <p>Branch · {schemaTheirs.status}</p>
            <StateValueReader value={schemaTheirs.definition} compact />
          </details>
        )}
    </>
  );
}

function BranchChanges() {
  const repositoryPath = getCanonicalRepositoryPath(usePathname());
  const { candidate, view, canEdit, working, activity, reconciliation } = useContext(LiveDraft)!;
  const { dirty, saving, open } = useContext(LiveEditing)!;
  const position = useReadingPosition();
  const [selected, setSelected] = useState<Preview>();
  const [done, setDone] = useState(false);
  const {
    reconciliationPreview: preview,
    reconciliationDeciding,
    reconciling,
    newActivity,
  } = activity;
  const sync = (newActivity ?? view).synchronization;
  const moved = sync?.required;
  const blocked =
    working || activity.loading || reconciliationDeciding || reconciling || saving.frozen || dirty;
  const stale =
    selected &&
    (selected !== preview ||
      selected.workspaceRevision !== view.workspaceRevision ||
      selected.baseHead !== view.basis.refHead ||
      selected.refName !== view.basis.refName ||
      selected.currentRefHead !== sync?.currentRefHead ||
      !!newActivity);
  async function inspect() {
    setDone(false);
    setSelected(undefined);
    const result = await activity.prepareReconciliation();
    if (result) setSelected(result);
  }
  async function apply(resolutions?: WorkspaceReconciliationResolution[]) {
    if (!canEdit || !selected || stale || blocked) return;
    const success = await reconciliation.run(resolutions ? 'resolve' : 'adopt', resolutions);
    if (success) {
      setSelected(undefined);
      setDone(true);
    }
  }
  const label = (hash?: string | null) =>
    hash ? shortHash(hash) : hash === null ? 'Empty' : 'Unknown';
  return (
    <ToolCard
      action={
        <div className={styles.actions}>
          {reconciliation.restoreError ? (
            <button type="button" className={ui.link} onClick={reconciliation.retryRestore}>
              Retry session check
            </button>
          ) : reconciliation.pending?.action === 'reset_content' ? (
            <button type="button" className={ui.link} onClick={() => open('manage')}>
              Review reset
            </button>
          ) : reconciliation.pending ? (
            <>
              <span>
                Sync unconfirmed. Retrying submits the original choice for Workspace r
                {reconciliation.pending.expected_workspace_revision}.
              </span>
              <button
                type="button"
                className={ui.primary}
                disabled={!canEdit || reconciliation.busy || !!dirty || saving.frozen}
                onClick={() =>
                  void reconciliation.retry().then((ok) => {
                    if (ok) {
                      setDone(true);
                      setSelected(undefined);
                    }
                  })
                }
              >
                Retry original sync
              </button>
            </>
          ) : dirty || saving.frozen ? (
            <>
              <span>Check local edits before syncing.</span>
              <button type="button" className={ui.link} onClick={() => open('save')}>
                {saving.frozen ? 'Check save status' : 'Review local changes'}
              </button>
            </>
          ) : newActivity ||
            activity.error ||
            activity.awaitingPublishRefresh ||
            !moved ||
            stale ? (
            <button
              type="button"
              className={ui.link}
              disabled={blocked}
              onClick={() => {
                setSelected(undefined);
                setDone(false);
                activity.refresh();
              }}
            >
              Refresh draft
            </button>
          ) : !selected ? (
            <button
              type="button"
              className={ui.primary}
              disabled={blocked}
              onClick={() => void inspect()}
            >
              {reconciling ? 'Comparing…' : 'Preview branch changes'}
            </button>
          ) : canEdit && !selected.conflicts.length ? (
            <button
              type="button"
              className={ui.primary}
              disabled={blocked}
              onClick={() => void apply()}
            >
              {reconciliationDeciding ? 'Syncing…' : 'Keep my edits and sync'}
            </button>
          ) : null}
        </div>
      }
    >
      <div className={ui.reader} ref={position}>
        <div>
          <h2>
            <GitCompareArrows aria-hidden="true" size={20} />
            Branch changes
          </h2>
          <p className={ui.identity}>
            Draft base {label(selected ? selected.baseHead : view.basis.refHead)} →{' '}
            {candidate.targetBranch}{' '}
            {label(selected ? selected.currentRefHead : sync?.currentRefHead)}
          </p>
          {done && <output>{activity.notice}</output>}
          {reconciliation.error && <p role="alert">{reconciliation.error}</p>}
          {(activity.error || activity.reconciliationError) && (
            <p role="alert">{activity.error || activity.reconciliationError}</p>
          )}
          {stale || newActivity ? (
            <p role="alert">The draft or branch changed. Load it again before syncing.</p>
          ) : !moved ? (
            <p>
              {sync
                ? 'The draft is based on the current branch head.'
                : 'Refresh the draft to check the latest commit.'}
            </p>
          ) : (
            <p>
              Previewing keeps your draft and its original base. Syncing updates the base and keeps
              your edits unless you choose a different value.
            </p>
          )}
          {moved && !stale && !newActivity && view.basis.refHead && sync?.currentRefHead && (
            <Link
              prefetch={false}
              className={ui.link}
              href={comparisonHref(
                candidate.projectId,
                repositoryPath,
                view.basis.refHead,
                sync.currentRefHead,
                workspaceShellLocation(
                  repositoryPath ?? getProjectIdRepoPath(candidate.projectId),
                  candidate.targetBranch
                ),
                candidate.targetBranch
              )}
            >
              Compare committed versions <ArrowUpRight aria-hidden="true" size={14} />
            </Link>
          )}
          {sync?.currentRefHead && <StateLink candidate={candidate} hash={sync.currentRefHead} />}
          {selected && !stale && (
            <>
              <BranchComparison preview={selected} />
              {!stale && !!selected.conflicts.length && (
                <WorkspaceReconciliationResolver
                  key={selected.preparationDigest}
                  preparation={selected}
                  disabled={!canEdit || blocked}
                  onResolve={(values) => void apply(values)}
                />
              )}
            </>
          )}
        </div>
      </div>
    </ToolCard>
  );
}
