'use client';

import { ArrowLeft, ArrowRight, ListChecks, RotateCw, Search } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { PageTitle } from '@/components/page/PageLayout';
import { StartRow } from '@/components/project/RepositoryStart';
import { Button } from '@/components/ui/button';
import { shortHash } from '@/domain/format/formatters';
import { CHECK_KIND_LABELS, checksHref, decodeCheckRecordId } from '@/domain/project/checks';
import {
  getCanonicalRepositoryPath,
  getProjectIdRepoPath,
  repositoryBranch,
  repositoryBranchHref,
  workspaceShellLocation,
} from '@/domain/project/repoPath';
import { prChecksNumber, runLocations, runReturnLabel } from '@/domain/project/runNavigation';
import { RUN_RESULTS, recordLabel, reviewTarget, runTitle } from '@/domain/project/runRecords';
import { usePageCheck } from '@/hooks/projects/usePageCheck';
import { useProjectChecks } from '@/hooks/projects/useProjectChecks';
import { useRunPagination } from '@/hooks/projects/useRunPagination';
import { useSchemaCheck } from '@/hooks/projects/useSchemaCheck';
import { useNavigationReadyTiming } from '@/hooks/shared/useNavigationReadyTiming';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { EvaluationRecords } from './EvaluationRecords';
import { PageCheckSummary } from './PageCheckSummary';
import styles from './ProjectChecksPage.module.css';
import { RunAgents } from './RunAgents';
import { RunDetails } from './RunDetails';
import { RunHeader, type RunView } from './RunHeader';
import { RunRecords } from './RunRecords';
import { SchemaCheckSummary } from './SchemaCheckSummary';

interface ProjectChecksProps {
  projectId: string;
  recordId?: string;
}

export function ProjectChecksPage(props: ProjectChecksProps) {
  const search = useSearchParams();
  const section = useViewPreference({
    key: 't3x.run.section',
    scope: { projectId: props.projectId },
    options: ['checks', 'evaluations', 'agents'],
    defaultValue: 'checks',
  });
  const unqualified = !Array.from(search.keys()).some((key) => key !== 'tab');
  const view = props.recordId
    ? 'checks'
    : unqualified
      ? section.value
      : (search.get('view') ?? 'checks');
  if (view === 'evaluations')
    return <EvaluationRecords projectId={props.projectId} onChoose={section.select} />;
  if (view === 'agents') return <RunAgents projectId={props.projectId} onChoose={section.select} />;
  return <CheckRecordsPage {...props} onChoose={section.select} />;
}

/** Search and filters stand open from this many runs. Before that, one press opens them. */
const MANY_RUNS = 10;

function CheckRecordsPage({
  projectId,
  recordId: routeRecordId,
  onChoose,
}: ProjectChecksProps & { onChoose: (view: RunView) => void }) {
  const recordId = decodeCheckRecordId(routeRecordId);
  const pathname = usePathname();
  const repositoryPath = getCanonicalRepositoryPath(pathname);
  const base = repositoryPath ?? getProjectIdRepoPath(projectId);
  const router = useRouter();
  const params = new URLSearchParams(useSearchParams());
  const kind = useViewPreference({
    key: 't3x.run.kind',
    scope: { projectId },
    options: ['', ...Object.keys(CHECK_KIND_LABELS)],
    defaultValue: '',
  });
  const result = useViewPreference({
    key: 't3x.run.result',
    scope: { projectId },
    options: ['', ...Object.keys(RUN_RESULTS)],
    defaultValue: '',
  });
  // A linked PR, commit, or filtered list must not inherit extra constraints.
  if (!recordId && !Array.from(params.keys()).some((key) => key !== 'tab' && key !== 'view')) {
    if (kind.value) params.set('kind', kind.value);
    if (result.value) params.set('result', result.value);
  }
  const query = params.toString();
  const pagination = useRunPagination(pathname, query, Boolean(recordId));
  const { current, refresh } = useProjectChecks(projectId, recordId, pagination.apiQuery);
  useNavigationReadyTiming('checks', Boolean(!recordId && current && !current.error));
  const recordAddress = recordId ? current?.records[0]?.address : undefined;
  useEffect(() => {
    if (!repositoryPath || !recordAddress || recordAddress === recordId) return;
    const href = checksHref(projectId, { repositoryPath, recordId: recordAddress });
    router.replace(`${href}${query ? `?${query}` : ''}${window.location.hash}`, { scroll: false });
  }, [projectId, query, recordAddress, recordId, repositoryPath, router]);
  const scopeKeys = ['kind', 'workspace', 'pr', 'commit', 'q', 'result'];
  const scoped = !recordId && (pagination.cursor || scopeKeys.some((key) => params.get(key)));
  const {
    source: returnTo,
    listHref,
    reportHref,
  } = runLocations(base, projectId, pathname, params);
  const origin = returnTo ? new URL(returnTo, 'https://t3x.local') : null;
  const branch =
    repositoryBranch(pathname, params) ??
    (origin && repositoryBranch(origin.pathname, origin.searchParams));
  const workspaceHref = workspaceShellLocation(base, branch);
  const checkedBranch = branch ?? 'main';
  // The answer covers the newest version, so a filtered or older list does not repeat it.
  const showSchemaCheck = !recordId && !scoped;
  const schema = useSchemaCheck(projectId, checkedBranch, showSchemaCheck);
  const page = usePageCheck(projectId, schema.head, showSchemaCheck);
  // An empty list can still have reviews to search or filter: they are left out of it.
  const [finding, setFinding] = useState(false);
  const manyRuns = Boolean(current?.next || (current && current.records.length >= MANY_RUNS));
  const showTools = !recordId && Boolean(scoped || finding || manyRuns);
  const record = recordId ? current?.records[0] : undefined;
  const target = record && reviewTarget(record);
  const title = record && runTitle(record);
  const reviewLabel =
    record?.kind === 'review' && title !== recordLabel(record) ? recordLabel(record) : '';
  const context = [reviewLabel, target?.name].filter(Boolean).join(' · ');
  const sourceHref = recordId ? (returnTo ?? listHref) : returnTo;
  function refreshPage() {
    refresh();
    if (showSchemaCheck) {
      schema.refresh();
      page.refresh();
    }
  }
  function clearFilters() {
    // The search stays, so the next one can start right away.
    setFinding(true);
    kind.select('');
    result.select('');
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
  }
  function filter(name: string, value: string) {
    if (name === 'kind') kind.select(value);
    if (name === 'result') result.select(value);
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
  const refreshButton = (
    <Button variant="outline" size="sm" disabled={!current} onClick={refreshPage}>
      <RotateCw size={14} /> Refresh
    </Button>
  );
  return (
    <div className={styles.page}>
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
          <ArrowLeft size={15} />{' '}
          {returnTo
            ? runReturnLabel(base, returnTo, recordId ? current?.records[0] : undefined)
            : 'Run'}
        </Link>
      ) : null}
      {recordId ? (
        <PageTitle title={title ?? 'Run details'} action={refreshButton}>
          {context ? <span className={styles.context}>{context}</span> : null}
        </PageTitle>
      ) : (
        <RunHeader
          base={base}
          view="checks"
          onChoose={onChoose}
          action={
            <>
              {current && !showTools ? (
                <Button variant="ghost" size="sm" onClick={() => setFinding(true)}>
                  <Search size={14} /> Find a run
                </Button>
              ) : null}
              {refreshButton}
            </>
          }
        />
      )}
      {showSchemaCheck ? (
        <SchemaCheckSummary
          projectId={projectId}
          repositoryPath={repositoryPath}
          branch={checkedBranch}
          head={schema.head}
          check={schema.check}
          failed={schema.failed}
        />
      ) : null}
      {showSchemaCheck && schema.head && page.design ? (
        <PageCheckSummary
          branch={checkedBranch}
          head={schema.head}
          design={page.design}
          href={repositoryBranchHref(base, '', checkedBranch, new URLSearchParams('share=page'))}
        />
      ) : null}
      {showTools ? (
        <div className={styles.toolbar}>
          <form
            className={styles.search}
            onSubmit={(event) => {
              event.preventDefault();
              filter('q', String(new FormData(event.currentTarget).get('q') ?? '').trim());
            }}
          >
            <label className={styles.searchField}>
              <Search size={15} aria-hidden="true" />
              <input
                key={params.get('q') ?? ''}
                name="q"
                type="search"
                aria-label="Search run records"
                placeholder="Search runs, IDs or versions"
                title="Try list/title, main · r31, Review #20, Commit #10, a hash or PR #2"
                defaultValue={params.get('q') ?? ''}
                // biome-ignore lint/a11y/noAutofocus: it opens because the person pressed Find a run.
                autoFocus={finding}
                maxLength={200}
              />
            </label>
            <Button type="submit" variant="outline" size="sm">
              Search
            </Button>
          </form>
          <label>
            <span className="sr-only">Record type</span>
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
          <label>
            <span className="sr-only">Check result</span>
            <select
              value={params.get('result') ?? ''}
              onChange={(event) => filter('result', event.target.value)}
            >
              <option value="">All results</option>
              {Object.entries(RUN_RESULTS).map(([value, label]) => (
                <option value={value} key={value}>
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
                title={params.get(name) || undefined}
                onClick={() => filter(name, '')}
                type="button"
              >
                {name}: {name === 'commit' ? shortHash(params.get(name) || '') : params.get(name)} ×
                <span className="sr-only"> Clear {name} filter</span>
              </button>
            ) : null
          )}
          {scoped ? (
            <button type="button" className={styles.clear} onClick={clearFilters}>
              Clear filters
            </button>
          ) : null}
        </div>
      ) : null}
      {!current ? (
        <output className={styles.empty}>Loading runs…</output>
      ) : current.error ? (
        <div role="alert" className={styles.empty}>
          <h2>Runs did not load</h2>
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
        <RunDetails
          key={current.records[0].id}
          record={current.records[0]}
          projectId={projectId}
          repositoryPath={repositoryPath}
          returnTo={reportHref}
          fromPr={prChecksNumber(base, returnTo)}
          params={params}
          update={(values) => {
            const next = new URLSearchParams(query);
            for (const [key, value] of Object.entries(values)) {
              if (value === null || value === '') next.delete(key);
              else next.set(key, value);
            }
            pagination.replaceDetail(pathname + (next.size ? '?' + next : ''));
          }}
        />
      ) : current.records.length ? (
        <>
          <RunRecords
            records={current.records}
            filtered={scopeKeys.some((key) => Boolean(params.get(key)))}
            matchedCommit={current.matchedCommit}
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
          <h2>
            {pagination.cursor && params.has('result')
              ? 'No older matches'
              : 'No runs match this scope'}
          </h2>
          {pagination.cursor && params.has('result') ? (
            <Button variant="outline" onClick={() => pagination.openPage(null)}>
              Newest records
            </Button>
          ) : null}
          <p>Clear the search and filters to see the newest run records.</p>
        </div>
      ) : (
        <div className={styles.start}>
          <StartRow
            icon={ListChecks}
            title={schema.check?.record ? 'No other runs yet' : 'No checks or runs yet'}
            detail="Drafts and pull requests that need a decision are in Reviews."
          >
            <Link href={workspaceHref} prefetch={false} data-primary>
              Open Workspace
            </Link>
          </StartRow>
        </div>
      )}
    </div>
  );
}
