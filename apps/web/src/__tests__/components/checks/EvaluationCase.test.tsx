// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { EvaluationCase, EvaluationSummary } from '@/components/checks/EvaluationCase';
import { evaluationFor } from '@/domain/project/evaluation';

const report = evaluationFor({
  run_id: 'test',
  project_id: 'p',
  runner_run_id: null,
  inputs: { question: 'Ready?' },
  workflow: null,
  commit_ref: null,
  leaf: null,
  status: 'completed',
  title: null,
  description: null,
  tags: [],
  metadata: { test_case: 'case-06' },
  created_at: '',
  updated_at: '',
  result: {
    run_report: {
      trace: { status: 'completed', output: 'Ready.\nExtra.' },
      eval_result: {
        rules_version: 'format-v1',
        passed: false,
        score: 0.6,
        checks: [
          { rule_id: 'format', passed: true, skipped: true, message: 'This rule did not apply.' },
          {
            rule_id: 'format',
            passed: false,
            expected: 'Ready.',
            actual: 'Ready.\nExtra.',
            message: 'Unexpected text.',
          },
        ],
      },
    },
  },
});
it('opens the failed rule and restores the other same-name rule by recorded position', () => {
  const select = vi.fn();
  const { rerender } = render(<EvaluationCase report={report} selected={null} select={select} />);
  const selected = screen.getByRole('region', { name: 'Selected rule' });
  expect(within(selected).getByText('Unexpected text.')).toBeVisible();
  expect(within(selected).getByText('Ready.')).toBeVisible();
  expect(within(selected).getByText('Ready. Extra.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /format Skipped/ }));
  expect(select).toHaveBeenCalledWith(1);
  rerender(<EvaluationCase report={report} selected="1" select={select} />);
  expect(within(selected).getByText('This rule did not apply.')).toBeVisible();
  rerender(<EvaluationCase report={report} selected="99" select={select} />);
  expect(screen.getByText(/This rule is unavailable/)).toBeVisible();
});
it('keeps measured results distinct from missing totals', () => {
  render(<EvaluationSummary report={report} />);
  expect(screen.getByText('60%')).toBeVisible();
  expect(screen.getByText('format-v1')).toBeVisible();
  expect(screen.getAllByText('Not recorded')).toHaveLength(2);
});
