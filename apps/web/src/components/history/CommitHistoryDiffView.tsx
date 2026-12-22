'use client';

import { ArrowRight, ArrowUpRight, GitBranch, GitCommitHorizontal } from 'lucide-react';
import Link from 'next/link';
import { useMemo } from 'react';
import { CommittedChanges } from '@/components/diff/CommittedChanges';
import { committedStateDiff } from '@/domain/diff/committedStateDiff';
import { commitByline, commitTitle, historyTime, shortHash } from '@/domain/format/formatters';
import { checksHref } from '@/domain/project/checks';
import { useRecordedUser } from '@/hooks/accounts/useActorLabel';
import type { ApiCommit } from '@/types/api';
import { CommitReviewLink } from './CommitReviewLink';
import styles from './HistoryList.module.css';

const EMPTY_CONTENT: ApiCommit['content'] = { relations: [], trees: [] };
type ViewMode = 'structure' | 'yaml';

export function CommitHistoryDiffCard({
  commit,
  comparing,
  structureHref,
  repositoryPath,
  historyHref,
  mode,
  onModeChange,
  parentCommit,
  parentError,
  onRetryParent,
  onParentSelect,
  onListFocus,
}: {
  commit: ApiCommit;
  comparing?: boolean;
  structureHref: string;
  repositoryPath?: string;
  historyHref: string;
  mode: ViewMode;
  onModeChange: (mode: ViewMode) => void;
  parentCommit: ApiCommit | null;
  parentError?: string;
  onRetryParent: () => void;
  onParentSelect: (hash: string) => void;
  onListFocus: () => void;
}) {
  const actor = commit.committed_by ?? commit.decided_by;
  const account = useRecordedUser(actor?.kind === 'human' ? actor.id : undefined);
  const [parent, ...others] = commit.parents;
  const baseline = parent ? parentCommit?.content : EMPTY_CONTENT;
  const incomplete = commit.contentUnavailable || parentCommit?.contentUnavailable;
  const diff = useMemo(
    () => (baseline && !incomplete ? committedStateDiff(baseline, commit.content) : null),
    [baseline, commit.content, incomplete]
  );
  const field = new URL(historyHref, 'https://t3x.local').searchParams.get('field') || undefined;
  return (
    <>
      <header className={styles.detailHeader}>
        {comparing && (
          <p className={styles.commitMeta}>
            <strong>
              Single commit ·{' '}
              {commit.address_number ? '#' + commit.address_number : shortHash(commit.hash)}{' '}
              {parent
                ? 'vs ' +
                  (parentCommit?.address_number
                    ? '#' + parentCommit.address_number
                    : shortHash(parent))
                : 'vs empty State'}
            </strong>
          </p>
        )}
        <h2>{commitTitle(commit.message, commit.operation_count)}</h2>
        <div className={styles.commitMeta}>
          {commit.address_number && <span>#{commit.address_number}</span>}
          <span title={commitByline(commit)}>
            {account
              ? (commit.committed_by ? 'Committed by ' : 'Decided by ') + account
              : commitByline(commit)}
          </span>
          <time dateTime={commit.committed_at} title={commit.committed_at}>
            {historyTime(commit.committed_at)}
          </time>
          <span>
            <GitBranch aria-hidden="true" size={13} />
            {commit.branch || 'Detached'}
          </span>
        </div>
        <div className={styles.baseline}>
          <GitCommitHorizontal aria-hidden="true" size={16} />
          {others.length > 0 && <strong>Merge · {commit.parents.length} parents</strong>}
          {parent ? (
            <button
              title={parent}
              className={styles.textAction}
              type="button"
              onClick={() => onParentSelect(parent)}
            >
              First parent <code>{shortHash(parent)}</code>
            </button>
          ) : (
            <span>Empty base · initial commit</span>
          )}
          <ArrowRight size={14} aria-label="to" />
          <code title={commit.hash}>{shortHash(commit.hash)}</code>
          {others.length > 0 && <span>Baseline: first parent only.</span>}
        </div>
        <div className={styles.detailActions}>
          <Link prefetch={false} className={styles.textAction} href={structureHref}>
            View State at {shortHash(commit.hash)}
          </Link>
          <CommitReviewLink commit={commit} className={styles.textAction} />
          <Link
            prefetch={false}
            className={styles.textAction}
            href={checksHref(commit.project_id, {
              repositoryPath,
              commit: commit.hash,
              returnTo: historyHref,
            })}
          >
            View runs
          </Link>
          <button type="button" className={styles.mobileListLink} onClick={onListFocus}>
            <ArrowUpRight aria-hidden="true" size={14} />
            Commit list
          </button>
        </div>
        <details className={styles.commitId}>
          <summary>Commit details</summary>
          <dl>
            <div>
              <dt>Commit</dt>
              <dd>
                <code>{commit.hash}</code>
              </dd>
            </div>
            {commit.parents.map((hash, i) => (
              <div key={hash}>
                <dt>Parent {i + 1}</dt>
                <dd>
                  <button
                    className={styles.textAction}
                    type="button"
                    onClick={() => onParentSelect(hash)}
                  >
                    <code>{hash}</code>
                  </button>
                </dd>
              </div>
            ))}
            {commit.operation_count != null && (
              <div>
                <dt>Recorded operations</dt>
                <dd>{commit.operation_count}</dd>
              </div>
            )}
            {!!commit.sources?.length && (
              <div>
                <dt>Commit sources</dt>
                <dd>
                  {commit.sources.map((source) => (
                    <p key={source.id}>
                      {source.type} · {source.title && source.title + ' · '}
                      <code>{source.id}</code>
                    </p>
                  ))}
                </dd>
              </div>
            )}
          </dl>
        </details>
      </header>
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
                aria-pressed={mode === 'yaml'}
                onClick={() => onModeChange('yaml')}
              >
                Structure YAML
              </button>
            </fieldset>
            <CommittedChanges
              parent
              diff={diff}
              before={parentCommit}
              after={commit}
              yaml={mode === 'yaml'}
              repositoryPath={repositoryPath}
              returnTo={historyHref}
              field={field}
            />
          </>
        )}
      </div>
    </>
  );
}
