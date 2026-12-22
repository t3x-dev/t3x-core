import { describe, expect, it } from 'vitest';
import { historyTime } from '@/domain/format/formatters';
import { historyDay, historyRows, matchesHistory } from '@/domain/history/historySearch';
import type { ApiCommit } from '@/types/api';

const commit: ApiCommit = {
  project_id: 'project',
  schema: 't3x/commit/v2',
  hash: 'sha256:a1234b56789',
  parents: [],
  branch: 'main',
  author: { type: 'human', name: 'Lin' },
  sources: null,
  provenance: null,
  committed_at: new Date(2026, 6, 9, 23, 59, 59).toISOString(),
  message: 'Ship supplier changes',
  address_number: '27',
  content: { trees: [{ key: 'prd', slots: { title: 'Release' }, children: [] }], relations: [] },
};
const filters = { search: '', author: 'all', from: '', to: '' };
describe('History list projections', () => {
  it.each([
    '27',
    '#27',
    'a1234b5',
    'SHA256:A1234B56789',
    'supplier',
    'Lin',
  ])('finds %s', (search) => {
    expect(matchesHistory(commit, { ...filters, search })).toBe(true);
  });
  it('requires exact numbers after a hash sign', () => {
    expect(matchesHistory(commit, { ...filters, search: '#2' })).toBe(false);
  });
  it('uses inclusive local calendar days, even on the last second of the day', () => {
    expect(historyDay(commit.committed_at)).toBe('2026-07-09');
    expect(historyTime(commit.committed_at)).toContain('Thu');
    expect(historyTime(commit.committed_at)).toContain('23:59:59');
    expect(matchesHistory(commit, { ...filters, from: '2026-07-09', to: '2026-07-09' })).toBe(true);
    expect(matchesHistory(commit, { ...filters, from: '2026-07-10' })).toBe(false);
    expect(matchesHistory({ ...commit, committed_at: '?' }, { ...filters, to: '2026-07-09' })).toBe(
      false
    );
    expect(historyTime('?')).toBe('Time unknown');
  });
  it('only counts against the known first parent and never changes API order', () => {
    const merge = {
      ...commit,
      hash: 'merge',
      parents: [commit.hash, 'elsewhere'],
      committed_at: new Date(2026, 6, 10, 15).toISOString(),
      content: { trees: [], relations: [] },
    };
    const revisions = [commit, merge];
    expect(historyRows([merge])[0].diffStats).toBeUndefined();
    expect(
      historyRows([{ ...commit, contentUnavailable: true }, merge])[0].diffStats
    ).toBeUndefined();
    expect(historyRows(revisions).map((r) => r.diffStats)).toEqual([
      { addedCount: 0, modifiedCount: 0, removedCount: 1 },
      { addedCount: 1, modifiedCount: 0, removedCount: 0 },
    ]);
    expect(revisions[0]).toBe(commit);
  });
});
