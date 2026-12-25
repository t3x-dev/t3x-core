import { object, textValue } from './checks';
import { elapsedTime } from './runOverview';
// Run record from Engine
export interface EngineRun {
  run_id: string;
  project_id: string | null;
  runner_run_id: string | null;
  commit_ref: string | null;
  leaf: {
    id: string;
    type: 'deploy_agent' | 'eval'; // Runner execution type (not LeafType)
    content?: string;
    title?: string;
  } | null;
  inputs: Record<string, unknown> | null;
  workflow: {
    type: string;
    webhook_id?: string;
  } | null;
  status: 'queued' | 'running' | 'completed' | 'failed';
  result: {
    run_report?: Record<string, unknown>;
    full_trace?: Record<string, unknown>;
    eval_metrics?: Record<string, unknown>;
    eval_summary?: string;
    assertions?: unknown[];
    evidence_pack?: Record<string, unknown>;
    // Add trace_summary to result for backwards compatibility
    trace_summary?: {
      trajectory?: {
        total_steps: number;
        llm_calls: number;
        tool_calls: number;
        retrieval_calls: number;
        failed_steps: number;
      };
      tokens?: {
        prompt_tokens: number;
        completion_tokens: number;
        total_tokens: number;
      };
      latency_ms?: number;
    };
  } | null;
  // v2.1: Metadata for A/B test filtering
  metadata: {
    model?: string;
    prompt_version?: string;
    workflow_id?: string;
    test_case?: string;
  } | null;
  // v2.3: Report asset fields
  title: string | null;
  description: string | null;
  tags: string[];
  created_at: string;
  updated_at: string;
}

export function evaluationFor(run: EngineRun) {
  const data = object(run.result);
  const report = object(data.run_report);
  const result = object(report.eval_result ?? data.eval_result);
  const trace = object(report.trace ?? data.full_trace);
  const summary = object(data.trace_summary);
  // Runner stores a separate execution status. Its top-level callback status
  // can be "failed" just because an evaluation rule failed.
  const execution = textValue(trace.status);
  const outcome =
    result.passed === true ? 'Passed' : result.passed === false ? 'Failed' : 'Not recorded';
  const checks = (Array.isArray(result.checks) ? result.checks : []).map((raw, index) => {
    const check = object(raw);
    const state =
      check.skipped === true
        ? 'Skipped'
        : check.passed === true
          ? 'Passed'
          : check.passed === false
            ? 'Failed'
            : 'Not recorded';
    return {
      position: index + 1,
      rule: textValue(check.rule_id),
      state,
      expected: check.expected,
      actual: check.actual,
      message: textValue(check.message),
      score: scoreLabel(check.score),
    };
  });
  const tokens = object(summary.tokens).total_tokens ?? object(result.token_stats).total_tokens;
  const timing = object(trace.timing);
  const elapsed = Date.parse(textValue(timing.ended_at)) - Date.parse(textValue(timing.started_at));
  const duration =
    timing.total_ms ?? (Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : undefined);
  const metrics = Object.entries(object(data.eval_metrics)).filter(
    ([, v]) => typeof v === 'number' || typeof v === 'string'
  );
  const score =
    typeof result.score === 'number' &&
    Number.isFinite(result.score) &&
    result.score >= 0 &&
    result.score <= 1
      ? result.score
      : undefined;
  const caseName = textValue(run.metadata?.test_case);
  return {
    runId: run.run_id,
    project: run.project_id,
    caseName,
    checks,
    execution,
    outcome,
    score,
    scoreLabel: scoreLabel(score),
    rules: textValue(result.rules_version),
    evaluatedAt: textValue(result.evaluated_at),
    input: trace.inputs === undefined ? (run.inputs ?? undefined) : trace.inputs,
    output: Object.hasOwn(trace, 'output') ? trace.output : object(data.evidence_pack).n8n_output,
    failure: textValue(object(trace.error).message),
    summary: textValue(data.eval_summary),
    stepTime: elapsedTime(summary.latency_ms),
    duration: elapsedTime(duration),
    durationMs: typeof duration === 'number' && duration >= 0 ? duration : undefined,
    tokens:
      typeof tokens === 'number' && Number.isSafeInteger(tokens) && tokens >= 0
        ? tokens
        : undefined,
    metrics,
    passed: checks.filter((c) => c.state === 'Passed').length,
    failed: checks.filter((c) => c.state === 'Failed').length,
    skipped: checks.filter((c) => c.state === 'Skipped').length,
  };
}

function scoreLabel(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1)
    return undefined;
  return `${Number((100 * value).toFixed(2))}%`;
}

export function requireEvaluation(run: EngineRun, projectId?: string | null, runId?: string) {
  if (!run.run_id || (runId && run.run_id !== runId) || (projectId && run.project_id !== projectId))
    throw new Error('Run is outside the requested scope.');
  const result = object(run.result);
  const report = object(result.run_report);
  for (const part of [
    report,
    report.trace,
    result.full_trace,
    report.eval_result,
    result.eval_result,
  ]) {
    const data = object(part);
    if (
      (data.project_id != null && data.project_id !== run.project_id) ||
      (data.run_id != null && data.run_id !== run.run_id)
    ) {
      throw new Error('The report does not match this run.');
    }
  }
  return run;
}

export function evaluationPage(value: string | null) {
  return value && /^[1-9]\d{0,6}$/.test(value) ? Number(value) : 1;
}
export function evaluationListHref(base: string, page = 1) {
  return `${base}/checks?view=evaluations${page > 1 ? `&page=${page}` : ''}`;
}
export function evaluationReportHref(projectId: string, id: string, page = 1) {
  const params = new URLSearchParams({ project: projectId, from: 'run' });
  if (page > 1) params.set('page', String(page));
  return `/deploy/eval/${encodeURIComponent(id)}?${params}`;
}
