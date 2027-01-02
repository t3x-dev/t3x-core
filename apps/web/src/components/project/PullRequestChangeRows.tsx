import type { PullRequestComment } from '@t3x-dev/api-client';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { ChangeRow, ChangeRows } from '@/components/changes/ChangeRow';
import { StatusLabel } from '@/components/page/PageLayout';
import { Key } from '@/components/shared/Key';
import { type PullRequestChange, reasonWords } from '@/domain/project/pullRequestChanges';
import type {
  ApiPullRequestMergeReview,
  MergeChoice,
} from '@/domain/project/pullRequestMergeReview';
import { getProjectIdRepoPath, workspaceShellLocation } from '@/domain/project/repoPath';
import { useDecisionKeys } from '@/hooks/projects/useDecisionKeys';
import { ChangeDecision } from './ChangeDecision';
import { ChangeStory } from './ChangeStory';
import { ChangeComments, type CommentActions } from './PullRequestComments';
import styles from './PullRequestOverview.module.css';

/** The changes of a pull request. A row opens to where both sides come from. */
export function PullRequestChangeRows({
  projectId,
  repositoryPath,
  pullRequest,
  review,
  changes,
  label,
  columns,
  deciding = false,
  decide,
  onOpenChange,
  comments = [],
  commentActions,
}: {
  projectId: string;
  repositoryPath?: string;
  pullRequest: { status: string; sourceBranch: string; targetBranch: string };
  review: ApiPullRequestMergeReview | null;
  changes: readonly PullRequestChange[];
  label?: string;
  columns?: boolean;
  /** A person can review each change here. */
  deciding?: boolean;
  decide?: (id: string, choice?: MergeChoice) => void;
  /** Leave this out where the list itself links to the pull request. */
  onOpenChange?: (path: string, field?: string) => void;
  comments?: readonly PullRequestComment[];
  /** Left out where nobody comments. */
  commentActions?: CommentActions;
}) {
  const terminal = pullRequest.status === 'merged' || pullRequest.status === 'closed';
  // The first change shows its story at once, a conflict before the others. A person opens the rest.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const waiting = deciding
    ? (changes.find(({ decision }) => decision === 'open') ?? changes[0])?.id
    : undefined;
  const [first, setFirst] = useState(waiting);
  if (!first && waiting) setFirst(waiting);
  const isOpen = (rowId: string) => toggled[rowId] ?? rowId === first;
  const list = useRef<HTMLDivElement>(null);
  useDecisionKeys(list, changes, deciding ? decide : undefined);
  const rows = (
    <ChangeRows label={label} columns={columns} decide={deciding}>
      {changes.map((row) => (
        <ChangeRow
          key={row.id}
          changeId={deciding ? row.id : undefined}
          crumbs={row.crumbs}
          kind={row.kind}
          before={row.before}
          after={row.after}
          decision={row.decision}
          expanded={!!review && isOpen(row.id)}
          toggleLabel={`Where ${row.name} comes from`}
          onToggle={
            review ? () => setToggled({ ...toggled, [row.id]: !isOpen(row.id) }) : undefined
          }
          status={
            terminal
              ? row.decision === 'kept' && <span className={styles.note}>Not used</span>
              : row.conflict && (
                  <>
                    {row.decision === 'open' && <StatusLabel status="Needs decision" />}
                    <span className={styles.note}>{reasonWords(row, pullRequest)}</span>
                  </>
                )
          }
          aside={
            deciding && (
              <ChangeDecision
                change={row}
                targetBranch={pullRequest.targetBranch}
                disabled={!decide}
                onChoose={(choice) => decide?.(row.id, choice)}
              />
            )
          }
        >
          {review && (
            <ChangeStory
              flush
              projectId={projectId}
              repositoryPath={repositoryPath}
              review={review}
              change={row}
              branches={pullRequest}
              merged={pullRequest.status === 'merged'}
            >
              {deciding && (
                <Link
                  href={workspaceShellLocation(
                    repositoryPath ?? getProjectIdRepoPath(projectId),
                    pullRequest.sourceBranch
                  )}
                >
                  Open in Workspace
                </Link>
              )}
              {onOpenChange && (
                <button
                  type="button"
                  aria-label={`Review ${row.name}`}
                  onClick={() => onOpenChange(row.path, row.field)}
                >
                  Open in Changes
                </button>
              )}
            </ChangeStory>
          )}
          {review && (
            <ChangeComments
              projectId={projectId}
              repositoryPath={repositoryPath}
              changeId={row.id}
              name={row.name}
              comments={comments}
              actions={commentActions}
            />
          )}
        </ChangeRow>
      ))}
    </ChangeRows>
  );
  if (!deciding) return rows;
  return (
    <div ref={list}>
      {rows}
      <p className={styles.keys}>
        <span>
          <Key>R</Key> {changes.every(({ conflict }) => conflict) ? 'Use change' : 'Reviewed'}
        </span>
        {changes.some(({ conflict }) => conflict) && (
          <span>
            <Key>X</Key> Keep {pullRequest.targetBranch}
          </span>
        )}
        <span>
          <Key>↑</Key> <Key>↓</Key> Move
        </span>
      </p>
    </div>
  );
}
