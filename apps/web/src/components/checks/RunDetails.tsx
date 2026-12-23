import { ArrowRight, CheckCircle2, CircleDashed, Clock3, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { shortHash } from '@/domain/format/formatters';
import {
  type CheckRecord,
  checkRecordView,
  checksHref,
  object,
  orderedPrChecks,
  passedCheckCount,
  textValue,
} from '@/domain/project/checks';
import {
  getProjectIdHistoryPath,
  getProjectIdRepoPath,
  pullRequestsHref,
  workspaceLocation,
} from '@/domain/project/repoPath';
import { orderedFindings } from '@/domain/project/runFindings';
import { type LogSource, logTarget, runLogs } from '@/domain/project/runLogs';
import { initialCheck, runOverview } from '@/domain/project/runOverview';
import { resultLabel } from '@/domain/project/runRecords';
import { validationTrace } from '@/domain/project/runTrace';
import { workspaceReviewHref } from '@/domain/workspaces/reviewNavigation';
import { useRunFields } from '@/hooks/projects/useRunFields';
import { useRunLogSearch } from '@/hooks/projects/useRunPagination';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { withReturnTo } from '@/utils/navigationReturn';
import styles from './RunDetails.module.css';
import { FindingDetails, RunFindings } from './RunFindings';
import { RunLogs } from './RunLogs';
import { RunTrace } from './RunTrace';

export function RunDetails({
  record,
  fromPr,
  returnTo,
  projectId,
  repositoryPath,
  params,
  update,
}: {
  record: CheckRecord;
  fromPr?: number;
  projectId: string;
  repositoryPath?: string;
  returnTo: string;
  params: URLSearchParams;
  update: (values: Record<string, string | null>) => void;
}) {
  const view = checkRecordView(record);
  const p = record.payload;
  const items =
    record.kind === 'pull-request' ? orderedPrChecks(view.items, (item) => item.title) : view.items;
  const requested = params.get('check');
  const missingCheck =
    record.kind === 'pull-request' &&
    Boolean(requested) &&
    !view.items.some((item) => item.id === requested);
  const selected = missingCheck ? undefined : initialCheck({ ...view, items }, requested);
  const findings = orderedFindings(view);
  const linkField = useRunFields(
    record,
    projectId,
    repositoryPath,
    findings.some((row) => Boolean(row.finding.path))
  );
  function fieldHref(path: string, id: string) {
    if (!linkField) return;
    const report = new URL(returnTo, 'https://t3x.local');
    report.searchParams.set('finding', id);
    return linkField(path, report.pathname + report.search);
  }
  const trace = validationTrace(record);
  const logs = runLogs(view, trace, findings);
  const selectedLog = selected ? logs.forCheck.get(selected.id) : undefined;
  const logSource = useViewPreference({
    key: 't3x.run.log-source:' + record.id,
    scope: { projectId },
    options: logs.sources.map((source) => source.id),
    defaultValue: selectedLog?.id ?? logs.sources[0]?.id ?? '',
  });
  const preferredLog = requested ? selectedLog?.id : logSource.value;
  const [search, setSearch] = useRunLogSearch(
    projectId,
    record.id,
    params.get('log') ?? preferredLog ?? logs.sources[0]?.id
  );
  const openLog = (source: LogSource) => {
    setSearch('');
    update(logTarget(source));
  };
  const findingLink = (id: string) => {
    const source = logs.forFinding.get(id);
    return source ? () => openLog(source) : undefined;
  };
  const panelChoice = useViewPreference({
    key: 't3x.run.panel',
    scope: { projectId },
    options: ['overview', 'trace', 'findings', 'logs'],
    defaultValue: 'overview',
  });
  const panel =
    params.get('panel') ??
    (requested || params.has('finding') || fromPr
      ? 'overview'
      : params.has('log') || params.has('line')
        ? 'logs'
        : params.has('step')
          ? 'trace'
          : panelChoice.value);
  const selectedButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (
      record.kind === 'pull-request' &&
      requested &&
      selected?.id === requested &&
      (!panel || panel === 'overview')
    ) {
      selectedButton.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [panel, record.kind, requested, selected?.id]);
  const openCheck = (id: string, finding: string | null = null) =>
    update({ panel: null, check: id, finding });
  const currentFindings = findings.filter((row) => row.checkId === selected?.id);
  const chosen = currentFindings.find((row) => row.id === params.get('finding'));
  const preview = chosen
    ? [chosen, ...currentFindings.filter((row) => row !== chosen)]
    : currentFindings;
  const facts = runOverview(record, view);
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
          'Result commit': view.commit || undefined,
          'Decision time': object(object(snapshot.transition).decision).decidedAt,
        }
      : record.kind === 'pull-request'
        ? {
            'Source head': p.source_commit_hash,
            'Target head': p.target_base_commit_hash,
            'PR status': p.status,
          }
        : {
            Subject: p.subject_hash ?? p.commit_hash,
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
    <>
      <section className={styles.summary} aria-label="Checked target">
        <header className={styles.subject}>
          <div>
            <h2>{facts.subject}</h2>
            <span>{facts.scope}</span>
            {record.kind === 'review' && facts.identity ? (
              <code title={facts.identity}>
                Snapshot {facts.identity.replace(/^rvs_/, '').slice(0, 8)}
              </code>
            ) : null}
            {view.snapshot && textValue(precondition.refHead) ? (
              <code title={textValue(precondition.refHead)}>
                Base commit {shortHash(textValue(precondition.refHead))}
              </code>
            ) : null}
            {record.kind === 'validation' && facts.identity ? (
              <code title={facts.identity}>Input {shortHash(facts.identity)}</code>
            ) : null}
            {record.kind === 'pull-request' && facts.identity ? (
              <code title={facts.identity}>Source {shortHash(facts.identity)}</code>
            ) : null}
            {record.kind === 'pull-request' && textValue(p.target_base_commit_hash) ? (
              <code title={textValue(p.target_base_commit_hash)}>
                Target base {shortHash(textValue(p.target_base_commit_hash))}
              </code>
            ) : null}
          </div>
          <div>
            <time dateTime={record.created_at} title={record.created_at}>
              {record.kind === 'pull-request' ? 'Updated ' : 'Recorded '}
              {formatDate(record.created_at)}
            </time>
            {!facts.inProgress && (record.kind === 'schema' || record.kind === 'validation') ? (
              <span className={styles.duration}>
                <Clock3 size={13} aria-hidden="true" />
                {facts.duration ?? 'Duration not recorded'}
              </span>
            ) : null}
          </div>
        </header>
        <dl className={styles.facts}>
          <div>
            <dt>{record.kind === 'review' ? 'Evidence' : 'Execution'}</dt>
            <dd>{facts.execution}</dd>
            <dd className={styles.fine}>
              {record.kind === 'review'
                ? (facts.duration ?? 'No overall duration recorded')
                : record.kind === 'pull-request'
                  ? facts.archived
                    ? 'Checks at the recorded revisions'
                    : view.items.length
                      ? passedCheckCount(view.items)
                      : 'No checks recorded'
                  : textValue(p.provider ?? p.validator_version) || 'Saved validation'}
            </dd>
          </div>
          <div>
            <dt>{record.kind === 'pull-request' ? 'Overall check result' : 'Check result'}</dt>
            <dd>
              <Status
                status={facts.result}
                label={facts.inProgress ? 'Pending result' : resultLabel(facts.result)}
              />
            </dd>
            {record.kind !== 'pull-request' ||
            facts.result === 'failed' ||
            facts.result === 'blocked' ? (
              <dd className={styles.fine}>{facts.checkDetail}</dd>
            ) : null}
          </div>
          <div>
            <dt>Applies to</dt>
            <dd className={facts.stale ? styles.stale : undefined}>{facts.applicability}</dd>
            <dd className={styles.fine}>{facts.note}</dd>
          </div>
          <div>
            <dt>{record.kind === 'pull-request' ? 'PR status' : 'Decision / commit'}</dt>
            <dd>{facts.disposition}</dd>
            {facts.rationale && facts.rationale.length <= 72 ? (
              <dd className={styles.fine}>Reason · {facts.rationale}</dd>
            ) : null}
            <dd className={styles.fine}>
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
                  {view.snapshot ? 'Result commit' : 'View commit changes'}{' '}
                  <code>{shortHash(view.commit)}</code> <ArrowRight size={13} />
                </Link>
              ) : record.kind === 'review' ? (
                'No commit in this snapshot'
              ) : record.kind === 'pull-request' ? (
                'Separate from the check result'
              ) : (
                'No decision in this record'
              )}
            </dd>
          </div>
        </dl>
        {facts.rationale && facts.rationale.length > 72 ? (
          <div className={styles.rationale}>
            <strong>Decision reason</strong> {facts.rationale}
          </div>
        ) : null}
        <div className={styles.actions}>
          {view.snapshot ? (
            <Link href={reviewHref}>
              Open Review snapshot <ArrowRight size={14} />
            </Link>
          ) : null}
          {view.workspace ? (
            <Link href={`${reviewHref}${reviewHref.includes('?') ? '&' : '?'}schemaDiagnostics=1`}>
              {view.snapshot ? 'Schema checks & impact' : 'Current Schema checks & impact'}{' '}
              <ArrowRight size={14} />
            </Link>
          ) : null}
          {view.workspace ? (
            <Link href={workspaceLocation(base, view.branch || null, workspaceQuery)}>
              Open current Workspace <ArrowRight size={14} />
            </Link>
          ) : null}
          {record.kind === 'pull-request' && fromPr !== Number(p.number) ? (
            <Link
              href={withReturnTo(
                pullRequestsHref(
                  projectId,
                  base,
                  Number(p.number),
                  'checks',
                  requested || undefined
                ),
                returnTo
              )}
            >
              Open PR checks <ArrowRight size={14} />
            </Link>
          ) : null}
          {view.commit ? (
            <Link href={checksHref(projectId, { repositoryPath, commit: view.commit })}>
              {view.snapshot ? `Runs for result ${shortHash(view.commit)}` : 'Commit runs'}{' '}
              <ArrowRight size={14} />
            </Link>
          ) : null}
          {view.workspace ? (
            <Link href={checksHref(projectId, { repositoryPath, workspace: view.workspace })}>
              Workspace run history <ArrowRight size={14} />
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
                : 'View checked commit in State'}{' '}
              <ArrowRight size={14} />
            </Link>
          ) : null}
        </div>
        <details>
          <summary>Checked version and evidence identifiers</summary>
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
        </details>
      </section>
      <Tabs
        value={panel === 'trace' || panel === 'findings' || panel === 'logs' ? panel : 'overview'}
        onValueChange={(value) => {
          panelChoice.select(value as typeof panelChoice.value);
          update({ panel: value });
        }}
        className={styles.panels}
      >
        <TabsList aria-label="Run details" className={styles.tabs}>
          <TabsTrigger value="overview">
            Overview{' '}
            <span>
              {view.items.length} {view.items.length === 1 ? 'check' : 'checks'}
            </span>
          </TabsTrigger>
          <TabsTrigger value="findings">
            Findings <span>{findings.length}</span>
          </TabsTrigger>
          <TabsTrigger value="trace">
            Trace <span>{trace.entries.length}</span>
          </TabsTrigger>
          <TabsTrigger value="logs">
            Logs <span>{logs.sources.length}</span>
          </TabsTrigger>
        </TabsList>
        <TabsContent value="overview">
          <div className={styles.workbench}>
            <nav
              className={styles.items}
              data-pr={record.kind === 'pull-request' || undefined}
              aria-label="Checks in this record"
            >
              {items.map((item) => (
                <button
                  ref={item.id === selected?.id ? selectedButton : undefined}
                  aria-current={item.id === selected?.id ? 'true' : undefined}
                  key={item.id}
                  onClick={() => openCheck(item.id)}
                  type="button"
                >
                  <span>{item.title}</span>
                  <Status status={item.status} />
                </button>
              ))}
            </nav>
            <section className={styles.detail} aria-label="Selected check">
              {missingCheck ? (
                <p role="alert">
                  The linked result is no longer in the saved PR summary. Select a current check
                  {facts.identity ? (
                    <>
                      {' '}
                      for source <code title={facts.identity}>{shortHash(facts.identity)}</code>
                    </>
                  ) : null}
                  {'.'}
                </p>
              ) : selected ? (
                <>
                  <div className={styles.title}>
                    <h2>{selected.title}</h2>
                    <Status status={selected.status} />
                  </div>
                  {selected.summary && selected.summary !== selected.status ? (
                    <p>{selected.summary}</p>
                  ) : null}
                  {selected.findings.length ? (
                    <section>
                      <div className={styles.previewHead}>
                        <h3>Findings ({selected.findings.length})</h3>
                        <button
                          className={styles.showAll}
                          type="button"
                          onClick={() => update({ panel: 'findings', severity: null })}
                        >
                          View all findings <ArrowRight size={13} aria-hidden="true" />
                        </button>
                      </div>
                      {preview.slice(0, 3).map((row) => (
                        <FindingDetails
                          key={row.id}
                          finding={row.finding}
                          selected={row === chosen}
                          fieldHref={fieldHref(row.finding.path, row.id)}
                          onLog={findingLink(row.id)}
                        />
                      ))}
                    </section>
                  ) : null}
                  {selected.log ? (
                    <section>
                      <div className={styles.previewHead}>
                        <h3>Log excerpt</h3>
                        {selectedLog ? (
                          <button
                            type="button"
                            className={styles.showAll}
                            onClick={() => openLog(selectedLog)}
                          >
                            View in Logs <ArrowRight size={13} />
                          </button>
                        ) : null}
                      </div>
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
                <p>
                  No check results have been recorded for this PR.
                  {facts.archived ? null : ' Open the PR to run its checks.'}
                </p>
              )}
            </section>
          </div>
        </TabsContent>
        <TabsContent value="findings">
          <RunFindings
            projectId={projectId}
            rows={findings}
            fieldHref={fieldHref}
            selectedId={params.get('finding')}
            severity={params.get('severity')}
            update={update}
            openCheck={openCheck}
            logFor={findingLink}
          />
        </TabsContent>
        <TabsContent value="trace">
          <RunTrace
            logFor={(id) => {
              const source = logs.forCheck.get(id);
              return source ? () => openLog(source) : undefined;
            }}
            trace={trace}
            selected={params.get('step')}
            onSelect={(step) => update({ step })}
          />
        </TabsContent>
        <TabsContent value="logs">
          <RunLogs
            recordId={record.address ?? record.id}
            sources={logs.sources}
            unavailable={logs.unavailable}
            preferred={preferredLog}
            onChooseSource={logSource.select}
            query={search}
            setQuery={setSearch}
            params={params}
            update={update}
          />
        </TabsContent>
      </Tabs>
      {record.kind === 'review' ? (
        <details className={styles.raw}>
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

function Status({ status, label }: { status: string; label?: string }) {
  const passed = status === 'passed';
  const failed = ['failed', 'blocked', 'timed_out', 'environment_required'].includes(status);
  const Icon = passed ? CheckCircle2 : failed ? XCircle : CircleDashed;
  return (
    <span className={`${styles.status} ${passed ? styles.passed : failed ? styles.failed : ''}`}>
      <Icon size={15} aria-hidden="true" />
      {label || status.replaceAll('_', ' ') || 'Unknown'}
    </span>
  );
}
function formatDate(value: string, options?: Intl.DateTimeFormatOptions) {
  return Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString(undefined, options)
    : 'Time not recorded';
}
