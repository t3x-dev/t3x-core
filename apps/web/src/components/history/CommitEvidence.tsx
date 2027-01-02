'use client';

import type { WorkspaceAuthoringAction } from '@t3x-dev/api-client';
import Link from 'next/link';
import { useMemo } from 'react';
import { ChangeRow, ChangeRows } from '@/components/changes/ChangeRow';
import { RemoveWords } from '@/components/changes/KeptWords';
import { ReportedSource } from '@/components/changes/ReportedSource';
import { changeCrumbs } from '@/domain/changes/changePresentation';
import { formatChangeValue } from '@/domain/diff/structuredStateDiff';
import { commitByline, historyTime } from '@/domain/format/formatters';
import { commitActorIds } from '@/domain/history/historySearch';
import { checksHref } from '@/domain/project/checks';
import { repositoryConversationSourceHref } from '@/domain/sourceEvidenceNavigation';
import { generatedActionReasons } from '@/domain/workspaces/authoringReview';
import { authoringSemanticPath } from '@/domain/workspaces/authoringSemanticPath';
import { commitCardGroups } from '@/domain/workspaces/commitCards';
import { draftOperationName } from '@/domain/workspaces/draftOperations';
import { useActorLabel } from '@/hooks/accounts/useActorLabel';
import type { useWorkspaceCommitChanges } from '@/hooks/workspaces/useWorkspaceCommitChanges';
import type { ApiCommit } from '@/types/api';
import { CommitReviewLink } from './CommitReviewLink';
import styles from './HistoryList.module.css';

export type CommitArchive = ReturnType<typeof useWorkspaceCommitChanges>;

/** Manual edits can record the operation itself in the reason field. */
function operationDescription(action: WorkspaceAuthoringAction) {
  const [word, ...rest] = (action.reason ?? '').split(' ');
  const path = rest.join(' ');
  if (action.operations.length !== 1 || !path) return;
  if (draftOperationName(action.operations[0])?.path !== path) return;
  return word + ' ' + (authoringSemanticPath(path) ?? path);
}

function ArchivedActions({
  archive,
  projectId,
  commit,
}: {
  archive: CommitArchive;
  projectId: string;
  commit: string;
}) {
  const { data, loading, error, retry, reload, loadMore } = archive;
  const groups = useMemo(
    () => (data?.source === 'authoring' ? commitCardGroups(data) : []),
    [data]
  );
  const label = useActorLabel(
    groups.flatMap(({ action }) => [
      action?.actor.id,
      action?.reportedSource?.confirmation?.actorId,
    ]),
    projectId
  );
  return (
    <>
      {error && (
        <p role="alert">
          Could not read the action archive.{' '}
          <button type="button" className={styles.textAction} onClick={retry}>
            Retry actions
          </button>
        </p>
      )}
      {loading && <output>Loading archived actions…</output>}
      {data?.source === 'commit_diff' && (
        <p>Individual actions were not archived for this commit.</p>
      )}
      {groups.map((group) => {
        const action = group.action!;
        const reasons = generatedActionReasons(action);
        const description = operationDescription(action);
        const confirmer = action.reportedSource?.confirmation?.actorId;
        return (
          <details className={styles.action} key={group.id} data-change-id={'action:' + group.id}>
            <summary>
              A{action.sequence} · {action.channel} · {label(action.actor.id)}
              <span>
                {description ||
                  action.reason ||
                  (reasons[0] && 'Generated explanation · ' + reasons[0]) ||
                  'No recorded explanation'}
              </span>
            </summary>
            <div>
              <p>
                {historyTime(action.publishedAt)} · Draft r{action.beforeRevision} → r
                {action.afterRevision}
              </p>
              {description && !reasons.length && (
                <p>No separate reason was recorded for this operation.</p>
              )}
              <p>Recorded by {action.actor.id}</p>
              {action.actor.delegator && <p>On behalf of {action.actor.delegator.id}</p>}
              <ReportedSource
                action={action}
                projectId={projectId}
                source={action.reportedSource}
                verifiedBy={confirmer && label(confirmer)}
              />
              {action.reportedSource && (
                <RemoveWords
                  projectId={projectId}
                  commit={commit}
                  action={action}
                  onRemoved={reload}
                />
              )}
              {reasons.map((reason) => (
                <p key={reason}>Generated explanation · {reason}</p>
              ))}
              {group.cards.length > 0 && (
                <ChangeRows>
                  {group.cards.map((card) => (
                    <ChangeRow
                      key={JSON.stringify([card.nodeId, card.path])}
                      title={card.path}
                      crumbs={changeCrumbs(authoringSemanticPath(card.path) ?? card.path)}
                      kind={
                        card.before === undefined
                          ? 'added'
                          : card.after === undefined
                            ? 'removed'
                            : 'edited'
                      }
                      before={card.before}
                      after={card.after}
                      expanded
                    />
                  ))}
                </ChangeRows>
              )}
              <details>
                <summary>Recorded operations · {action.operations.length}</summary>
                {description && <p>{action.reason}</p>}
                <pre>{formatChangeValue(action.operations)}</pre>
              </details>
            </div>
          </details>
        );
      })}
      {data?.nextBeforeSequence && !error ? (
        <button type="button" className={styles.textAction} disabled={loading} onClick={loadMore}>
          Load earlier actions
        </button>
      ) : null}
      {data?.schemaCards.map(({ settings, settingsId, createdAt, changes }) => (
        <details
          key={settingsId}
          className={styles.action}
          data-change-id={'schema-action:' + settingsId}
        >
          <summary>
            Schema · {settings.action.replaceAll('_', ' ')} · {settings.name}
          </summary>
          <div>
            {createdAt && <p>{historyTime(createdAt)}</p>}
            <p>{settings.intent}</p>
            {changes?.map((change) => (
              <p key={change.path}>
                <code>{change.path}</code> · {change.summary}
              </p>
            ))}
            <pre>{formatChangeValue(settings)}</pre>
          </div>
        </details>
      ))}
      {data?.source === 'authoring' && !groups.length && !data.schemaCards.length && (
        <p>No individual actions recorded.</p>
      )}
    </>
  );
}

export function CommitEvidence({
  archive,
  commit,
  repositoryPath,
  historyHref,
  onParentSelect,
}: {
  archive: CommitArchive;
  commit: ApiCommit;
  repositoryPath?: string;
  historyHref: string;
  onParentSelect: (hash: string) => void;
}) {
  const schema = archive.data?.schemaReview;
  const sources = schema?.preparationDiagnostics?.flatMap((item) => item.diagnostics.sources) ?? [];
  const actorLabel = useActorLabel(commitActorIds(commit), commit.project_id);
  return (
    <section className={styles.evidence} aria-label="Commit evidence">
      <header>
        <h3>Where this came from</h3>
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
      </header>
      <dl className={styles.facts}>
        <div>
          <dt>Commit message</dt>
          <dd>{commit.message?.trim() ? commit.message : 'No commit message'}</dd>
        </div>
        <div>
          <dt>{commit.committed_by ? 'Committed by' : 'Recorded author'}</dt>
          <dd>
            {commit.committed_by ? (
              <span title={commit.committed_by.id}>{actorLabel(commit.committed_by.id)}</span>
            ) : commit.decided_by ? (
              'Not recorded'
            ) : (
              commitByline(commit)
            )}
          </dd>
        </div>
        {commit.decided_by && (
          <div>
            <dt>Decided by</dt>
            <dd title={commit.decided_by.id}>{actorLabel(commit.decided_by.id)}</dd>
          </div>
        )}
        <div>
          <dt>Recorded at</dt>
          <dd>
            <time dateTime={commit.committed_at}>{historyTime(commit.committed_at)}</time>
          </dd>
        </div>
        {commit.sources?.map((source) => (
          <div key={source.id}>
            <dt>Commit source</dt>
            <dd>
              {source.type === 'conversation' ? (
                <Link
                  prefetch={false}
                  className={styles.textAction}
                  href={repositoryConversationSourceHref({
                    projectId: commit.project_id,
                    branch: commit.branchUnavailable ? undefined : commit.branch,
                    commitId: commit.hash,
                    conversationId: source.id,
                    returnTo: historyHref,
                  })}
                >
                  {source.title || source.id}
                </Link>
              ) : (
                <>
                  {source.type} · {source.title || source.id}
                </>
              )}
            </dd>
          </div>
        ))}
        {sources.map((source) => (
          <div key={source.hash}>
            <dt>Schema source</dt>
            <dd>
              {source.canonicalName} · {source.version}
            </dd>
          </div>
        ))}
      </dl>
      <h4>Archived actions</h4>
      <ArchivedActions projectId={commit.project_id} commit={commit.hash} archive={archive} />
      <details className={styles.commitId} data-change-id="identity">
        <summary>Commit details</summary>
        <dl>
          <div>
            <dt>Commit</dt>
            <dd>
              <code>{commit.hash}</code>
            </dd>
          </div>
          {commit.parents.map((hash, index) => (
            <div key={hash}>
              <dt>Parent {index + 1}</dt>
              <dd>
                <button
                  type="button"
                  className={styles.textAction}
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
          {schema?.draft.schemaHash && (
            <div>
              <dt>Schema</dt>
              <dd>
                <code>{schema.draft.schemaHash}</code>
              </dd>
            </div>
          )}
        </dl>
      </details>
    </section>
  );
}
