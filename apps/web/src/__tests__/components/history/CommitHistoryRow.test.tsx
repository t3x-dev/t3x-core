// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CommitHistoryRow } from '@/components/history/CommitHistoryRow';
import { layoutCompactCommitGraph } from '@/domain/history/compactCommitGraph';
import { historyRows } from '@/domain/history/historySearch';
import type { ApiCommit } from '@/types/api';

function row(overrides: Partial<ApiCommit>) {
  const commit: ApiCommit = {
    hash: 'sha256:abcdef123',
    branch: 'main',
    schema: 't3x/commit/v2',
    project_id: 'one',
    parents: [],
    author: { type: 'human', name: 'W' },
    committed_at: '2026-07-29T08:00:00.000Z',
    content: { trees: [], relations: [] },
    message: 'Seed state',
    sources: null,
    provenance: null,
    ...overrides,
  };
  const onOpen = vi.fn();
  const graph = layoutCompactCommitGraph([commit], { mode: 'all' });
  render(
    <CommitHistoryRow
      item={historyRows([commit])[0]!}
      rail={graph.rows[0]!}
      width={graph.width}
      showDay
      showBranch={false}
      onOpen={onOpen}
    />
  );
  return onOpen;
}

describe('CommitHistoryRow', () => {
  it.each([
    null,
    '',
    '   ',
  ])('keeps the hash for unnumbered commits with no message %j', (message) => {
    row({ message });
    expect(screen.getByText('No commit message')).toBeInTheDocument();
    expect(screen.getByText('abcdef1')).toBeInTheDocument();
  });
  it('shows only the number, participant and a short time on a single branch', () => {
    const onOpen = row({
      hash: 'sha256:0530ef8',
      address_number: '12',
      parents: ['sha256:parent'],
      committed_by: { kind: 'human', id: 'human:Lin' },
      message: 'Correct canonical PRD title and summary slots',
    });
    const button = screen.getByRole('button', { name: /Correct canonical PRD/ });
    expect(button).toHaveTextContent('#12');
    expect(button).toHaveTextContent('Lin');
    expect(button).not.toHaveTextContent(/0530ef8|main|Committed by|human:/);
    expect(button.querySelector('time')?.textContent).toMatch(/^\d\d:\d\d$/);
    expect(button.querySelector('svg path')).toBeTruthy();
    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledWith('sha256:0530ef8');
  });
  it('opens the root in History without an outgoing graph line', () => {
    const onOpen = row({ hash: 'sha256:root' });
    expect(screen.queryByRole('link')).toBeNull();
    const button = screen.getByRole('button', { name: /root/i });
    expect(button.querySelector('svg path')).toBeNull();
    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledWith('sha256:root');
  });
});
