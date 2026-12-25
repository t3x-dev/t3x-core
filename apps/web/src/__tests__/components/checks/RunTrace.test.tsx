// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { RunTrace } from '@/components/checks/RunTrace';
import { type StepRecord, TraceTimeline } from '@/components/optimiser/trace';
import { validationTrace } from '@/domain/project/runTrace';

it('reopens the exact step, preserves excerpt scope and can deselect it', () => {
  const trace = validationTrace({
    id: 'v',
    created_at: '2026-01-01',
    kind: 'validation',
    payload: {
      details: {
        steps: [
          {
            id: 'second',
            step_id: 'b',
            name: 'Read',
            status: 'failed',
            step_index: 1,
            parent_step_id: 'a',
            log_excerpt: 'Bad input',
            log_truncated: true,
            error_code: 'BAD_ID',
            result_json: { input: null, output: false },
          },
          { id: 'first', step_id: 'a', name: 'Read', status: 'passed', step_index: 0 },
        ],
      },
    },
  });
  const onSelect = vi.fn();
  render(<RunTrace trace={trace} onSelect={onSelect} selected="second" />);
  const rows = screen.getAllByRole('button', { name: /Read/ });
  expect(rows[0]).toHaveAttribute('aria-expanded', 'false');
  expect(rows[1]).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText('BAD_ID')).toBeVisible();
  expect(screen.getByText('null')).toBeVisible();
  expect(screen.getByText('false')).toBeVisible();
  fireEvent.click(screen.getByText('Log excerpt · truncated'));
  expect(screen.getByText('Bad input')).toBeVisible();
  fireEvent.click(rows[1]);
  expect(onSelect).toHaveBeenCalledWith(null);
  fireEvent.click(rows[0]);
  expect(onSelect).toHaveBeenLastCalledWith('first');
});

it('expands and collapses concurrent spans without counting nested time twice', () => {
  const step: StepRecord = {
    step_id: 'p',
    step_index: 0,
    latency_ms: 600,
    name: 'Flow',
    type: 'workflow',
    status: 'ok',
  };
  render(
    <TraceTimeline
      steps={[
        {
          ...step,
          step_id: 'c',
          name: 'Query',
          step_index: 1,
          parent_step_id: 'p',
          status: 'error',
          error: 'No results',
          input: 'ask',
          output: [],
        },
        step,
      ]}
    />
  );
  expect(screen.queryByText('1.2 s')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));
  expect(screen.getByText('No results')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Copy Input' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Copy Output' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
  expect(screen.queryByText('No results')).not.toBeInTheDocument();
});
