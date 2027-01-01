'use client';

import { ArrowRight, ArrowUpRight, GitBranch, GitMerge } from 'lucide-react';
import Link from 'next/link';
import { useMemo } from 'react';
import { CommittedChanges } from '@/components/diff/CommittedChanges';
import { Person } from '@/components/shared/Person';
import { When } from '@/components/shared/When';
import { committedStateDiff } from '@/domain/diff/committedStateDiff';
import { commitByline, shortHash } from '@/domain/format/formatters';
import { containsCommit, mergeRange } from '@/domain/history/commitRange';
import {
  commitActorIds,
  type HistoryRow,
  historyTitle,
  participantName,
  revisionLabel,
} from '@/domain/history/historySearch';
import { checksHref } from '@/domain/project/checks';
import { useActorName, useAppNames, useRecordedUser } from '@/hooks/accounts/useActorLabel';
import { useWorkspaceCommitChanges } from '@/hooks/workspaces/useWorkspaceCommitChanges';
import type { ApiCommit } from '@/types/api';
import { CommitEvidence } from './CommitEvidence';
import { CommitFieldTrace } from './CommitFieldTrace';
import { CommitPullRequests } from './CommitPullRequests';
import { CommitRangeList } from './CommitRangeList';
import styles from './HistoryList.module.css';

const EMPTY_CONTENT: ApiCommit['content'] = { relations: [], trees: [] };
type ViewMode = 'structure' | 'tree' | 'yaml';

function fullRecordUrl(url: URL) {
  const record = new URL(url);
  record.searchParams.set('view', 'record');
  for (const key of ['format', 'compareFrom', 'compareTo', 'trace'])
    record.searchParams.delete(key);
  return record.pathname + record.search;
}

export function CommitHistoryDiffCard({
  commit,
  comparing,
  preview,
  inline,
  loaded,
  mainHead,
  branch,
  branchHeads,
  onGoBack,
  structureHref,
  repositoryPath,
  historyHref,
  mode,
  onModeChange,
  parentCommit,
  parentError,
  onRetryParent,
  onParentSelect,
  onTrace,
}: {
  commit: ApiCommit;
  comparing?: boolean;
  preview: boolean;
  /** Shown under its own row. */
  inline?: boolean;
  loaded: HistoryRow[];
  mainHead?: string | null;
  /** The branch that History shows, when it shows only one. */
  branch?: string;
  branchHeads?: Readonly<Record<string, string | null>>;
  /** Set for people who can edit. */
  onGoBack?: (branch: string) => void;
  structureHref: string;
  repositoryPath?: string;
  historyHref: string;
  mode: ViewMode;
  onModeChange: (mode: ViewMode) => void;
  parentCommit: ApiCommit | null;
  parentError?: string;
  onRetryParent: () => void;
  onParentSelect: (hash: string) => void;
  onTrace: (path: string | null) => void;
}) {
  const actor = commit.committed_by ?? commit.decided_by;
  const account = useRecordedUser(actor?.kind === 'human' ? actor.id : undefined);
  const actorName = useActorName(commitActorIds(commit), commit.project_id);
  const archive = useWorkspaceCommitChanges(commit.project_id, commit.hash);
  const apps = useAppNames(
    archive.data?.actions?.map(({ action }) => action),
    commit.project_id
  );
  const schema = archive.data?.schemaReview;
  const [parent, ...others] = commit.parents;
  const baseline = parent ? parentCommit?.content : EMPTY_CONTENT;
  // Moves are recorded against the first parent, which is the base of this comparison.
  const moves = archive.data?.moves;
  const incomplete = commit.contentUnavailable || parentCommit?.contentUnavailable;
  const diff = useMemo(
    () => (baseline && !incomplete ? committedStateDiff(baseline, commit.content, moves) : null),
    [baseline, commit.content, incomplete, moves]
  );
  const url = new URL(historyHref, 'https://t3x.local');
  const trace = !preview && mode === 'structure' ? url.searchParams.get('trace') : null;
  const field = trace || url.searchParams.get('field') || undefined;
  const merge = others.length > 0;
  const record = preview ? fullRecordUrl(url) : undefined;
  const parentLabel = parentCommit ? revisionLabel(parentCommit) : parent ? shortHash(parent) : '';
  const context =
    commit.branchUnavailable || commit.branch === 'unknown' ? undefined : commit.branch;
  const { includedIn, inMain } = useMemo(() => {
    const known = new Map(loaded.map((row) => [row.commit.hash, row.commit]));
    const includedIn = loaded.filter(
      ({ commit: merge }) =>
        merge.parents.length > 1 &&
        mergeRange(known, merge).revisions.some((item) => item.hash === commit.hash)
    );
    const inMain =
      mainHead && context && context !== 'main'
        ? containsCommit(known, mainHead, commit.hash)
        : undefined;
    return { includedIn, inMain };
  }, [loaded, commit.hash, context, mainHead]);
  const title = historyTitle(commit, diff?.changes, schema);
  // Going back adds a commit to the branch on the page. Without one, main comes before a side branch.
  const goesTo = branch ?? (inMain ? 'main' : context);
  const goesBack =
    onGoBack &&
    goesTo &&
    branchHeads &&
    !commit.contentUnavailable &&
    branchHeads[goesTo] !== commit.hash &&
    (!preview || !!branchHeads[goesTo]);
  const facts = (
    <header className={styles.detailHeader}>
      <div className={styles.context}>
        <span>{revisionLabel(commit)}</span>
        {context && (
          <span>
            <GitBranch size={13} aria-hidden="true" />
            {context}
          </span>
        )}
        <div className={styles.detailActions}>
          {record && (
            <Link className={styles.textAction} href={record} prefetch={false}>
              Open commit <ArrowRight size={14} aria-hidden="true" />
            </Link>
          )}
          {goesBack && goesTo && (
            <button
              type="button"
              className={styles.textAction}
              title={`Makes a new commit on ${goesTo}. Nothing is removed from History.`}
              onClick={() => onGoBack?.(goesTo)}
            >
              Go back to this commit
            </button>
          )}
          {preview && (
            <Link
              className={styles.textAction}
              href={checksHref(commit.project_id, {
                repositoryPath,
                commit: commit.hash,
                returnTo: historyHref,
              })}
              prefetch={false}
            >
              View runs
            </Link>
          )}
          <Link
            prefetch={false}
            className={styles.textAction}
            href={structureHref}
            aria-label={'View State at ' + shortHash(commit.hash)}
          >
            View State <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </div>
      {!inline && <h2>{title}</h2>}
      <div className={styles.commitMeta}>
        <span title={commitByline(commit)}>
          {merge && actor
            ? 'Merged by '
            : commit.committed_by
              ? 'Committed by '
              : commit.decided_by
                ? 'Decided by '
                : ''}
          <Person
            id={actor?.id}
            projectId={commit.project_id}
            name={account || participantName(commit, actorName)}
          />
          {!merge && apps.length > 0 && ` with ${apps.join(' and ')}`}
        </span>
        <When at={commit.committed_at} />
      </div>
      <div className={styles.baseline}>
        {comparing ? (
          <strong>
            Single commit · {revisionLabel(commit)}{' '}
            {parent ? 'vs ' + parentLabel : 'vs empty State'}
          </strong>
        ) : parent ? (
          <>
            {merge && <GitMerge size={15} aria-hidden="true" />}
            <span>{merge ? 'Merge · first parent' : 'Compared with'}</span>
            <button
              type="button"
              title={parent}
              className={styles.textAction}
              onClick={() => onParentSelect(parent)}
            >
              {parentLabel}
            </button>
            <ArrowRight size={14} aria-label="to" />
            <span>{revisionLabel(commit)}</span>
          </>
        ) : (
          <span>Empty base · initial commit</span>
        )}
        {merge && !preview && <span>Baseline: first parent only.</span>}
      </div>
      {inMain === false && <p className={styles.scopeNote}>Not included in main</p>}
      {inMain &&
        !includedIn.some(
          (row) => row.commit.branch === 'main' && !row.commit.branchUnavailable
        ) && <p className={styles.scopeNote}>Included in main</p>}
      {includedIn.map(({ commit: merged }) => (
        <button
          key={merged.hash}
          className={styles.textAction}
          type="button"
          onClick={() => onParentSelect(merged.hash)}
        >
          Merged in {revisionLabel(merged)}
          {merged.branch && !merged.branchUnavailable ? ' · ' + merged.branch : ''}
        </button>
      ))}
      {(merge || !preview) && (
        <CommitPullRequests commit={commit} returnTo={historyHref} preview={preview} />
      )}
      {merge && parentCommit && (
        <CommitRangeList
          base={parentCommit}
          target={commit}
          loaded={loaded}
          repositoryPath={repositoryPath}
          returnTo={historyHref}
        />
      )}
    </header>
  );
  const changes = (
    <div className={styles.detailBody}>
      {parentError ? (
        <div className={styles.readError}>
          <p role="alert">Comparison unavailable. {parentError}</p>
          <button type="button" className={styles.textAction} onClick={onRetryParent}>
            Retry comparison
          </button>
        </div>
      ) : incomplete ? (
        <p role="alert">
          Comparison unavailable. State content is missing for{' '}
          {shortHash(commit.contentUnavailable ? commit.hash : parent)}.
        </p>
      ) : !diff ? (
        <output>Loading parent commit…</output>
      ) : (
        <>
          {(!preview || mode !== 'structure') && (
            <fieldset className={styles.diffFormats} aria-label="Diff format">
              <button
                type="button"
                aria-pressed={mode === 'structure'}
                onClick={() => onModeChange('structure')}
              >
                Structure diff
              </button>
              <button
                type="button"
                aria-pressed={mode === 'tree'}
                onClick={() => onModeChange('tree')}
              >
                Structure tree
              </button>
              <button
                type="button"
                aria-pressed={mode === 'yaml'}
                onClick={() => onModeChange('yaml')}
              >
                Structure YAML
              </button>
            </fieldset>
          )}
          <div className={styles.reader} data-tracing={!!trace || undefined}>
            <div>
              <CommittedChanges
                parent
                diff={diff}
                before={parentCommit}
                after={commit}
                tree={mode === 'tree'}
                tracing={!!trace}
                yaml={mode === 'yaml'}
                repositoryPath={repositoryPath}
                returnTo={historyHref}
                field={field}
                previewHref={record}
                onTrace={onTrace}
                schema={{
                  before: schema?.base,
                  after: schema?.draft,
                  error: archive.error,
                  loading: archive.loading,
                  retry: archive.retry,
                }}
              />
            </div>
            {trace && (
              <aside className={styles.trace}>
                <CommitFieldTrace
                  path={trace}
                  commit={commit}
                  parent={parentCommit}
                  repositoryPath={repositoryPath}
                  returnTo={historyHref}
                  onBack={() => onTrace(null)}
                />
              </aside>
            )}
          </div>
        </>
      )}
      {!preview && (
        <CommitEvidence
          archive={archive}
          commit={commit}
          repositoryPath={repositoryPath}
          historyHref={historyHref}
          onParentSelect={onParentSelect}
        />
      )}
    </div>
  );
  // In the list, the row above already shows the name, and what changed comes before the details.
  return inline ? (
    <>
      <h2 className="sr-only">{title}</h2>
      {changes}
      {facts}
    </>
  ) : (
    <>
      {facts}
      {changes}
    </>
  );
}
