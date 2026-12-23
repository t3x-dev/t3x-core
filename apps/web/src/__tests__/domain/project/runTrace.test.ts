import { describe, expect, it } from 'vitest';
import { orderedSteps, stepSummary, validationTrace } from '@/domain/project/runTrace';

describe('Recorded execution order', () => {
  it('uses sequence, not payload order, parent grouping or step names', () => {
    const input = [
      { step_id: 'child', step_index: 3, parent_step_id: 'parent', name: 'Check' },
      { step_id: 'sibling', step_index: 2, name: 'Check' },
      { step_id: 'parent', step_index: 0, name: 'Check' },
      { step_id: 'last', step_index: 4, parent_step_id: 'child', name: 'Check' },
    ];
    const { entries, order } = orderedSteps(input);
    expect(order).toBe('Sorted by step sequence');
    expect(entries.map((row) => row.step.step_id)).toEqual(['parent', 'sibling', 'child', 'last']);
    expect(entries[2]).toMatchObject({ parent: 0, depth: 1 });
    expect(entries[3]).toMatchObject({ parent: 2, depth: 2 });
    expect(input[0]?.step_id).toBe('child');
  });
  it('uses a complete clock for descending API results and preserves ties', () => {
    const steps = [
      {
        step_index: 0,
        step_id: 'late',
        started_at: '2026-01-02T08:12:14Z',
        created_at: '2026-01-01T12:12:14Z',
      },
      {
        step_index: 0,
        step_id: 'early',
        started_at: '2026-01-02T08:12:13Z',
        created_at: '2026-01-01T12:12:15Z',
      },
    ];
    expect(orderedSteps(steps).entries[0].step.step_id).toBe('early');
    steps[1].started_at = '';
    expect(orderedSteps(steps).order).toContain('recorded time');
    expect(orderedSteps(steps).entries[0].step.step_id).toBe('late');
    steps[0].created_at = '';
    expect(orderedSteps(steps).order).toContain('As received');
  });
  it('does not attach a missing, cyclic or ambiguous parent to another row', () => {
    const { entries } = orderedSteps([
      { step_id: 'x', parent_step_id: 'y' },
      { step_id: 'y', parent_step_id: 'x' },
      { step_id: 'x2' },
      { step_id: 'x2' },
      { step_id: 'orphan', parent_step_id: 'def' },
      { step_id: 'child', parent_step_id: 'x2' },
    ]);
    expect(entries.every((row) => row.parent == null && row.depth === 0)).toBe(true);
    expect(entries[4].parentId).toBe('def');
  });
  it('does not invent steps from saved review evidence', () => {
    const payload = { details: { steps: [{ step_id: '1', name: 'Check' }] } };
    const record = { payload, id: 'r', created_at: '2026-01-01' };
    expect(validationTrace({ ...record, kind: 'review' }).entries).toHaveLength(0);
    expect(validationTrace({ ...record, kind: 'validation' }).entries).toHaveLength(1);
  });
  it('keeps zero time and false/null values distinct from absent evidence', () => {
    expect(
      stepSummary({
        duration_ms: 0,
        input: null,
        result_json: { input: 3, output: false },
        error_code: 'INVALID',
      })
    ).toMatchObject({ input: null, output: false, error: 'INVALID', duration: '0 ms' });
    expect(stepSummary({ duration_ms: -1 })).toMatchObject({
      duration: undefined,
      input: undefined,
      output: undefined,
    });
  });
});
