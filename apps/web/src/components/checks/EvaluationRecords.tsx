'use client';
import { ArrowRight, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { CheckBlocks } from '@/components/page/Facts';
import { ItemList, ItemRow } from '@/components/page/PageLayout';
import { Button } from '@/components/ui/button';
import { evaluationCompareHref } from '@/domain/evaluationLocation';
import { evaluationFor, evaluationPage, evaluationReportHref } from '@/domain/project/evaluation';
import { pairHref, pairSelection } from '@/domain/project/evaluationComparison';
import { getCanonicalRepositoryPath, getProjectIdRepoPath } from '@/domain/project/repoPath';
import { useEvaluations } from '@/hooks/projects/useEvaluations';
import s from './EvaluationRecords.module.css';
import styles from './ProjectChecksPage.module.css';
import { RunHeader, type RunView } from './RunHeader';

const blocks: Record<string, string> = { Passed: 'passed', Failed: 'failed' };

export function EvaluationRecords({
  projectId,
  onChoose,
}: {
  projectId: string;
  onChoose: (view: RunView) => void;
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
      <RunHeader
        base={base}
        view="evaluations"
        onChoose={onChoose}
        action={
          <>
            <Link className={styles.back} href={evaluationCompareHref(projectId)}>
              Compare configurations <ArrowRight size={13} />
            </Link>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={refetch}
              disabled={isLoading}
            >
              <RefreshCw size={14} />
              Refresh
            </Button>
          </>
        }
      />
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
          <ItemList
            label="Evaluations"
            columns={['Case', 'Result', 'Configuration', 'Status', 'Time']}
          >
            {data.rows.map((run) => {
              const report = evaluationFor(run);
              const title = run.title || run.leaf?.title;
              const name =
                title && report.caseName && title !== report.caseName
                  ? `${report.caseName} · ${title}`
                  : report.caseName || title || run.run_id;
              const picked = selected.includes(run.run_id);
              const configuration = [run.metadata?.model, run.metadata?.prompt_version].filter(
                Boolean
              );
              return (
                <ItemRow
                  key={run.run_id}
                  active={picked}
                  name={name}
                  value={[
                    report.outcome === 'Not recorded' ? `Run ${run.status}` : report.outcome,
                    report.scoreLabel,
                    report.skipped && `${report.skipped} skipped`,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                  quiet={!['Passed', 'Failed'].includes(report.outcome)}
                  bar={
                    report.checks.length > 1 ? (
                      <CheckBlocks
                        checks={report.checks.map((check, index) => ({
                          id: String(index),
                          status: blocks[check.state] ?? 'not_verified',
                        }))}
                      />
                    ) : undefined
                  }
                  who={configuration.join(', ') || 'Not recorded'}
                  whoTitle={[...configuration, report.rules && `Rules ${report.rules}`, run.run_id]
                    .filter(Boolean)
                    .join(' · ')}
                  status={
                    report.outcome === 'Failed'
                      ? 'Blocked'
                      : report.outcome === 'Passed'
                        ? 'Done'
                        : undefined
                  }
                  time={run.created_at}
                  href={evaluationReportHref(projectId, run.run_id, page)}
                  select={
                    <label className={s.pick}>
                      <input
                        type="checkbox"
                        aria-label={`Select ${name} · ${run.run_id}`}
                        checked={picked}
                        disabled={selected.length === 2 && !picked}
                        onChange={() => toggle(run.run_id)}
                      />
                      {picked ? <strong>{selected[0] === run.run_id ? 'A' : 'B'}</strong> : null}
                    </label>
                  }
                />
              );
            })}
          </ItemList>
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
