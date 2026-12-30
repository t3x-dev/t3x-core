import { describe, expect, it } from 'vitest';
import { changeHeadline } from '@/domain/changes/changePresentation';
import { moveChange, placeMoves } from '@/domain/changes/moves';
import { committedStateDiff } from '@/domain/diff/committedStateDiff';
import { structuredChangeIndex } from '@/domain/diff/structuredStateDiff';
import { changeValues } from '@/domain/format/valueText';
import { historyTitle } from '@/domain/history/historySearch';
import { editsByChange } from '@/domain/workspaces/changeEdits';
import { composeDraftChangeCards } from '@/domain/workspaces/composeDraftChanges';
import { documentChanges, proposalChanges } from '@/domain/workspaces/proposalChanges';
import { reviewChangedFields } from '@/domain/workspaces/reviewComparison';
import type { ApiCommit } from '@/types/api';

const before = {
  plan: {
    requirements: {
      list: { title: 'List open changes', priority: 'must' },
      link: { title: 'Return a link' },
    },
  },
};
const after = {
  plan: {
    requirements: { share_link: { title: 'Return a link' } },
    later: { list: { title: 'List open changes', priority: 'could' } },
  },
};
const moves = [
  { from: 'plan/requirements/link', to: 'plan/requirements/share_link' },
  { from: 'plan/requirements/list', to: 'plan/later/list' },
];
const root = { nodeId: 'root', path: '', before, after };

describe('moved items', () => {
  it('names only the part of the place that differs', () => {
    expect(moves.map((move) => moveChange(move))).toEqual([
      {
        kind: 'renamed',
        crumbs: ['Plan', 'Requirements', 'Share link'],
        before: 'Link',
        after: 'Share link',
      },
      { kind: 'moved', crumbs: ['Plan', 'Later', 'List'], before: 'Requirements', after: 'Later' },
    ]);
    expect(moveChange({ from: 'plan/a', to: 'a' })).toMatchObject({
      before: 'Plan',
      after: 'Document',
    });
    expect(moveChange({ from: 'plan/a', to: 'plan/b/c' })).toMatchObject({
      before: 'A',
      after: 'B › C',
    });
    expect(moveChange({ from: 'plan/a', to: 'plan/b/a' })).toMatchObject({
      before: 'Plan',
      after: 'Plan › B',
    });
  });

  it('leaves out a move that this content cannot run', () => {
    const missing = { from: 'plan/none', to: 'plan/some' };
    expect(placeMoves(before, [missing])).toEqual({ before, moves: [] });
    expect(composeDraftChangeCards([root], before, after, [missing])).toEqual(
      composeDraftChangeCards([root], before, after)
    );
  });

  it('is one change, and an edit inside it is another', () => {
    const { rows, counts, total } = proposalChanges(
      composeDraftChangeCards([root], before, after, moves)
    );
    expect(rows.map(({ kind, path, before, after }) => ({ kind, path, before, after }))).toEqual([
      { kind: 'renamed', path: moves[0]!.to, before: 'Link', after: 'Share link' },
      { kind: 'moved', path: moves[1]!.to, before: 'Requirements', after: 'Later' },
      { kind: 'edited', path: 'plan/later/list/priority', before: 'must', after: 'could' },
    ]);
    expect(counts).toEqual({ added: 0, edited: 1, moved: 1, renamed: 1, removed: 0 });
    expect(total).toBe(3);
    expect(changeValues(rows)).toBe('Renamed to Share link, Moved to Later, must → could');
  });

  it('reads the two places of a saved edit when the server sent no list', () => {
    const value = { title: 'Return a link' };
    const card = { nodeId: 'a', path: 'b', beforePath: 'a', afterPath: 'b' };
    expect(proposalChanges([{ ...card, before: value, after: value }]).message).toBe(
      'Rename A to B'
    );
  });

  it('says what was moved in the headline', () => {
    const rows = moves.map((move) => moveChange(move));
    expect(changeHeadline(rows.slice(0, 1))).toBe('Rename Link to Share link');
    expect(changeHeadline(rows.slice(1))).toBe('Move List to Later');
    expect(changeHeadline(rows)).toBe('Change 2 items in Requirements and Later');
  });

  it('gives Review one row for the move and one for the edit', () => {
    expect(
      reviewChangedFields(before, after, moves).map(({ node, move }) => [node.path, !!move])
    ).toEqual([
      ['plan/requirements/share_link', true],
      ['plan/later/list', true],
      ['plan/later/list/priority', false],
    ]);
  });

  it('has one name and one count in the draft, Reviews and History', () => {
    const list = { title: 'List open changes' };
    const section = (key: string, children: object[]) => ({ key, slots: {}, children });
    const stored = (holder: string, key: string) => ({
      relations: [],
      trees: [
        section(
          'plan',
          ['requirements', 'later'].map((name) =>
            section(name, name === holder ? [{ key, slots: list, children: [] }] : [])
          )
        ),
      ],
    });
    const plain = (holder: string, key: string) => ({
      plan: { requirements: {}, later: {}, [holder]: { [key]: list } },
    });
    for (const [holder, key, message, name] of [
      ['later', 'list', 'Move List to Later', 'Later'],
      ['requirements', 'open_list', 'Rename List to Open list', 'Requirements'],
    ] as const) {
      const moved = [{ from: 'plan/requirements/list', to: `plan/${holder}/${key}` }];
      const change = documentChanges(plain('requirements', 'list'), plain(holder, key), moved);
      expect(change).toMatchObject({ total: 1, name, message });
      const index = structuredChangeIndex(stored('requirements', 'list'), stored(holder, key));
      const commit = { message, parents: ['base'] } as ApiCommit;
      expect(historyTitle(commit, index)).toBe(name);
      // A person can write the same words about something else.
      const own = { ...commit, message: 'Move the launch to Friday' };
      expect(historyTitle(own, index)).toBe('Move the launch to Friday');
    }
  });

  it('gives History the same changes', () => {
    const content = (list: string, holder: string, link: string) => ({
      relations: [],
      trees: [
        {
          key: 'plan',
          slots: {},
          children: [
            {
              key: 'requirements',
              slots: {},
              children: [
                ...(holder === 'requirements'
                  ? [{ key: 'list', slots: { priority: list }, children: [] }]
                  : []),
                { key: link, slots: { title: 'Return a link' }, children: [] },
              ],
            },
            ...(holder === 'later'
              ? [
                  {
                    key: 'later',
                    slots: {},
                    children: [{ key: 'list', slots: { priority: list }, children: [] }],
                  },
                ]
              : []),
          ],
        },
      ],
    });
    const old = content('must', 'requirements', 'link');
    const now = content('could', 'later', 'share_link');
    const diff = committedStateDiff(old, now, moves);
    expect(diff.moved?.moves).toEqual(moves);
    expect(diff.moved?.changes).toMatchObject([
      { kind: 'modified', path: 'plan/later/list/priority' },
    ]);
    expect(diff.changes.length).toBeGreaterThan(1);
    expect(committedStateDiff(old, now).moved).toBeUndefined();
  });

  it('gives the move and each older edit inside it to the edit that made it', () => {
    const raise = { id: 'raise', paths: ['plan/requirements/list/priority'] };
    const moving = { id: 'moving', paths: [moves[1]!.from, moves[1]!.to] };
    const places = [
      { id: 'moved:plan/later/list', path: moves[1]!.to, move: moves[1] },
      { id: 'plan/later/list/priority', path: 'plan/later/list/priority' },
      { id: 'plan/later/list/title', path: 'plan/later/list/title' },
    ];
    const found = editsByChange(places, [raise, moving]);
    expect([...found.values()].map(({ id }) => id)).toEqual(['moving', 'raise', 'moving']);
  });
});
