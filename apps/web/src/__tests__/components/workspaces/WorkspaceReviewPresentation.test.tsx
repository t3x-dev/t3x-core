// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { WorkspaceReviewComparison } from '@/components/workspaces/WorkspaceReviewComparison';
import { WorkspaceReviewValidation } from '@/components/workspaces/WorkspaceReviewValidation';
import type { ChangeCheckRow } from '@/domain/workspaces/changeDecision';

describe('Review presentation', () => {
  it('does not turn absent checks into success, and filters real failures without changing totals', () => {
    const rendered = render(<WorkspaceReviewValidation checks={[]} />);
    expect(screen.getByText('Not prepared')).toBeVisible();
    expect(screen.queryByText(/checks complete/)).toBeNull();
    rendered.rerender(<WorkspaceReviewValidation checks={[]} running />);
    expect(screen.getByText('Preparing…')).toBeVisible();
    const checks: ChangeCheckRow[] = [
      {
        id: 'integrity',
        label: 'Integrity',
        status: 'passed',
        summary: 'Recorded integrity.',
        findings: [],
      },
      {
        id: 'replay',
        label: 'Replay',
        status: 'failed',
        summary: 'Replay mismatch.',
        findings: [{ code: 'MISMATCH', path: 'doc/title', message: 'Result differs.', count: 1 }],
      },
      {
        id: 'validation',
        label: 'Schema',
        status: 'not_applicable',
        summary: 'No Schema applies.',
        findings: [],
      },
      {
        id: 'runner',
        label: 'Runner',
        status: 'missing',
        summary: 'No run recorded.',
        findings: [],
      },
    ];
    rendered.rerender(<WorkspaceReviewValidation checks={checks} />);
    expect(screen.getByText('1 failed')).toBeVisible();
    expect(screen.getByText('2 of 3 checks complete')).toBeVisible();
    fireEvent.click(screen.getByText('Checks', { exact: true }));
    expect(screen.getByRole('group', { name: 'Filter checks' })).toBeVisible();
    expect(screen.getByRole('listitem', { name: 'Schema: Not applicable' })).toBeVisible();
    expect(screen.getByRole('listitem', { name: 'Runner: Not recorded' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Failed (1)' }));
    expect(screen.getByText(/Result differs/)).toBeVisible();
    expect(screen.queryByText('Recorded integrity.')).toBeNull();
    expect(screen.getByText('2 of 3 checks complete')).toBeVisible();
    rendered.rerender(
      <WorkspaceReviewValidation checks={[{ ...checks[0], status: 'inconclusive' }]} />
    );
    expect(screen.getByText('Inconclusive checks')).toBeVisible();
    expect(screen.queryByText('Checks passed')).toBeNull();
    rendered.rerender(<WorkspaceReviewValidation checks={[checks[0]]} />);
    expect(screen.getByText('Checks passed')).toBeVisible();
    expect(screen.getByText('No failed checks recorded.')).toBeVisible();
  });

  it('keeps an unknown baseline distinct from additions and shows complete selected values', () => {
    const longValue = 'Long content '.repeat(70);
    const rendered = render(
      <WorkspaceReviewComparison
        before={undefined}
        after={{ title: longValue }}
        subject="Content"
        versionLabel="Fixed Review r3"
      />
    );
    expect(screen.getByText(/comparison is unavailable/)).toBeVisible();
    expect(screen.queryByRole('table')).toBeNull();
    rendered.rerender(
      <WorkspaceReviewComparison
        before={{ keep: false, removed: null }}
        after={{ keep: false, title: longValue }}
        subject="Content"
        versionLabel="Fixed Review r3"
      />
    );
    const table = screen.getByRole('table', { name: 'Content field changes' });
    const added = within(table).getByText(longValue.trim()).closest('tr')!;
    const cells = within(added).getAllByRole('cell');
    expect(cells.map((cell) => cell.textContent)).toEqual([
      'title',
      '+ Added',
      'Not present',
      longValue,
    ]);
    expect(screen.queryByRole('button', { name: 'Inspect keep' })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Full tree' }));
    expect(screen.getByRole('button', { name: 'Inspect keep' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Inspect title' }));
    const details = screen.getByRole('complementary', { name: 'Content field Details' });
    expect(details).toHaveTextContent(longValue.trim());
    expect(details).toHaveTextContent('Fixed Review r3');
    expect(within(details).queryByRole('heading', { name: 'Before' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Inspect removed' }));
    expect(details).toHaveTextContent('null');
    expect(within(details).queryByRole('heading', { name: 'After' })).toBeNull();
  });

  it('only associates recorded operations with their exact field in the comparison', () => {
    render(
      <WorkspaceReviewComparison
        before={{ event: { date: 'old' }, 'event/date': 'keep' }}
        after={{ event: { date: 'new' }, 'event/date': 'direct' }}
        subject="Content"
        versionLabel="Fixed r4"
        operations={[
          { set: { path: 'event/date', value: 'new' }, source: 'editor note' },
          { op: 'replace', path: ['event/date'], value: 'direct' },
        ]}
        reviewRationale="Prepare the next release"
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Inspect event/date' }));
    const details = screen.getByRole('complementary');
    fireEvent.click(within(details).getByText('Field evidence · 1'));
    expect(details).toHaveTextContent('editor note');
    expect(details).toHaveTextContent('Prepare the next release');
    expect(details).not.toHaveTextContent('direct');
  });

  it('collapses array roots and resets selection to available fields when the revision changes', () => {
    const rendered = render(
      <WorkspaceReviewComparison
        before={[]}
        after={[{ title: 'New' }]}
        subject="Schema"
        versionLabel="Candidate r1"
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Toggle (root)', exact: true }));
    expect(screen.queryByRole('button', { name: /Inspect.*title/ })).toBeNull();
    rendered.rerender(
      <WorkspaceReviewComparison
        before={{ old: 1 }}
        after={{ new: 2 }}
        subject="Schema"
        versionLabel="Candidate r2"
      />
    );
    expect(screen.getByRole('complementary')).toHaveTextContent('Candidate r2');
    expect(screen.queryByText('New', { exact: true })).toBeNull();
  });
});
