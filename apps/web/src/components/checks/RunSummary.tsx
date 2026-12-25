import { ArrowRight, Clock3, GitCommitHorizontal } from 'lucide-react';
import Link from 'next/link';
import { JsonBlock, JsonDetails } from '@/components/shared/JsonView';
import { historyTime, shortHash } from '@/domain/format/formatters';
import {
  type CheckRecord,
  type checkRecordView,
  checksHref,
  object,
  textValue,
} from '@/domain/project/checks';
import {
  getProjectIdHistoryPath,
  getProjectIdRepoPath,
  pullRequestsHref,
  workspaceLocation,
  workspaceShellLocation,
} from '@/domain/project/repoPath';
import type { runOverview } from '@/domain/project/runOverview';
import { recordLabel, reviewTarget } from '@/domain/project/runRecords';
import { isBranchDraft } from '@/domain/project/workspaceEntry';
import { workspaceReviewHref } from '@/domain/workspaces/reviewNavigation';
import { useSessionUserId } from '@/hooks/shared/useSession';
import { withReturnTo } from '@/utils/navigationReturn';
import styles from './RunDetails.module.css';
import { RunStatus } from './RunStatus';

export function RunSummary({
  record,
  view,
  facts,
  projectId,
  repositoryPath,
  returnTo,
  fromPr,
  requested,
}: {
  record: CheckRecord;
  view: ReturnType<typeof checkRecordView>;
  facts: ReturnType<typeof runOverview>;
  projectId: string;
  repositoryPath?: string;
  returnTo: string;
  fromPr?: number;
  requested: string | null;
}) {
  const p = record.payload;
  const review = record.kind === 'review';
  const pr = record.kind === 'pull-request';
  const execution = !pr && !review;
  const base = repositoryPath ?? getProjectIdRepoPath(projectId);
  const userId = useSessionUserId();
  const shell = isBranchDraft(view.workspace, view.branch, userId);
  const snapshot = object(p.snapshot);
  const precondition = object(object(snapshot.review).precondition);
  const decision = object(object(snapshot.transition).decision);
  const snapshotNumber = /^review-([1-9][0-9]*)$/.exec(record.address ?? '')?.[1];
  const reviewHref = workspaceReviewHref(projectId, view.workspace, {
    repositoryPath,
    snapshotId: view.snapshot || undefined,
    snapshotNumber,
    returnTo,
    branch: view.branch,
  });
  const metadata =
    record.kind === 'review'
      ? {
          Snapshot: p.snapshot_id,
          'First operation path': object(p.operation_preview).path,
          Workspace: view.workspace,
          Scope: facts.applicability,
          'Decision by': object(decision.actor).id,
          Transition: p.transition_id,
          Revision: precondition.workspaceRevision,
          'Base head': precondition.refHead,
          'Review digest': p.review_digest,
          'Policy digest': precondition.policyDigest,
          Decision: decision.outcome,
          'Previous snapshot': p.supersedes_snapshot_id,
          'Result commit': view.commit || undefined,
          'Decision time': decision.decidedAt,
        }
      : record.kind === 'pull-request'
        ? {
            'Source head': p.source_commit_hash,
            'Target head': p.target_base_commit_hash,
            'PR status': p.status,
          }
        : {
            Scope: facts.applicability,
            Subject: p.subject_hash ?? p.commit_hash,
            Provider: p.provider,
            'Schema version': p.schema_version,
            'Recorded gate': p.gate_status,
            Started: p.started_at,
            Finished: p.finished_at,
            'Run status': p.status,
            Input: p.input_hash,
            Workflow: p.workflow_hash,
            Validator: p.validator_hash ?? p.validator_version,
            Environment: p.environment_hash,
            Schema: p.schema_hash,
          };
  const workspaceQuery = new URLSearchParams();
  if (!repositoryPath) workspaceQuery.set('tab', 'workspaces');
  workspaceQuery.set('workspace', view.workspace);
  if (view.branch) workspaceQuery.set('branch', view.branch);

  return (
    <section className={styles.summary} aria-label="Checked target">
      <div className={styles.facts}>
        <span>
          <span className="sr-only">Overall check result</span>
          <RunStatus
            status={
              execution && (facts.inProgress || view.status === 'environment_required')
                ? view.status
                : facts.result
            }
          />
        </span>
        {execution && view.status === 'timed_out' ? <span>Timed out</span> : null}
        {facts.stale ? <RunStatus status="stale" /> : null}
        {execution ? <span>{recordLabel(record)}</span> : null}
        {!reviewTarget(record) && !(record.kind === 'schema' && view.commit) ? (
          <span>{facts.subject}</span>
        ) : null}
        {pr ? (
          <span>
            {facts.execution}
            {textValue(p.status) ? ` · ${textValue(p.status)}` : ''}
          </span>
        ) : null}
        {review || view.commit ? (
          <span className={styles.decision}>
            {review ? facts.disposition : null}
            {view.commit ? (
              <Link
                href={getProjectIdHistoryPath(projectId, {
                  repositoryPath,
                  branch: view.branch,
                  commit: view.commit,
                  returnTo,
                })}
                title={view.commit}
              >
                <GitCommitHorizontal size={16} aria-hidden="true" />
                {review ? 'Result commit' : 'View commit changes'}{' '}
                <code>{shortHash(view.commit)}</code>
              </Link>
            ) : null}
          </span>
        ) : null}
        <time dateTime={record.created_at} title={record.created_at}>
          {pr ? 'Updated ' : null}
          {historyTime(record.created_at)}
        </time>
        {execution && !facts.inProgress && facts.duration ? (
          <span>
            <Clock3 size={14} aria-hidden="true" /> {facts.duration}
          </span>
        ) : null}
        {view.snapshot ? (
          <Link href={reviewHref}>
            Open Review snapshot <ArrowRight size={14} />
          </Link>
        ) : null}
        {record.kind === 'pull-request' && fromPr !== Number(p.number) ? (
          <Link
            href={withReturnTo(
              pullRequestsHref(projectId, base, Number(p.number), 'checks', requested || undefined),
              returnTo
            )}
          >
            Open PR checks <ArrowRight size={14} />
          </Link>
        ) : null}
      </div>
      {facts.stale || pr ? (
        <p className={facts.stale ? styles.stale : undefined}>{facts.note}</p>
      ) : null}
      {facts.rationale ? (
        <p className={styles.rationale}>
          <strong>
            {facts.disposition === 'Overridden' ? 'Override reason' : 'Decision reason'}
          </strong>{' '}
          {facts.rationale}
        </p>
      ) : null}
      <details className={styles.version}>
        <summary>Version and evidence</summary>
        <div className={styles.links}>
          {view.workspace ? (
            <Link href={`${reviewHref}${reviewHref.includes('?') ? '&' : '?'}schemaDiagnostics=1`}>
              {view.snapshot ? 'Schema checks & impact' : 'Current Schema checks & impact'}
            </Link>
          ) : null}
          {view.workspace ? (
            <Link
              href={
                shell
                  ? workspaceShellLocation(base, view.branch)
                  : workspaceLocation(base, view.branch || null, workspaceQuery)
              }
            >
              {shell ? 'Open current Workspace' : 'Open Classic workspace'}
            </Link>
          ) : null}
          {view.commit ? (
            <Link href={checksHref(projectId, { repositoryPath, commit: view.commit })}>
              {view.snapshot ? `Runs for result ${shortHash(view.commit)}` : 'Commit runs'}
            </Link>
          ) : null}
          {view.workspace ? (
            <Link href={checksHref(projectId, { repositoryPath, workspace: view.workspace })}>
              Workspace run history
            </Link>
          ) : null}
          {view.commit ? (
            <Link
              href={withReturnTo(
                `${base}?${new URLSearchParams({ commit: view.commit })}`,
                returnTo
              )}
            >
              {view.snapshot
                ? `View result ${shortHash(view.commit)} in State`
                : 'View checked commit in State'}
            </Link>
          ) : null}
          {textValue(p.supersedes_snapshot_id) ? (
            <Link
              href={checksHref(projectId, {
                repositoryPath,
                recordId: `review:${textValue(p.supersedes_snapshot_id)}`,
              })}
            >
              View previous snapshot
            </Link>
          ) : null}
        </div>
        <dl className={styles.metadata}>
          <div>
            <dt>Record</dt>
            <dd>{record.address ?? record.id}</dd>
          </div>
          {record.address ? (
            <div>
              <dt>Internal ID</dt>
              <dd>{record.id}</dd>
            </div>
          ) : null}
          {Object.entries(metadata)
            .filter(([, value]) => value !== undefined && value !== null)
            .map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{textValue(value)}</dd>
              </div>
            ))}
        </dl>

        {review ? (
          <JsonDetails summary="Review snapshot JSON">
            <JsonBlock value={snapshot} />
          </JsonDetails>
        ) : null}
      </details>
    </section>
  );
}
