import { describe, expect, it } from 'vitest';
import { type CheckRecord, checkRecordView } from '@/domain/project/checks';
import { findingText, orderedFindings } from '@/domain/project/runFindings';

const base: CheckRecord = {
  id: 'validation:test',
  kind: 'validation',
  created_at: '',
  payload: {},
};
const run = { severity: 'warning', code: 'SHARED', message: 'Unlinked finding' };
const linked = {
  step_run_id: 'b',
  code: 'ASSERT',
  severity: 'error',
  blocking: true,
  message: 'Unmatched',
  state_path: 'steps/item',
  file: 'steps.yaml',
  line: 22,
  evidence_json: { expected: false, actual: 0 },
};
describe('Reported findings', () => {
  it('keeps a run or orphan finding once, prioritizes the explicit blocker and separates source coordinates', () => {
    const view = checkRecordView({
      ...base,
      payload: {
        details: {
          steps: [
            { id: 'a', name: 'Load' },
            { id: 'b', name: 'Check' },
          ],
          findings: [run, linked, { ...run, step_run_id: 'unknown', code: 'ORPHAN' }],
        },
      },
    });
    expect(view.items.map((item) => item.findings.length)).toEqual([0, 1]);
    const findings = orderedFindings(view);
    expect(findings.map((row) => row.finding.code)).toEqual(['ASSERT', 'SHARED', 'ORPHAN']);
    expect(findings[0]).toMatchObject({
      checkId: 'b',
      finding: {
        path: 'steps/item',
        file: 'steps.yaml',
        line: 22,
        blocking: true,
        expected: false,
        actual: 0,
      },
    });
    expect(findings[1].checkId).toBeUndefined();
    expect(findingText(null)).toBe('null');
    expect(findingText('')).toBe('""');
    expect(findingText(undefined)).toBe('Not recorded');
  });
  it('retains run-level findings even without stored steps', () => {
    const view = checkRecordView({ ...base, payload: { details: { findings: [run, linked] } } });
    expect(orderedFindings(view).map((i) => i.finding.code)).toEqual(['ASSERT', 'SHARED']);
  });
  it('reads combined Schema validation once, including errors, legacy gaps and expected values', () => {
    const validation = {
      errors: [{ path: 'a', code: 'INVALID', details: { expected: 'number', actual: null } }],
      gaps: [{ path: 'b', code: 'MISSING', gapQuestion: 'Which option?' }],
    };
    for (const result_json of [validation, { validation, structural_validation: validation }]) {
      const rows = orderedFindings(
        checkRecordView({ ...base, kind: 'schema', payload: { result_json } })
      );
      expect(rows).toHaveLength(2);
      expect(rows[0].finding).toMatchObject({
        path: 'a',
        severity: 'error',
        expected: 'number',
        actual: null,
      });
      expect(rows[1].finding).toMatchObject({
        path: 'b',
        severity: 'gap',
        reason: 'Which option?',
      });
    }
  });
  it('does not elevate a warning to a blocking PR finding', () => {
    const pr = checkRecordView({
      ...base,
      kind: 'pull-request',
      payload: {
        checks: [
          { checkId: 'warn', title: 'Warning', message: 'Review this', status: 'warning' },
          { checkId: 'stop', message: 'Conflict', status: 'blocked' },
        ],
      },
    });
    expect(orderedFindings(pr).map((row) => [row.checkId, row.finding.blocking])).toEqual([
      ['stop', true],
      ['warn', false],
    ]);
  });
});
