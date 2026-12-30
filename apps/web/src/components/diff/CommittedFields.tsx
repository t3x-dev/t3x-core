'use client';

import type { WorkspaceMove } from '@t3x-dev/api-client';
import { History } from 'lucide-react';
import Link from 'next/link';
import { ChangeDetailsRow, ChangeRows } from '@/components/changes/ChangeRow';
import { changeCrumbs, storedCrumbs } from '@/domain/changes/changePresentation';
import { moveChange } from '@/domain/changes/moves';
import type { CommittedStateDiff } from '@/domain/diff/committedStateDiff';
import { revisionLabel } from '@/domain/history/historySearch';
import { historyCommitHref, stateVersionHref } from '@/domain/project/objectLocation';
import { getProjectIdHistoryPath } from '@/domain/project/repoPath';
import type { ApiCommit } from '@/types/api';
import { withReturnTo } from '@/utils/navigationReturn';
import styles from './CommittedChanges.module.css';
import { VersionStory } from './VersionStory';

type Changes = CommittedStateDiff['changes'];

export function CommittedFields({
  changes,
  moves = [],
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
  /** Items that were moved or renamed. Their own edits are in `changes`. */
  moves?: readonly WorkspaceMove[];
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
    const focused = !!field && index === first;
    const { before: left, after: right } = change.values ?? {
      before: change.beforeValue,
      after: change.afterValue,
    };
    return (
      <ChangeDetailsRow
        key={change.id}
        changeId={path}
        title={path}
        crumbs={storedCrumbs(change)}
        kind={change.kind === 'modified' ? 'edited' : change.kind}
        before={left}
        after={right}
        current={focused}
        defaultOpen={focused}
      >
        <VersionStory
          before={before}
          after={after}
          path={path}
          kind={change.kind === 'modified' ? 'edited' : change.kind}
          repositoryPath={repositoryPath}
          returnTo={returnTo}
        >
          {change.kind !== 'added' && valueLink(before, path)}
          {change.kind !== 'removed' && valueLink(after, path)}
          {(!tracing || field !== path) && fieldHistory(path)}
        </VersionStory>
      </ChangeDetailsRow>
    );
  }
  function movedCard(move: WorkspaceMove) {
    return (
      <ChangeDetailsRow
        key={'moved:' + move.to}
        changeId={'moved:' + move.to}
        title={move.to}
        {...moveChange(move)}
      >
        <VersionStory
          before={before}
          after={after}
          path={move.to}
          beforePath={move.from}
          kind="edited"
          repositoryPath={repositoryPath}
          returnTo={returnTo}
        >
          {valueLink(before, move.from)}
          {valueLink(after, move.to)}
        </VersionStory>
      </ChangeDetailsRow>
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
      {changes.length + moves.length === 0 ? (
        <p className={styles.scope}>No changes to tree nodes or stored fields.</p>
      ) : changes.length <= 6 || groups.size === 1 ? (
        <div className={styles.changeList}>
          <ChangeRows>
            {moves.map(movedCard)}
            {[...groups.values()].flat().map(card)}
          </ChangeRows>
        </div>
      ) : (
        <div className={styles.changeList}>
          {moves.length > 0 && <ChangeRows>{moves.map(movedCard)}</ChangeRows>}
          {[...groups].map(([path, indices]) => (
            <details
              className={styles.objectGroup}
              key={path}
              data-change-id={'object:' + path}
              open={indices.includes(first)}
            >
              <summary>
                <strong title={path}>{path ? changeCrumbs(path).join(' › ') : 'Document'}</strong>
                <span>
                  {indices.length} {indices.length === 1 ? 'change' : 'changes'}
                </span>
              </summary>
              <ChangeRows>{indices.map(card)}</ChangeRows>
            </details>
          ))}
        </div>
      )}
    </>
  );
}
