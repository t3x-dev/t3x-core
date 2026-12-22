// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { EvaluationComparison } from '@/components/checks/EvaluationComparison';

const read = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/projects/useEvaluations', () => ({ useEvaluation: read }));
vi.mock('@/hooks/projects/useProjectDetail', () => ({
  useProjectDetail: () => ({ project: { name: 'Demo', canonical_path: '/org/demo' } }),
}));
const props = { project: 'p', a: 'first', b: 'second', page: 3 };
const run = (id: string) => ({
  data: {
    project_id: 'p',
    run_id: id,
    inputs: { question: 'Ready?' },
    metadata: { test_case: 'case-6' },
    status: 'completed',
    result: {
      run_report: {
        eval_result: {
          rules_version: 'version-1',
          passed: id === 'second',
          score: id === 'second' ? 1 : 0,
          checks: [{ rule_id: 'format', passed: id === 'second' }],
        },
      },
    },
  },
});
beforeEach(() => read.mockReset());
it('links the right rule and both sides back to the comparison', () => {
  read.mockImplementation(run);
  render(<EvaluationComparison {...props} />);
  expect(screen.getByText('+100 pp')).toBeVisible();
  expect(screen.getByRole('link', { name: 'format' })).toHaveAttribute(
    'href',
    '/deploy/eval/first?project=p&from=run&page=3&runA=first&runB=second&rule=1'
  );
  expect(screen.getByRole('link', { name: 'Swap A and B' })).toHaveAttribute(
    'href',
    '/deploy/compare?runA=second&runB=first&page=3&project=p'
  );
  expect(screen.getByRole('link', { name: 'Back to evaluations' })).toHaveAttribute(
    'href',
    '/org/demo/checks?view=evaluations&page=3&runA=first&runB=second'
  );
});
it('hides previous rows on failure and rejects repeated IDs before loading', () => {
  read.mockReturnValueOnce(run('first')).mockReturnValueOnce({ error: new Error('denied') });
  const { rerender } = render(<EvaluationComparison {...props} />);
  expect(screen.getByRole('alert')).toHaveTextContent('Could not read both runs');
  expect(screen.queryByText('case-6')).toBeNull();
  read.mockReset();
  rerender(<EvaluationComparison {...props} b="first" />);
  expect(read).not.toHaveBeenCalled();
  expect(screen.getByRole('link', { name: 'Choose runs' })).toBeVisible();
});
