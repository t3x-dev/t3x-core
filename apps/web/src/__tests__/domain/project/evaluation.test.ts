import { describe, expect, it } from 'vitest';
import {
  type EngineRun,
  evaluationFor,
  evaluationListHref,
  evaluationPage,
  evaluationReportHref,
  requireEvaluation,
} from '@/domain/project/evaluation';

const run: EngineRun = {
  run_id: 'engine_1',
  runner_run_id: 'runner_other',
  project_id: 'p',
  commit_ref: null,
  leaf: null,
  inputs: { message: 'ready' },
  status: 'completed',
  workflow: null,
  metadata: { test_case: 'case-06' },
  title: null,
  description: null,
  tags: [],
  created_at: '',
  updated_at: '',
  result: null,
};
describe('Evaluation report identity and evidence', () => {
  it('only derives a conclusion from the recorded evaluation', () => {
    expect(evaluationFor(run)).toMatchObject({
      outcome: 'Not recorded',
      score: undefined,
      caseName: 'case-06',
      checks: [],
    });
    expect(
      evaluationFor({ ...run, status: 'failed', result: { assertions: [{ passed: false }] } })
    ).toMatchObject({ outcome: 'Not recorded', checks: [] });
  });
  it('separates a finished execution, failed evaluation, skipped checks, model feedback and zeros', () => {
    const record: EngineRun = {
      ...run,
      status: 'failed',
      result: {
        run_report: {
          trace: { status: 'completed', output: false, timing: { total_ms: 0 } },
          eval_result: {
            passed: false,
            rules_version: 'Exact@beta',
            score: 0,
            checks: [
              { rule_id: 'a', passed: true, skipped: true },
              { rule_id: 'b', passed: false, expected: '', actual: null },
              { rule_id: 'c', passed: true },
            ],
          },
        },
        trace_summary: { tokens: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 } },
        assertions: [{ passed: true }],
      },
    };
    const report = evaluationFor(record);
    expect(report).toMatchObject({
      execution: 'completed',
      outcome: 'Failed',
      rules: 'Exact@beta',
      scoreLabel: '0%',
      tokens: 0,
      duration: '0 ms',
      passed: 1,
      skipped: 1,
      failed: 1,
      output: false,
    });
    expect(report.checks[1]).toMatchObject({ expected: '', actual: null });
  });
  it('keeps elapsed time separate from aggregate latency of overlapping steps', () => {
    const summary = { trace_summary: { latency_ms: 2380 } };
    expect(evaluationFor({ ...run, result: summary })).toMatchObject({
      duration: undefined,
      stepTime: '2.38 s',
    });
    expect(
      evaluationFor({
        ...run,
        result: { ...summary, run_report: { trace: { timing: { total_ms: 1240 } } } },
      })
    ).toMatchObject({ duration: '1.24 s', stepTime: '2.38 s' });
  });
  it('uses the stored trace and never replaces an explicit null with a different response', () => {
    expect(
      evaluationFor({
        ...run,
        result: {
          full_trace: { inputs: { test: 1 }, output: null },
          evidence_pack: { n8n_output: 'other' },
        },
      })
    ).toMatchObject({ input: { test: 1 }, output: null });
    expect(
      evaluationFor({ ...run, result: { evidence_pack: { n8n_output: 'fallback' } } }).output
    ).toBe('fallback');
  });
  it('rejects mismatched run, project, result, nested trace and fallback trace identities', () => {
    expect(requireEvaluation(run, 'p', 'engine_1')).toBe(run);
    expect(() => requireEvaluation(run, 'other')).toThrow();
    expect(() => requireEvaluation(run, 'p', 'runner_other')).toThrow();
    for (const result of [
      { run_report: { trace: { project_id: 'other' } } },
      { run_report: { eval_result: { run_id: 'runner_other' } } },
      { full_trace: { run_id: 'x' } },
    ]) {
      expect(() => requireEvaluation({ ...run, result }, 'p')).toThrow();
    }
  });
  it('uses a scoped report link and a bounded page index without accepting arbitrary return links', () => {
    expect(evaluationReportHref('a b', 'run+/x', 2)).toBe(
      '/deploy/eval/run%2B%2Fx?project=a+b&from=run&page=2'
    );
    expect(evaluationListHref('/org/repo', evaluationPage('03'))).toBe(
      '/org/repo/checks?view=evaluations'
    );
    expect(evaluationPage('2')).toBe(2);
    expect(evaluationPage('-3')).toBe(1);
  });
});
