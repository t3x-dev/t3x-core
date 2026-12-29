import type { StateSince } from '@t3x-dev/api-client';
import { expect, it } from 'vitest';
import { changesSince, onlyOwnCommits } from '@/domain/project/stateSince';
import type { ApiCommit } from '@/types/api';

const person = (id: string) => ({ kind: 'human' as const, id: `human:${id}` });
const entry = (digest: string, by: string) => ({
  digest,
  committed_at: '2026-12-29T10:00:00Z',
  committed_by: person(by),
  decided_by: person(by),
});
function commit(hash: string, slots: Record<string, unknown>, parent?: string) {
  return {
    hash,
    parents: parent ? [parent] : [],
    content: { trees: [{ key: 'plan', slots, children: [] }], relations: [] },
  } as unknown as ApiCommit;
}
function since(commits: StateSince['commits'], extra: Partial<StateSince> = {}): StateSince {
  return {
    person_id: 'human:ana',
    branch: 'main',
    head: commits[0]?.digest ?? null,
    last_seen: { digest: 'a', at: '2026-12-28T10:00:00Z' },
    commits,
    complete: true,
    moves: [],
    ...extra,
  };
}

const a = commit('a', { price: 19, date: '5 March', people: 4 });
const b = commit('b', { price: 22, date: '5 March', people: 5 }, 'a');
const c = commit('c', { price: 24, date: '5 March', people: 4 }, 'b');
const all = new Map([a, b, c].map((item) => [item.hash, item]));

it('shows a value that changed twice once, from the value last seen to the value today', () => {
  const rows = changesSince(since([entry('c', 'tom'), entry('b', 'mia')]), a, c, all);
  expect(rows).toMatchObject([
    {
      kind: 'edited',
      before: 19,
      after: 24,
      commit: { digest: 'c', decided_by: { id: 'human:tom' } },
    },
  ]);
});

it('names the commit that last touched each place, and nobody when it cannot tell', () => {
  const d = commit('d', { price: 24, date: '12 March', people: 4 }, 'c');
  const list = since([entry('d', 'mia'), entry('c', 'tom'), entry('b', 'mia')]);
  const who = (history: Map<string, ApiCommit>) =>
    Object.fromEntries(
      changesSince(list, a, d, history).map((row) => [row.after, row.commit?.digest])
    );
  expect(who(new Map([...all, ['d', d]]))).toEqual({ '12 March': 'd', 24: 'c' });
  expect(who(new Map([['d', d]]))).toEqual({ '12 March': undefined, 24: undefined });
});

it('shows a renamed place as one change', () => {
  const renamed = commit('b', { cost: 19, date: '5 March', people: 4 }, 'a');
  const list = since([entry('b', 'mia')], { moves: [{ from: 'plan/price', to: 'plan/cost' }] });
  expect(changesSince(list, a, renamed)).toMatchObject([{ kind: 'renamed' }]);
});

it('has nothing to tell someone about their own changes only', () => {
  expect(onlyOwnCommits(since([entry('b', 'ana')]))).toBe(true);
  expect(onlyOwnCommits(since([entry('c', 'ana'), entry('b', 'mia')]))).toBe(false);
  expect(onlyOwnCommits(since([entry('b', 'ana')], { complete: false }))).toBe(false);
});
