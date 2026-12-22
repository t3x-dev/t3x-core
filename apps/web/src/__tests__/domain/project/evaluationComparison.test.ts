import { describe, expect, it } from 'vitest';
import type { EngineRun } from '@/domain/project/evaluation';
import {
  compareRuns,
  pairHref,
  pairSelection,
  reportInPair,
} from '@/domain/project/evaluationComparison';

function example(id: string, score: number, ms: number): EngineRun {
  return {
    run_id: id,
    project_id: 'p',
    runner_run_id: null,
    commit_ref: null,
    leaf: null,
    status: 'completed',
    metadata: { model: 'A', test_case: 'case-06' },
    inputs: { foo: 'in', bar: [false, 1] },
    workflow: null,
    title: null,
    description: null,
    tags: [],
    created_at: '',
    updated_at: '',
    result: {
      run_report: {
        trace: { timing: { total_ms: ms } },
        eval_result: {
          rules_version: 'v2',
          score,
          passed: score === 1,
          checks: [{ rule_id: 'match', expected: 'Ready', passed: score === 1 }],
        },
      },
      trace_summary: { tokens: { total_tokens: ms, prompt_tokens: 0, completion_tokens: ms } },
    },
  };
}
describe('Exact evaluation comparison', () => {
  it('preserves A and B across list, report and comparison URLs and escapes nested IDs', () => {
    expect(pairSelection('/org/p', 2, ['a +', 'b/2'])).toBe(
      '/org/p/checks?view=evaluations&page=2&runA=a+%2B&runB=b%2F2'
    );
    expect(pairHref('p', 'a', 'b', 3)).toBe('/deploy/compare?runA=a&runB=b&page=3&project=p');
    expect(reportInPair('p', 'b', 'a', 'b', 3, 2)).toBe(
      '/deploy/eval/b?project=p&from=run&page=3&runA=a&runB=b&rule=2'
    );
  });
  it('subtracts equivalent cases only, respecting units, zero values and swapping', () => {
    const a = example('a', 0.6, 240),
      b = example('b', 1, 0);
    b.inputs = { bar: [false, 1], foo: 'in' };
    expect(compareRuns('p', a, b).metrics.map((m) => m.difference)).toEqual([
      '+40 pp',
      '-240 ms',
      '-240 tokens',
    ]);
    expect(compareRuns('p', b, a).metrics.map((m) => m.difference)).toEqual([
      '-40 pp',
      '+240 ms',
      '+240 tokens',
    ]);
    expect(compareRuns('p', a, example('c', 0.6, 240)).metrics[0].difference).toBe('0 pp');
    b.metadata = { ...b.metadata, model: 'B' };
    expect(compareRuns('p', a, b).metrics[2].difference).toBeUndefined();
  });
  it('never produces deltas for missing evidence or a different dataset, rule version, scope or input', () => {
    const a = example('a', 0, 0),
      b = example('b', 1, 250);
    const otherRule = (changes: Record<string, unknown>) => ({
      ...b,
      result: {
        run_report: {
          eval_result: {
            rules_version: 'v2',
            passed: true,
            score: 1,
            checks: [{ rule_id: 'match', expected: 'Ready', passed: true }],
            ...changes,
          },
        },
      },
    });
    const modified: EngineRun[] = [
      { ...b, result: null },
      { ...b, inputs: null },
      { ...b, inputs: { foo: 'in', bar: [1, false] } },
      { ...b, status: 'running' },
      { ...b, metadata: null },
      { ...b, metadata: { test_case: 'other' } },
      { ...b, metadata: { ...b.metadata, dataset_version: 'other' } as EngineRun['metadata'] },
      otherRule({ rules_version: 'v3' }),
      otherRule({ checks: [] }),
      otherRule({ checks: [{ rule_id: 'match', expected: 'Ready', skipped: true }] }),
      otherRule({ checks: [{ rule_id: 'match', expected: 'Other', passed: true }] }),
    ];
    for (const item of modified) {
      const result = compareRuns('p', a, item);
      expect(result.reason).toBeTruthy();
      expect(result.metrics.every((m) => m.difference === undefined)).toBe(true);
    }
  });
  it('does not read a different repository or compare a run to itself', () => {
    const a = example('a', 0.3, 250);
    expect(() => compareRuns('p', a, a)).toThrow();
    expect(() => compareRuns('p', a, { ...example('b', 1, 1), project_id: 'foreign' })).toThrow();
  });
});
