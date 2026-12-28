import { describe, expect, it } from 'vitest';
import { containsCommit, firstParentRange, mergeRange } from '@/domain/history/commitRange';
import { historyParticipants, historyRows, historyTitle } from '@/domain/history/historySearch';
import { historyTimeline } from '@/domain/history/historyTimeline';
import type { ApiCommit } from '@/types/api';

function commit(n: number, parents: number[], branch = 'main'): ApiCommit {
  return {
    project_id: 'repo',
    schema: 't3x/commit/v2',
    hash: String(n),
    address_number: String(n),
    parents: parents.map(String),
    branch,
    author: { type: 'human', name: branch === 'main' ? 'Lin' : 'Jamie' },
    committed_at: new Date(Date.UTC(2026, 11, 24, 0, n)).toISOString(),
    content: {
      trees: [{ key: 'goals', slots: n >= 43 ? { owner: 'Jamie' } : {}, children: [] }],
      relations: [],
    },
    sources: null,
    provenance: null,
    message: 'Review 1 authoring Workspace changes.',
  };
}
const root = commit(40, []),
  base = commit(41, [40]),
  fork = commit(42, [40], 'rules'),
  tip = commit(43, [42], 'rules'),
  merge = commit(44, [41, 43]),
  next = commit(45, [43], 'rules');
const graph = [next, merge, tip, fork, base, root];
const known = new Map(graph.map((c) => [c.hash, c]));
const main = historyRows(graph.slice(1));
const none = { author: 'all', search: '', from: '', to: '' };
const hashes = (t: ReturnType<typeof historyTimeline>) => t.rows.map((row) => row.commit.hash);

describe('history timeline', () => {
  it('lists every commit once, newest first and above its parents', () => {
    const view = historyTimeline(historyRows([...graph, root].reverse()), undefined, false, none);
    expect(hashes(view)).toEqual(['45', '44', '43', '42', '41', '40']);
    const tied = graph.map((c) => ({ ...c, committed_at: root.committed_at }));
    const order = hashes(historyTimeline(historyRows(tied), undefined, false, none));
    expect(order.indexOf('44')).toBeLessThan(order.indexOf('43'));
    expect(order.at(-1)).toBe('40');
  });
  it('folds a branch by its actual head and searches the merged work', () => {
    const folded = historyTimeline(main, merge.hash, false, none);
    expect(hashes(folded)).toEqual(['44', '41', '40']);
    expect(hashes(historyTimeline(main, merge.hash, true, none))).toEqual([
      '44',
      '43',
      '42',
      '41',
      '40',
    ]);
    const filtered = historyTimeline(main, merge.hash, false, {
      ...none,
      search: 'goals/owner',
      author: 'Jamie',
    });
    expect(hashes(filtered)).toEqual(['43']);
    expect(filtered.rows[0]).toMatchObject({ title: 'Goals', value: 'Jamie' });
    expect(hashes(historyTimeline(main, merge.hash, false, { ...none, search: '#42' }))).toEqual([
      '42',
    ]);
  });
  it('uses only confirmed field changes for the two system templates and keeps meaningful titles and raw records', () => {
    const user = {
      ...merge,
      message: 'Review 1 authoring Workspace changes. Keep Friday.\nRationale',
    };
    expect(historyTitle(user, [{ kind: 'removed', path: 'candidate/list/title' }])).toBe(
      'Review 1 authoring Workspace changes. Keep Friday.'
    );
    expect(historyTitle(merge, [{ kind: 'removed', path: 'candidate/list/title' }])).toBe('List');
    const change = [{ kind: 'modified' as const, path: 'trip/budget/total' }];
    const wrote = (message: string) => historyTitle({ ...merge, message }, change);
    // Older commits say Edit, newer ones Update. Both name the same place.
    for (const verb of ['Edit', 'Update']) {
      expect(wrote(`${verb} Total in Budget`)).toBe('Budget');
      expect(wrote(`${verb} Total in Travel money`)).toBe('Travel money');
      expect(wrote(`${verb} budget in May`)).toBe(`${verb} budget in May`);
    }
    const item = [{ kind: 'added' as const, path: 'trip/day_3/points/2', item: 2 }];
    expect(historyTitle({ ...merge, message: 'Edit Points in Day 3' }, item)).toBe('Day 3');
    expect(wrote('Edit Total in Budget and update Schema')).toBe('Budget');
    // An older count of the same change is not a name.
    expect(wrote('Add 23 fields in 9 places and update Schema')).toBe('Budget');
    expect(historyRows([merge, tip])[0]).toMatchObject({
      title: 'Workspace submission',
      paths: [],
    });
    expect(merge.message).toBe('Review 1 authoring Workspace changes.');
  });
  it('finds a decision maker without attributing the commit to them', () => {
    const c = {
      ...merge,
      committed_by: { kind: 'human' as const, id: 'human:Lin' },
      decided_by: { kind: 'human' as const, id: 'human:Jo' },
    };
    const [author, decider] = historyParticipants(c);
    expect(author).toBe('Committed by human:Lin');
    expect(decider).toBe('Decided by human:Jo');
    expect(
      hashes(historyTimeline(historyRows([c]), undefined, false, { ...none, author: decider }))
    ).toEqual(['44']);
  });
});

describe('immutable ranges', () => {
  it('excludes shared ancestry and later source changes, even for multiple source parents', () => {
    expect(mergeRange(known, { ...merge, parents: ['41', '43', '42'] }).revisions).toEqual([
      tip,
      fork,
    ]);
    const partial = new Map(known);
    partial.delete('42');
    expect(mergeRange(partial, merge)).toEqual({ revisions: [], missing: '42' });
  });
  it('only states absence on main once the whole reachable path has been inspected', () => {
    expect(containsCommit(known, merge.hash, tip.hash)).toBe(true);
    expect(containsCommit(known, merge.hash, next.hash)).toBe(false);
    const partial = new Map(known);
    partial.delete(tip.hash);
    expect(containsCommit(partial, merge.hash, fork.hash)).toBeUndefined();
    expect(containsCommit(partial, merge.hash, tip.hash)).toBe(true);
  });
  it('follows first parents in either direction and refuses to linearize parallel work', () => {
    expect(firstParentRange(known, root, merge)).toEqual({
      direction: 'forward',
      revisions: [base, merge],
    });
    expect(firstParentRange(known, merge, root)).toEqual({
      direction: 'reverse',
      revisions: [merge, base],
    });
    expect(firstParentRange(known, next, merge)).toEqual({ direction: 'separate', revisions: [] });
    expect(firstParentRange(known, base, base)).toEqual({ direction: 'forward', revisions: [] });
  });
  it('never fills an unknown gap with a guessed commit or loops on malformed data', () => {
    const partial = new Map(known);
    partial.delete('41');
    expect(firstParentRange(partial, root, merge)).toEqual({ missing: '41', revisions: [] });
    partial.set('41', { ...base, parents: ['44'] });
    expect(() => firstParentRange(partial, root, merge)).toThrow(/cycle/);
  });
});
