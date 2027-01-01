import { ArrowRight } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { JsonBlock, JsonDetails } from '@/components/shared/JsonView';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { shortHash } from '@/domain/format/formatters';
import {
  type CheckRecord,
  checkRecordView,
  orderedPrChecks,
  passedCheckCount,
} from '@/domain/project/checks';
import { checkExplanation, reviewEvidence } from '@/domain/project/runEvidence';
import { orderedFindings } from '@/domain/project/runFindings';
import { type LogSource, logTarget, runLogs } from '@/domain/project/runLogs';
import { initialCheck, runOverview } from '@/domain/project/runOverview';
import { runResult } from '@/domain/project/runRecords';
import { validationTrace } from '@/domain/project/runTrace';
import { useRunFields } from '@/hooks/projects/useRunFields';
import { useRunLogSearch } from '@/hooks/projects/useRunPagination';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { PullRequestRuns } from './PullRequestRuns';
import styles from './RunDetails.module.css';
import { FindingDetails, RunFindings } from './RunFindings';
import { RunLogs } from './RunLogs';
import { RunStatus } from './RunStatus';
import { RunSummary } from './RunSummary';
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
  const items =
    record.kind === 'pull-request' ? orderedPrChecks(view.items, (item) => item.title) : view.items;
  const findings = orderedFindings(view);
  const requested =
    params.get('check') ??
    findings.find((row) => row.id === params.get('finding'))?.checkId ??
    null;
  const missingCheck =
    record.kind === 'pull-request' &&
    Boolean(requested) &&
    !view.items.some((item) => item.id === requested);
  const selected = missingCheck ? undefined : initialCheck({ ...view, items }, requested);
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
  const panels = [
    { id: 'overview', label: 'Overview', count: 0 },
    { id: 'findings', label: 'Findings', count: findings.length },
    { id: 'trace', label: 'Trace', count: trace.entries.length },
    { id: 'logs', label: 'Logs', count: logs.sources.length },
  ].filter(
    ({ id, count }) => id === 'overview' || count > 0 || (id === 'logs' && logs.unavailable)
  );
  const panelChoice = useViewPreference({
    key: 't3x.run.panel',
    scope: { projectId },
    options: panels.map(({ id }) => id),
    defaultValue: 'overview',
  });
  const desiredPanel =
    params.get('panel') ??
    (requested || params.has('finding') || fromPr
      ? 'overview'
      : params.has('log') || params.has('line')
        ? 'logs'
        : params.has('step')
          ? 'trace'
          : panelChoice.value);
  // A saved preference may not apply to this record. Keep explicit old links readable.
  const panel = ['trace', 'logs', 'findings'].includes(desiredPanel) ? desiredPanel : 'overview';
  if (!panels.some((item) => item.id === panel)) {
    panels.push({ id: panel, label: panel[0].toUpperCase() + panel.slice(1), count: 0 });
  }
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
  const explanation = selected && checkExplanation(record, selected);
  const evidence = selected ? reviewEvidence(record, selected) : [];
  const showChecks = items.length > 1 || (missingCheck && items.length > 0);
  const singleWorkflow = record.kind === 'validation' && !trace.entries.length;
  const overview =
    singleWorkflow && !explanation && !currentFindings.length ? null : (
      <div className={styles.workbench} data-single={!showChecks || undefined}>
        {showChecks ? (
          <nav
            className={styles.items}
            data-pr={record.kind === 'pull-request' || undefined}
            aria-label="Checks in this record"
          >
            <div className={styles.checkHeader}>
              <strong>Checks</strong>
              <span>
                {passedCheckCount(items.filter((item) => item.status !== 'not_applicable'))}
              </span>
            </div>
            {items.map((item) => (
              <button
                ref={item.id === selected?.id ? selectedButton : undefined}
                aria-current={item.id === selected?.id ? 'true' : undefined}
                key={item.id}
                onClick={() => openCheck(item.id)}
                type="button"
              >
                <span>{item.title}</span>
                <RunStatus status={item.status} />
              </button>
            ))}
          </nav>
        ) : null}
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
              {selected.title && !singleWorkflow ? (
                <div className={styles.title}>
                  <h2>{selected.title}</h2>
                  <RunStatus status={selected.status} />
                </div>
              ) : null}
              {explanation ? <p>{explanation}</p> : null}
              {selected.findings.length ? (
                <section>
                  {findings.length > 3 || findings.length !== selected.findings.length ? (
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
                  ) : null}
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
              {evidence.length ? (
                <dl className={styles.metadata}>
                  {evidence.map(({ label, value, hash }) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{hash ? <code title={value}>{shortHash(value)}</code> : value}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              {selected.evidence !== undefined && typeof selected.evidence === 'object' ? (
                <JsonDetails key={selected.id} summary="Recorded evidence">
                  <JsonBlock value={selected.evidence} />
                </JsonDetails>
              ) : null}
            </>
          ) : (
            <p>
              {view.items.length || runResult(record, view).value === 'Not run yet'
                ? `No checks have run for this pull request.${facts.archived ? '' : ' Open it to run them.'}`
                : 'This project has no checks. Add a Schema, and every pull request is checked against its rules.'}
            </p>
          )}
        </section>
      </div>
    );
  return (
    <>
      <RunSummary
        record={record}
        view={view}
        facts={facts}
        projectId={projectId}
        repositoryPath={repositoryPath}
        returnTo={returnTo}
        fromPr={fromPr}
        requested={requested}
      />
      {panels.length === 1 ? (
        overview
      ) : (
        <Tabs
          value={panel}
          onValueChange={(value) => {
            panelChoice.select(value);
            update({ panel: value });
          }}
          className={styles.panels}
        >
          <TabsList aria-label="Run details" className={styles.tabs}>
            {panels.map(({ id, label, count }) => (
              <TabsTrigger key={id} value={id}>
                {label}
                {count ? <span>{count}</span> : null}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="overview">{overview}</TabsContent>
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
      )}
      {record.kind === 'pull-request' && (
        <PullRequestRuns record={record} projectId={projectId} params={params} />
      )}
    </>
  );
}
