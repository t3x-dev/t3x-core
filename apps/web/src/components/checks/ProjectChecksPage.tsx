'use client';

import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  CircleDashed,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { shortHash } from '@/domain/format/formatters';
import {
  CHECK_KIND_LABELS,
  type CheckRecord,
  checkRecordView,
  checksHref,
  checksReturnTo,
  decodeCheckRecordId,
  object,
  textValue,
} from '@/domain/project/checks';
import {
  getCanonicalRepositoryPath,
  getProjectIdHistoryPath,
  getProjectIdRepoPath,
  workspaceLocation,
} from '@/domain/project/repoPath';
import { workspaceReviewHref } from '@/domain/workspaces/reviewNavigation';
import { useProjectChecks } from '@/hooks/projects/useProjectChecks';
import { useRunPagination } from '@/hooks/projects/useRunPagination';
import { useNavigationReadyTiming } from '@/hooks/shared/useNavigationReadyTiming';
import { withReturnTo } from '@/utils/navigationReturn';
import styles from './ProjectChecksPage.module.css';

export function ProjectChecksPage({
  projectId,
  recordId: routeRecordId,
}: {
  projectId: string;
  recordId?: string;
}) {
  const recordId = decodeCheckRecordId(routeRecordId);
  const pathname = usePathname();
  const repositoryPath = getCanonicalRepositoryPath(pathname);
  const base = repositoryPath ?? getProjectIdRepoPath(projectId);
  const workspacesHref = workspaceLocation(base, 'main');
  const query = useSearchParams().toString();
  const router = useRouter();
  const params = new URLSearchParams(query);
  const pagination = useRunPagination(pathname, query, Boolean(recordId));
  const { current, refresh } = useProjectChecks(projectId, recordId, pagination.apiQuery);
  useNavigationReadyTiming('checks', Boolean(!recordId && current && !current.error));
  const recordAddress = recordId ? current?.records[0]?.address : undefined;
  useEffect(() => {
    if (!repositoryPath || !recordAddress || recordAddress === recordId) return;
    const href = checksHref(projectId, { repositoryPath, recordId: recordAddress });
    router.replace(`${href}${query ? `?${query}` : ''}${window.location.hash}`, { scroll: false });
  }, [projectId, query, recordAddress, recordId, repositoryPath, router]);
  const scopeKeys = ['kind', 'workspace', 'pr', 'commit', 'q'];
  const scoped = !recordId && (pagination.cursor || scopeKeys.some((key) => params.get(key)));
  const returnTo = checksReturnTo(params.get('returnTo'), projectId, pathname);
  const listParams = new URLSearchParams(pagination.cleanQuery);
  listParams.delete('check');
  listParams.delete('returnTo');
  const listHref = `${base}/checks${listParams.size ? `?${listParams}` : ''}`;
  const detailParams = new URLSearchParams(query);
  detailParams.delete('returnTo');
  const sourceHref = recordId ? (returnTo ?? listHref) : returnTo;
  function filter(name: string, value: string) {
    const next = new URLSearchParams(query);
    next.delete('cursor');
    if (value) next.set(name, value);
    else next.delete(name);
    if (pagination.cursor && next.toString() === pagination.cleanQuery) {
      pagination.openPage(null);
      return;
    }
    const href = `${pathname}${next.size ? `?${next}` : ''}${window.location.hash}`;
    if (next.toString() !== query) window.history.pushState(null, '', href);
  }
  return (
    <div className={styles.page}>
      <header className={recordId ? styles.header : `${styles.header} ${styles.listHeader}`}>
        <div>
          {sourceHref ? (
            <Link
              className={styles.back}
              href={sourceHref}
              onNavigate={(event) => {
                if (!pagination.returnToPrevious) return;
                event.preventDefault();
                router.back();
              }}
            >
              <ArrowLeft size={15} /> {returnTo ? 'Back to source' : 'Run'}
            </Link>
          ) : null}
          <h1>{recordId ? 'Run details' : 'Run'}</h1>
          <p>
            {recordId
              ? 'Results and evidence for the selected record.'
              : 'Review evidence, validation runs, and current pull request checks.'}
          </p>
        </div>
        <Button variant="outline" size="sm" disabled={!current} onClick={() => refresh()}>
          <RefreshCw size={14} /> Refresh
        </Button>
      </header>
      {!recordId ? (
        <div className={styles.toolbar} data-design-tools>
          <form
            className={styles.search}
            onSubmit={(event) => {
              event.preventDefault();
              filter('q', String(new FormData(event.currentTarget).get('q') ?? '').trim());
            }}
          >
            <input
              key={params.get('q') ?? ''}
              name="q"
              type="search"
              aria-label="Search run records"
              placeholder="Search names, Workspace, PR or record IDs…"
              defaultValue={params.get('q') ?? ''}
              maxLength={200}
            />
            <Button type="submit" variant="outline" size="sm">
              Search
            </Button>
          </form>
          <label>
            Record type
            <select
              value={params.get('kind') ?? ''}
              onChange={(e) => filter('kind', e.target.value)}
            >
              <option value="">All records</option>
              {Object.entries(CHECK_KIND_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {['workspace', 'pr', 'commit'].map((name) =>
            params.get(name) ? (
              <button
                key={name}
                className={styles.scope}
                onClick={() => filter(name, '')}
                type="button"
              >
                {name}: {params.get(name)} ×<span className="sr-only"> Clear {name} filter</span>
              </button>
            ) : null
          )}
          <Link href={workspacesHref}>
            Open Workspaces <ArrowRight size={14} />
          </Link>
        </div>
      ) : null}
      {!current ? (
        <output className={styles.empty}>Loading runs…</output>
      ) : current.error ? (
        <div role="alert" className={styles.empty}>
          <h2>Runs unavailable</h2>
          <p>{current.error}</p>
          <Button variant="outline" onClick={() => refresh()}>
            Try again
          </Button>
          {pagination.cursor ? (
            <Button variant="outline" onClick={() => pagination.openPage(null)}>
              Newest records
            </Button>
          ) : null}
        </div>
      ) : recordId && current.records[0] ? (
        <CheckDetails
          record={current.records[0]}
          projectId={projectId}
          repositoryPath={repositoryPath}
          returnTo={pathname + (detailParams.size ? '?' + detailParams : '')}
          selectedCheck={params.get('check')}
          onSelect={(id) => {
            const next = new URLSearchParams(query);
            next.set('check', id);
            pagination.replaceDetail(`${pathname}?${next}`);
          }}
        />
      ) : current.records.length ? (
        <>
          <RunRecords
            records={current.records}
            projectId={projectId}
            repositoryPath={repositoryPath}
            returnTo={listHref}
            onNavigate={pagination.rememberDetail}
          />
          <nav className={styles.pagination} aria-label="Run pagination">
            {pagination.cursor ? (
              <Button variant="outline" size="sm" onClick={() => pagination.openPage(null)}>
                Newest records
              </Button>
            ) : (
              <span />
            )}
            {current.next ? (
              <Button variant="outline" size="sm" onClick={() => pagination.openPage(current.next)}>
                Older records <ArrowRight size={14} />
              </Button>
            ) : null}
          </nav>
        </>
      ) : scoped ? (
        <div className={styles.empty}>
          <h2>No runs match this scope</h2>
          <p>Clear the search and filters to see the newest run records.</p>
          <Button
            variant="outline"
            onClick={() => {
              const next = new URLSearchParams(pagination.cleanQuery);
              for (const key of scopeKeys) next.delete(key);
              if (pagination.cursor && next.toString() === pagination.cleanQuery) {
                pagination.openPage(null);
                return;
              }
              window.history.pushState(
                null,
                '',
                `${pathname}${next.size ? `?${next}` : ''}${window.location.hash}`
              );
            }}
          >
            Clear filters
          </Button>
        </div>
      ) : (
        <div className={styles.empty}>
          <h2>No run records yet</h2>
          <p>
            Prepare a review in a Workspace or run checks from a pull request to record evidence.
          </p>
          <Link href={workspacesHref}>Open Workspaces</Link>
        </div>
      )}
    </div>
  );
}

function RunRecords({
  records,
  projectId,
  repositoryPath,
  returnTo,
  onNavigate,
}: {
  records: CheckRecord[];
  projectId: string;
  repositoryPath?: string;
  returnTo: string;
  onNavigate: (href: string) => void;
}) {
  const groups = new Map<string, { heading?: string; records: CheckRecord[] }>();
  for (const record of records) {
    const workspace = textValue(record.payload.workspace_id);
    const snapshot = object(record.payload.snapshot);
    const precondition = object(object(snapshot.review).precondition);
    const revision = precondition.workspaceRevision;
    if (record.kind === 'review' && workspace && Number.isSafeInteger(revision)) {
      const key = JSON.stringify([workspace, revision]);
      const branch = textValue(precondition.refName);
      const heading = `${workspace === `workspace_branch:${branch}` ? branch : workspace} · r${revision}`;
      const group = groups.get(key);
      if (group) group.records.push(record);
      else groups.set(key, { heading, records: [record] });
    } else {
      groups.set(record.id, { records: [record] });
    }
  }

  return (
    <section className={styles.list} aria-label="Run records">
      {Array.from(groups, ([key, group]) => {
        const showTransition =
          new Set(group.records.map((record) => record.payload.transition_id)).size > 1;
        const rows = group.records.map((record) => {
          const view = checkRecordView(record);
          const snapshot = object(record.payload.snapshot);
          const decision = textValue(object(object(snapshot.transition).decision).outcome);
          const snapshotId = view.snapshot || record.id.replace(/^review:/, '');
          const transition = textValue(record.payload.transition_id);
          const href = checksHref(projectId, {
            repositoryPath,
            recordId: record.address ?? record.id,
            returnTo,
          });
          return (
            <Link
              className={styles.row}
              key={record.id}
              href={href}
              onNavigate={() => onNavigate(href)}
            >
              <Status status={view.status} />
              <div className={styles.rowMain}>
                {group.heading ? (
                  <>
                    <strong title={snapshotId}>
                      Snapshot {snapshotId.replace(/^rvs_/, '').slice(0, 8)}
                    </strong>
                    <span>
                      {view.commit
                        ? 'Committed'
                        : decision
                          ? `Decision: ${decision}`
                          : 'No decision recorded'}
                    </span>
                    {showTransition && transition ? (
                      <span title={transition}>
                        Transition {transition.replace(/^trn_/, '').slice(0, 8)}
                      </span>
                    ) : null}
                  </>
                ) : (
                  <>
                    <strong>{view.title}</strong>
                    <span>{view.target}</span>
                  </>
                )}
              </div>
              <div className={styles.rowMeta}>
                {!group.heading ? <span>{CHECK_KIND_LABELS[record.kind]}</span> : null}
                <time dateTime={record.created_at}>
                  {formatDate(
                    record.created_at,
                    group.heading
                      ? {
                          year: 'numeric',
                          month: 'numeric',
                          day: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                          second: '2-digit',
                          fractionalSecondDigits: 3,
                        }
                      : undefined
                  )}
                </time>
              </div>
              <ArrowRight size={16} />
            </Link>
          );
        });
        return group.heading ? (
          <details key={key} className={styles.runGroup} open>
            <summary>
              <ChevronRight size={15} aria-hidden="true" />
              <strong>{group.heading}</strong>
              <span>
                {group.records.length} {group.records.length === 1 ? 'snapshot' : 'snapshots'} on
                this page
              </span>
            </summary>
            {rows}
          </details>
        ) : (
          rows
        );
      })}
    </section>
  );
}

function CheckDetails({
  record,
  returnTo,
  projectId,
  repositoryPath,
  selectedCheck,
  onSelect,
}: {
  record: CheckRecord;
  projectId: string;
  repositoryPath?: string;
  returnTo: string;
  selectedCheck: string | null;
  onSelect: (id: string) => void;
}) {
  const view = checkRecordView(record);
  const p = record.payload;
  const selected =
    view.items.find((item) => item.id === selectedCheck) ??
    view.items.find((item) => !['passed', 'skipped', 'not_applicable'].includes(item.status)) ??
    view.items[0];
  const base = repositoryPath ?? getProjectIdRepoPath(projectId);
  const snapshot = object(p.snapshot);
  const precondition = object(object(snapshot.review).precondition);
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
          Transition: p.transition_id,
          Revision: precondition.workspaceRevision,
          'Base head': precondition.refHead,
          'Review digest': p.review_digest,
          'Policy digest': precondition.policyDigest,
          Decision: object(object(snapshot.transition).decision).outcome,
          'Previous snapshot': p.supersedes_snapshot_id,
        }
      : record.kind === 'pull-request'
        ? {
            'Source head': p.source_commit_hash,
            'Target head': p.target_base_commit_hash,
            'PR status': p.status,
          }
        : {
            Subject: p.subject_hash ?? p.commit_hash,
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
    <>
      <section className={styles.summary} aria-label="Checked target" data-design-card>
        <div className={styles.title}>
          <Status status={view.status} />
          <h2>{view.title}</h2>
          <span className={styles.kind}>{CHECK_KIND_LABELS[record.kind]}</span>
        </div>
        <p>{view.notice}</p>
        <div className={styles.identifier}>
          <code title={record.id}>{record.address ?? record.id}</code>
          <time dateTime={record.created_at}>
            {record.kind === 'pull-request' ? 'Updated ' : 'Recorded '}
            {formatDate(record.created_at)}
          </time>
        </div>
        <div className={styles.actions}>
          {view.snapshot ? (
            <Link href={reviewHref}>
              Open Review snapshot <ArrowRight size={14} />
            </Link>
          ) : null}
          {view.workspace ? (
            <Link href={`${reviewHref}${reviewHref.includes('?') ? '&' : '?'}schemaDiagnostics=1`}>
              Schema checks & impact <ArrowRight size={14} />
            </Link>
          ) : null}
          {view.workspace ? (
            <Link href={workspaceLocation(base, view.branch || null, workspaceQuery)}>
              Open current Workspace <ArrowRight size={14} />
            </Link>
          ) : null}
          {record.kind === 'pull-request' ? (
            <Link
              href={`${base}${repositoryPath ? '/pull-requests?' : '?tab=pull-requests&'}pr=${p.number}&prTab=checks`}
            >
              Open PR checks <ArrowRight size={14} />
            </Link>
          ) : null}
          {view.commit ? (
            <Link href={checksHref(projectId, { repositoryPath, commit: view.commit })}>
              Commit runs <ArrowRight size={14} />
            </Link>
          ) : null}
          {view.workspace ? (
            <Link href={checksHref(projectId, { repositoryPath, workspace: view.workspace })}>
              Workspace run history <ArrowRight size={14} />
            </Link>
          ) : null}
          {view.commit ? (
            <>
              <Link
                href={getProjectIdHistoryPath(projectId, {
                  repositoryPath,
                  branch: view.branch,
                  commit: view.commit,
                  returnTo,
                })}
                title={view.commit}
              >
                {view.snapshot ? 'Result commit' : 'View commit changes'}{' '}
                <code>{shortHash(view.commit)}</code> <ArrowRight size={14} />
              </Link>
              <Link
                href={withReturnTo(
                  `${base}?${new URLSearchParams({ commit: view.commit })}`,
                  returnTo
                )}
              >
                View checked commit in State <ArrowRight size={14} />
              </Link>
            </>
          ) : null}
        </div>
        <details>
          <summary>Checked version and evidence identifiers</summary>
          <dl className={styles.metadata}>
            {Object.entries(metadata)
              .filter(([, value]) => value !== undefined && value !== null)
              .map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{textValue(value)}</dd>
                </div>
              ))}
          </dl>
        </details>
      </section>
      <div className={styles.workbench}>
        <nav className={styles.items} aria-label="Checks in this record">
          {view.items.map((item) => (
            <button
              aria-current={item.id === selected?.id ? 'true' : undefined}
              key={item.id}
              onClick={() => onSelect(item.id)}
              type="button"
            >
              <span>{item.title}</span>
              <Status status={item.status} />
            </button>
          ))}
        </nav>
        <section className={styles.detail} aria-label="Selected check" data-design-card>
          {selected ? (
            <>
              <div className={styles.title}>
                <h2>{selected.title}</h2>
                <Status status={selected.status} />
              </div>
              <p>{selected.summary}</p>
              {selected.findings.length ? (
                <section>
                  <h3>Findings ({selected.findings.length})</h3>
                  {selected.findings.map((finding, index) => (
                    <div
                      className={styles.finding}
                      key={`${finding.code}:${finding.path}:${index}`}
                    >
                      <strong>{finding.code}</strong>
                      <code>{finding.path}</code>
                      <p>{finding.message}</p>
                    </div>
                  ))}
                  {view.workspace ? (
                    <p>
                      These paths belong to the recorded input. Open the current Workspace to make
                      changes.
                    </p>
                  ) : null}
                </section>
              ) : null}
              {selected.log ? (
                <section>
                  <h3>Log excerpt</h3>
                  <pre>{selected.log}</pre>
                  {selected.truncated ? <p>The stored log is truncated.</p> : null}
                </section>
              ) : null}
              {selected.evidence !== undefined ? (
                <details>
                  <summary>Recorded evidence</summary>
                  <pre>{JSON.stringify(selected.evidence, null, 2)}</pre>
                </details>
              ) : null}
            </>
          ) : (
            <p>No check results have been recorded for this PR. Open the PR to run its checks.</p>
          )}
        </section>
      </div>
      {record.kind === 'review' ? (
        <details>
          <summary>Recorded review, decision and object references</summary>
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
          <pre className="mt-2 max-h-96 overflow-auto rounded-md border border-[var(--stroke-divider)] p-3 text-xs">
            {JSON.stringify(snapshot, null, 2)}
          </pre>
        </details>
      ) : null}
    </>
  );
}

function Status({ status }: { status: string }) {
  const passed = status === 'passed';
  const failed = ['failed', 'blocked', 'timed_out', 'environment_required'].includes(status);
  const Icon = passed ? CheckCircle2 : failed ? XCircle : CircleDashed;
  return (
    <span className={`${styles.status} ${passed ? styles.passed : failed ? styles.failed : ''}`}>
      <Icon size={15} aria-hidden="true" />
      {status.replaceAll('_', ' ') || 'Unknown'}
    </span>
  );
}
function formatDate(value: string, options?: Intl.DateTimeFormatOptions) {
  return Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString(undefined, options)
    : 'Time not recorded';
}
