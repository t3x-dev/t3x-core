'use client';
import { ArrowLeft, ArrowLeftRight } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { type EngineRun, evaluationListHref } from '@/domain/project/evaluation';
import {
  compareRuns,
  pairHref,
  pairSelection,
  reportInPair,
} from '@/domain/project/evaluationComparison';
import { getProjectIdRepoPath, getProjectRepoPath } from '@/domain/project/repoPath';
import { findingText } from '@/domain/project/runFindings';
import { useEvaluation } from '@/hooks/projects/useEvaluations';
import { useProjectDetail } from '@/hooks/projects/useProjectDetail';
import s from './EvaluationComparison.module.css';

export function EvaluationComparison({
  project,
  a,
  b,
  page,
}: {
  project: string;
  a: string | null;
  b: string | null;
  page: number;
}) {
  if (!a || !b || a === b || !project)
    return (
      <div className={s.page}>
        <h1>Select two different runs from one repository</h1>
        {project ? (
          <Link href={evaluationListHref(getProjectIdRepoPath(project))}>Choose runs</Link>
        ) : null}
      </div>
    );
  return <Pair project={project} a={a} b={b} page={page} />;
}

function Pair({ project, a, b, page }: { project: string; a: string; b: string; page: number }) {
  const first = useEvaluation(a, project);
  const second = useEvaluation(b, project);
  const info = useProjectDetail(project, true);
  const repo = info.project;
  const base = repo ? getProjectRepoPath(repo) : getProjectIdRepoPath(project);
  const back = pairSelection(base, page, [a, b]);
  return (
    <div className={s.page}>
      <header>
        <Link href={back}>
          <ArrowLeft size={15} /> Back to evaluations
        </Link>
        <h1>Compare runs</h1>
        <Link href={base}>{repo?.canonical_path?.slice(1) || repo?.name || project}</Link>
        <Link href={pairHref(project, b, a, page)}>
          <ArrowLeftRight size={15} /> Swap A and B
        </Link>
      </header>
      {first.error || second.error ? (
        <div className={s.notice} role="alert">
          Could not read both runs for this repository.{' '}
          <button
            type="button"
            onClick={() => {
              first.refetch();
              second.refetch();
            }}
          >
            Try again
          </button>
        </div>
      ) : !first.data || !second.data ? (
        <output>Reading both runs…</output>
      ) : (
        <ComparedEvidence a={first.data} b={second.data} project={project} page={page} />
      )}
    </div>
  );
}

function ComparedEvidence({
  a,
  b,
  project,
  page,
}: {
  a: EngineRun;
  b: EngineRun;
  project: string;
  page: number;
}) {
  const { left, right, metrics, reason, sameModel } = compareRuns(project, a, b);
  const report = (id: string, position?: number) =>
    reportInPair(project, id, a.run_id, b.run_id, page, position);
  function failures(side: typeof left) {
    const failed = side.checks.filter((row) => row.state === 'Failed');
    return (
      <>
        {failed.map((row) => (
          <div key={row.position}>
            <Link href={report(side.runId, row.position)}>
              {row.rule || `Rule ${row.position}`}
            </Link>
            {row.message ? ` · ${row.message}` : null}
          </div>
        ))}
        {side.failure ? <p>{side.failure}</p> : null}
        {!failed.length && !side.failure
          ? side.checks.length
            ? 'No failed rule recorded'
            : 'No individual results'
          : null}
        {side.skipped ? <small>{side.skipped} skipped</small> : null}
      </>
    );
  }
  const title = (run: EngineRun, side: typeof left, label: string) => (
    <>
      <b>{label}</b>
      <Link aria-label={`Open report ${label} · ${run.run_id}`} href={report(run.run_id)}>
        {side.caseName || run.title || 'Open report'}
      </Link>
      <small>
        {run.run_id} ·{' '}
        {Number.isFinite(Date.parse(run.created_at))
          ? new Date(run.created_at).toLocaleString()
          : 'Time not recorded'}
      </small>
    </>
  );
  const config = (run: EngineRun) => (
    <>
      {[run.metadata?.model, run.metadata?.prompt_version].filter(Boolean).join(' · ') ||
        'Not recorded'}
      {run.workflow?.type ? <small>Workflow · {run.workflow.type}</small> : null}
      {run.commit_ref ? <small>Commit · {run.commit_ref}</small> : null}
    </>
  );
  return (
    <section className={s.table} aria-label="Run comparison">
      <div className={s.notice}>
        {reason ? (
          <>
            <strong>Values only</strong> {reason}
          </>
        ) : (
          <>
            <strong>Same case, inputs and rules</strong> B minus A. Score changes are in percentage
            points (pp).{!sameModel ? ' Token differences require the same model.' : ''}
          </>
        )}
      </div>
      <table>
        <thead>
          <tr>
            <th>Record</th>
            <th>{title(a, left, 'A')}</th>
            <th>{title(b, right, 'B')}</th>
            <th>{reason ? 'Difference unavailable' : 'B − A'}</th>
          </tr>
        </thead>
        <tbody>
          <Row label="Configuration" left={config(a)} right={config(b)} />
          <Row label="Rule version" left={left.rules} right={right.rules} />
          <Row label="Case execution" left={left.execution} right={right.execution} />
          <Row
            label="Evaluation"
            left={<strong data-outcome={left.outcome}>{left.outcome}</strong>}
            right={<strong data-outcome={right.outcome}>{right.outcome}</strong>}
          />
          {metrics.map((row) => (
            <Row
              key={row.name}
              label={row.name}
              left={row.a}
              right={row.b}
              difference={row.difference}
            />
          ))}
          <Row label="Failures" left={failures(left)} right={failures(right)} />
          <Row
            label="Input"
            left={<pre>{findingText(left.input)}</pre>}
            right={<pre>{findingText(right.input)}</pre>}
          />
          <Row
            label="Output"
            left={<pre>{findingText(left.output)}</pre>}
            right={<pre>{findingText(right.output)}</pre>}
          />
        </tbody>
      </table>
    </section>
  );
}

function Row({
  label,
  left,
  right,
  difference,
}: {
  label: string;
  left?: ReactNode;
  right?: ReactNode;
  difference?: string;
}) {
  return (
    <tr>
      <th scope="row">{label}</th>
      <td>{left || 'Not recorded'}</td>
      <td>{right || 'Not recorded'}</td>
      <td>{difference ?? ''}</td>
    </tr>
  );
}
