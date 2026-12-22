'use client';
import { ArrowRight, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import {
  evaluationFor,
  evaluationListHref,
  evaluationPage,
  evaluationReportHref,
} from '@/domain/project/evaluation';
import { getCanonicalRepositoryPath, getProjectIdRepoPath } from '@/domain/project/repoPath';
import { useEvaluations } from '@/hooks/projects/useEvaluations';
import s from './EvaluationRecords.module.css';
import styles from './ProjectChecksPage.module.css';

export function RunSections({
  base,
  evaluations = false,
}: {
  base: string;
  evaluations?: boolean;
}) {
  return (
    <nav aria-label="Run views" className={s.views}>
      <Link href={`${base}/checks`} aria-current={!evaluations ? 'page' : undefined}>
        Checks
      </Link>
      <Link href={evaluationListHref(base)} aria-current={evaluations ? 'page' : undefined}>
        Evaluations
      </Link>
    </nav>
  );
}

export function EvaluationRecords({ projectId }: { projectId: string }) {
  const base = getCanonicalRepositoryPath(usePathname()) ?? getProjectIdRepoPath(projectId);
  const params = useSearchParams();
  const page = evaluationPage(params.get('page'));
  const { data, error, refetch, isLoading } = useEvaluations(projectId, page);
  return (
    <div className={styles.page}>
      <header className={`${styles.header} ${styles.listHeader}`}>
        <div>
          <h1>Run</h1>
          <RunSections base={base} evaluations />
        </div>
        <div className={styles.headerActions}>
          <Button type="button" variant="outline" size="sm" onClick={refetch} disabled={isLoading}>
            <RefreshCw size={14} />
            Refresh
          </Button>
        </div>
      </header>
      {error ? (
        <div role="alert" className={styles.empty}>
          <h2>Evaluations unavailable</h2>
          <p>Could not read the runs for this repository.</p>
          <button type="button" onClick={refetch}>
            Try again
          </button>
        </div>
      ) : !data ? (
        <output>Loading evaluations…</output>
      ) : data.rows.length ? (
        <section aria-label="Evaluation records" className={s.records}>
          <header>
            <h2>Evaluations</h2>
            <span>Independent of the checks required for a review.</span>
          </header>
          <table>
            <thead>
              <tr>
                <th>Run / case</th>
                <th>Configuration</th>
                <th>Run status</th>
                <th>Evaluation</th>
                <th>Score</th>
                <th>Recorded</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((run) => {
                const report = evaluationFor(run);
                const title = run.title || run.leaf?.title;
                const name =
                  title && report.caseName && title !== report.caseName
                    ? `${report.caseName} · ${title}`
                    : report.caseName || title || run.run_id;
                const subtitle = name !== run.run_id ? run.run_id : null;
                return (
                  <tr key={run.run_id}>
                    <td>
                      <Link href={evaluationReportHref(projectId, run.run_id, page)}>
                        {name} <ArrowRight size={13} aria-hidden="true" />
                      </Link>
                      {subtitle ? <small>{subtitle}</small> : null}
                    </td>
                    <td>
                      {[run.metadata?.model, run.metadata?.prompt_version]
                        .filter(Boolean)
                        .join(' · ') || 'Not recorded'}
                      {report.rules ? <small>Rules {report.rules}</small> : null}
                    </td>
                    <td>{run.status}</td>
                    <td data-result={report.outcome}>
                      {report.outcome}
                      {report.skipped ? <small>{report.skipped} skipped</small> : null}
                    </td>
                    <td>{report.scoreLabel ?? '—'}</td>
                    <td>
                      <time dateTime={run.created_at} title={run.created_at}>
                        {Number.isFinite(Date.parse(run.created_at))
                          ? new Date(run.created_at).toLocaleString()
                          : 'Not recorded'}
                      </time>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ) : (
        <div className={styles.empty}>
          <h2>{page === 1 ? 'No evaluations recorded' : 'No evaluations on this page'}</h2>
          {page === 1 ? (
            <p>
              This repository has no recorded Runner executions. Review snapshots and validation
              results are under Checks.
            </p>
          ) : null}
        </div>
      )}
      {data && (page > 1 || data.hasMore) ? (
        <nav className={styles.pagination} aria-label="Evaluation pagination">
          {page > 1 ? <Link href={evaluationListHref(base, page - 1)}>Newer runs</Link> : null}
          <span>Page {page}</span>
          {data.hasMore ? <Link href={evaluationListHref(base, page + 1)}>Older runs</Link> : null}
        </nav>
      ) : null}
    </div>
  );
}
