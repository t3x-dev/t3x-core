'use client';

import { History } from 'lucide-react';
import Link from 'next/link';
import type { CommittedStateDiff } from '@/domain/diff/committedStateDiff';
import { revisionLabel } from '@/domain/history/historySearch';
import { historyCommitHref, stateVersionHref } from '@/domain/project/objectLocation';
import { getProjectIdHistoryPath } from '@/domain/project/repoPath';
import type { ApiCommit } from '@/types/api';
import { withReturnTo } from '@/utils/navigationReturn';
import { ChangeValues } from './ChangeValues';
import styles from './CommittedChanges.module.css';

type Changes = CommittedStateDiff['changes'];

export function CommittedFields({
  changes,
  before,
  after,
  repositoryPath,
  returnTo,
  field,
  tracing,
  previewHref,
  onTrace,
}: {
  changes: Changes;
  before: ApiCommit | null;
  after: ApiCommit;
  repositoryPath?: string;
  returnTo: string;
  field?: string;
  tracing?: boolean;
  previewHref?: string;
  onTrace?: (path: string) => void;
}) {
  const paths = changes.map((change) => change.structurePath ?? change.path);
  const exact = field ? paths.indexOf(field) : -1;
  const first =
    exact >= 0
      ? exact
      : paths.findIndex(
          (path) => field && (path.startsWith(field + '/') || field.startsWith(path + '/'))
        );
  const compact =
    !field &&
    changes.length <= 2 &&
    changes.every(({ beforeValue, afterValue }) =>
      [beforeValue, afterValue].every(
        (value) => !value || (value.length <= 60 && !value.includes('\n'))
      )
    );
  const groups = new Map<string, number[]>();
  paths.forEach((path, index) => {
    const prefix = path.slice(0, Math.max(0, path.lastIndexOf('/')));
    if (!groups.has(prefix)) groups.set(prefix, []);
    groups.get(prefix)!.push(index);
  });
  function valueLink(commit: ApiCommit | null, path: string) {
    if (!commit || previewHref) return null;
    return (
      <Link
        prefetch={false}
        title={commit.hash}
        href={withReturnTo(stateVersionHref(repositoryPath, commit, 'structure', path), returnTo)}
      >
        View in {revisionLabel(commit)}
      </Link>
    );
  }
  function fieldHistory(path: string) {
    if (previewHref) {
      const url = new URL(previewHref, 'https://t3x.local');
      url.searchParams.set('trace', path);
      return (
        <Link prefetch={false} href={url.pathname + url.search}>
          <History size={14} aria-hidden="true" />
          Field history
        </Link>
      );
    }
    if (onTrace)
      return (
        <button type="button" onClick={() => onTrace(path)}>
          <History size={14} aria-hidden="true" />
          Field history
        </button>
      );
    return [before, after].map((commit, index) => {
      if (!commit) return null;
      const history = getProjectIdHistoryPath(commit.project_id, { repositoryPath, returnTo });
      const url = new URL(historyCommitHref(history, commit), 'https://t3x.local');
      url.searchParams.set('trace', path);
      return (
        <Link key={commit.hash} prefetch={false} href={url.pathname + url.search}>
          {index ? 'Target' : 'Base'} history · {revisionLabel(commit)}
        </Link>
      );
    });
  }
  function card(index: number) {
    const change = changes[index]!;
    const path = paths[index]!;
    const left = change.kind === 'added' ? undefined : change.beforeValue;
    const right = change.kind === 'removed' ? undefined : change.afterValue;
    const focused = !!field && index === first;
    const label = previewHref ? path.replace(/^candidate\//, '') : path;
    return (
      <details
        key={change.id}
        data-change-id={path}
        className={styles.changeCard}
        data-focused-change={focused || undefined}
        aria-current={focused ? 'location' : undefined}
        open={compact || focused || (!field && index === 0 && changes.length <= 6)}
      >
        <summary title={path}>
          <code>{label}</code>
          <span className={styles.inlineValues}>
            {(left ?? 'Absent') + ' → ' + (right ?? 'Absent')}
          </span>
          <span className={styles.changeKind} data-kind={change.kind}>
            {change.kind}
          </span>
        </summary>
        <ChangeValues
          before={left}
          after={right}
          beforeNote={left !== undefined && valueLink(before, path)}
          afterNote={right !== undefined && valueLink(after, path)}
        />
        {(!tracing || field !== path) && (
          <div className={styles.fieldLinks}>{fieldHistory(path)}</div>
        )}
      </details>
    );
  }
  return (
    <>
      {field && (!tracing || exact < 0) && (
        <p className={styles.fieldLocation}>
          <code>{field}</code>
          {first < 0
            ? 'No structure change at this path in this comparison.'
            : exact < 0
              ? 'Included in a related change.'
              : 'Selected field'}
        </p>
      )}
      {changes.length === 0 ? (
        <p className={styles.scope}>No changes to tree nodes or stored fields.</p>
      ) : (
        [...groups].map(([path, indices]) => {
          const fields = (
            <div key={path} className={styles.changeList}>
              {indices.map(card)}
            </div>
          );
          return groups.size === 1 && changes.length <= 6 ? (
            fields
          ) : (
            <details
              className={styles.objectGroup}
              key={path}
              data-change-id={'object:' + path}
              open={indices.includes(first) || changes.length <= 6}
            >
              <summary>
                <strong>{path || 'Root'}</strong>
                <span>
                  {indices.length} {indices.length === 1 ? 'change' : 'changes'}
                </span>
              </summary>
              {fields}
            </details>
          );
        })
      )}
    </>
  );
}
