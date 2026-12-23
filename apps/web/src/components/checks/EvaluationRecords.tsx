'use client';
import { ArrowRight, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { evaluationCompareHref } from '@/domain/evaluationLocation';
import {
  evaluationFor,
  evaluationListHref,
  evaluationPage,
  evaluationReportHref,
} from '@/domain/project/evaluation';
import { pairHref, pairSelection } from '@/domain/project/evaluationComparison';
import { getCanonicalRepositoryPath, getProjectIdRepoPath } from '@/domain/project/repoPath';
import { useEvaluations } from '@/hooks/projects/useEvaluations';
import s from './EvaluationRecords.module.css';
import styles from './ProjectChecksPage.module.css';

export function RunSections({
  base,
  evaluations = false,
  onChoose,
}: {
  base: string;
  evaluations?: boolean;
  onChoose: (view: 'checks' | 'evaluations') => void;
}) {
  return (
    <nav aria-label="Run views" className={s.views}>
      <Link
        href={`${base}/checks?view=checks`}
        draggable={false}
        onNavigate={() => onChoose('checks')}
        aria-current={!evaluations ? 'page' : undefined}
      >
        Checks
      </Link>
      <Link
        href={evaluationListHref(base)}
        draggable={false}
        onNavigate={() => onChoose('evaluations')}
        aria-current={evaluations ? 'page' : undefined}
      >
        Evaluations
      </Link>
    </nav>
  );
}

export function EvaluationRecords({
  projectId,
  onChoose,
}: {
  projectId: string;
  onChoose: (view: 'checks' | 'evaluations') => void;
}) {
  const base = getCanonicalRepositoryPath(usePathname()) ?? getProjectIdRepoPath(projectId);
  const params = useSearchParams();
  const page = evaluationPage(params.get('page'));
  const first = params.get('runA');
  const second = params.get('runB');
  const [selected, setSelected] = useState(() => selection(first, second));
  useEffect(() => setSelected(selection(first, second)), [first, second]);
  function toggle(id: string) {
    const next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
    setSelected(next);
    window.history.replaceState(null, '', pairSelection(base, page, next));
  }
  const { data, error, refetch, isLoading } = useEvaluations(projectId, page);
  function pickedLabel(id: string) {
    const row = data?.rows.find((run) => run.run_id === id);
    return [row?.metadata?.model, row?.metadata?.prompt_version, id].filter(Boolean).join(' · ');
  }
  return (
    <div className={styles.page}>
      <header className={`${styles.header} ${styles.listHeader}`}>
        <div>
          <h1>Run</h1>
          <RunSections base={base} evaluations onChoose={onChoose} />
        </div>
        <div className={styles.headerActions}>
          <Link href={evaluationCompareHref(projectId)}>
            Compare configurations <ArrowRight size={13} />
          </Link>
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
          <div className={s.selection}>
            {selected.length ? (
              <>
                <span>Selected</span>
                {selected.map((id, i) => (
                  <button
                    type="button"
                    onClick={() => toggle(id)}
                    key={id}
                    title={id}
                    aria-label={`Remove ${id}`}
                  >
                    <strong>{i ? 'B' : 'A'}</strong>
                    <span>{pickedLabel(id)}</span> ×
                  </button>
                ))}
              </>
            ) : (
              <span>Choose a first run (A) and a second run (B) to compare.</span>
            )}
            {selected.length === 2 ? (
              <Link href={pairHref(projectId, selected[0], selected[1], page)}>
                Compare runs <ArrowRight size={14} />
              </Link>
            ) : (
              <span>{selected.length} of 2 selected</span>
            )}
          </div>
          <table>
            <thead>
              <tr>
                <th aria-label="Select runs">Pick</th>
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
                  <tr key={run.run_id} data-picked={selected.includes(run.run_id)}>
                    <td>
                      <label className={s.pick}>
                        <input
                          type="checkbox"
                          aria-label={`Select ${name} · ${run.run_id}`}
                          checked={selected.includes(run.run_id)}
                          disabled={selected.length === 2 && !selected.includes(run.run_id)}
                          onChange={() => toggle(run.run_id)}
                        />
                        {selected.includes(run.run_id) ? (
                          <strong>{selected[0] === run.run_id ? 'A' : 'B'}</strong>
                        ) : null}
                      </label>
                    </td>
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
          {page > 1 ? (
            <Link href={pairSelection(base, page - 1, selected)} draggable={false}>
              Newer runs
            </Link>
          ) : null}
          <span>Page {page}</span>
          {data.hasMore ? (
            <Link href={pairSelection(base, page + 1, selected)} draggable={false}>
              Older runs
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}

function selection(first: string | null, second: string | null) {
  return [...new Set([first, second].filter((id): id is string => !!id))];
}
