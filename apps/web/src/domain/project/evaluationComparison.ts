import type { YValue } from '@t3x-dev/yops';
import { canonicalJson } from '@t3x-dev/yops/canonical';
import { evaluationCompareHref } from '../evaluationLocation';
import { object } from './checks';
import {
  type EngineRun,
  evaluationFor,
  evaluationListHref,
  evaluationReportHref,
  requireEvaluation,
} from './evaluation';

export function pairHref(project: string, a: string, b: string, page = 1) {
  return evaluationCompareHref(project, {
    runA: a,
    runB: b,
    ...(page > 1 ? { page: String(page) } : {}),
  });
}

export function pairSelection(base: string, page: number, selection: string[]) {
  const params = new URLSearchParams();
  if (selection[0]) params.set('runA', selection[0]);
  if (selection[1]) params.set('runB', selection[1]);
  return evaluationListHref(base, page) + (params.size ? '&' + params : '');
}

export function reportInPair(
  project: string,
  id: string,
  a: string,
  b: string,
  page: number,
  rule?: number
) {
  const params = new URLSearchParams({ runA: a, runB: b });
  if (rule) params.set('rule', String(rule));
  return evaluationReportHref(project, id, page) + '&' + params;
}

function sameValue(a: unknown, b: unknown) {
  try {
    return canonicalJson(a as YValue) === canonicalJson(b as YValue);
  } catch {
    return false;
  }
}

function ruleSet(report: ReturnType<typeof evaluationFor>) {
  return report.checks.map((row) => [
    row.rule,
    row.state === 'Skipped',
    row.expected === undefined ? [] : [row.expected],
  ]);
}

function comparable(
  a: EngineRun,
  b: EngineRun,
  left: ReturnType<typeof evaluationFor>,
  right: ReturnType<typeof evaluationFor>
) {
  if (left.caseName && right.caseName && left.caseName !== right.caseName)
    return 'The test cases differ.';
  if (!left.rules?.trim() || left.rules !== right.rules)
    return 'Rule versions are missing or different.';
  if (!left.caseName.trim() || !right.caseName.trim())
    return 'The runs do not identify the same test case.';
  if (!Object.keys(object(left.input)).length || !sameValue(left.input, right.input))
    return 'The recorded case inputs are missing or different.';
  // One Runner result describes one test case. Do not treat a matching title,
  // model or prompt version as evidence for an entire dataset.
  for (const key of ['dataset_id', 'dataset_version', 'dataset_digest']) {
    const x = object(a.metadata)[key],
      y = object(b.metadata)[key];
    if ((x != null || y != null) && x !== y) return 'The recorded dataset differs.';
  }
  if (
    !left.checks.length ||
    left.checks.some((c) => !c.rule) ||
    !sameValue(ruleSet(left), ruleSet(right))
  )
    return 'The evaluated rules, expectations or skipped checks differ or are missing.';
  if (
    [a, b].some((run) => !['completed', 'failed'].includes(run.status)) ||
    [left, right].some((report) => report.outcome === 'Not recorded')
  )
    return 'Both runs need a recorded evaluation.';
  return null;
}

export function compareRuns(project: string, a: EngineRun, b: EngineRun) {
  if (!project || a.run_id === b.run_id)
    throw new Error('Choose two different runs from one repository.');
  requireEvaluation(a, project);
  requireEvaluation(b, project);
  const left = evaluationFor(a),
    right = evaluationFor(b);
  const reason = comparable(a, b, left, right);
  const sameModel = !!a.metadata?.model && a.metadata.model === b.metadata?.model;
  const metrics = [
    {
      name: 'Score',
      a: left.scoreLabel,
      b: right.scoreLabel,
      difference: difference(left.score, right.score, 100, 'pp', reason),
    },
    {
      name: 'Elapsed time',
      a: left.duration,
      b: right.duration,
      difference: difference(left.durationMs, right.durationMs, 1, 'ms', reason),
    },
    {
      name: 'Tokens',
      a: left.tokens?.toLocaleString(),
      b: right.tokens?.toLocaleString(),
      difference: sameModel
        ? difference(left.tokens, right.tokens, 1, 'tokens', reason)
        : undefined,
    },
  ];
  return { left, right, metrics, reason, sameModel };
}

function difference(
  a: number | undefined,
  b: number | undefined,
  scale: number,
  unit: string,
  reason: string | null
) {
  if (reason || a === undefined || b === undefined) return undefined;
  const amount = Number(((b - a) * scale).toFixed(2));
  return `${amount > 0 ? '+' : ''}${amount} ${unit}`;
}
