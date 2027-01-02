import { describe, expect, it } from 'vitest';
import { changesAt, pullRequestChanges } from '@/domain/project/pullRequestChanges';
import {
  type ApiPullRequestMergeReview,
  previewMerge,
} from '@/domain/project/pullRequestMergeReview';
import { changeId, withChanges } from '../../fixtures/mergeReview';

const both = { base: true, source: true, target: true };
const onlyIn = (side: 'source' | 'target') => ({
  base: false,
  source: side === 'source',
  target: side === 'target',
});
const review = withChanges({
  nodes: [
    {
      path: 'plan/hotel',
      status: 'auto',
      presence: both,
      slots: [
        { key: 'price', base: 420, target: 420, source: 310, merged: 310, conflict: false },
        {
          key: 'packing',
          base: ['map'],
          target: ['map', 'camera'],
          source: ['map', 'jacket', 'suitcase'],
          merged: ['map', 'jacket', 'suitcase', 'camera'],
          conflict: false,
        },
        {
          key: 'rooms',
          base: [{ key: 'twin_room', beds: 2 }],
          target: [{ key: 'twin_room', beds: 2 }],
          source: [{ key: 'twin_room', beds: 1 }],
          conflict: false,
        },
        { key: 'stars', base: 3, target: 4, source: 3, merged: 4, conflict: false },
        { key: 'title', base: 'Hotel', target: 'Hotel', source: 'Hotel', conflict: false },
      ],
    },
    {
      path: 'plan/budget',
      status: 'conflict',
      presence: both,
      slots: [{ key: 'body', base: '1200', target: '1300', source: '1090', conflict: true }],
    },
    {
      path: 'plan/friday',
      status: 'target_only',
      presence: onlyIn('target'),
      slots: [{ key: 'body', target: 'Fly in', merged: 'Fly in', conflict: false }],
    },
    {
      path: 'plan/old',
      status: 'conflict',
      presence: { base: true, source: false, target: true },
      slots: [{ key: 'body', base: 'a', target: 'b', conflict: true }],
    },
    {
      path: 'plan/food',
      status: 'source_only',
      presence: onlyIn('source'),
      slots: [{ key: 'budget', source: 40, merged: 40, conflict: false }],
    },
    {
      path: 'plan/food/lunch',
      status: 'source_only',
      presence: onlyIn('source'),
      slots: [{ key: 'place', source: 'Nishiki', merged: 'Nishiki', conflict: false }],
    },
  ],
}) as unknown as ApiPullRequestMergeReview;

describe('pullRequestChanges', () => {
  it('lists each change once, conflicts first, and not what only the target changed', () => {
    const rows = pullRequestChanges(review).map(({ name, kind, before, after, decision }) => [
      name,
      kind,
      before,
      after,
      decision,
    ]);
    expect(rows.slice(0, 2)).toEqual([
      ['plan.budget.body', 'edited', '1300', '1090', 'open'],
      ['plan.old', 'removed', { body: 'b' }, undefined, 'open'],
    ]);
    expect(rows.slice(2)).toHaveLength(5);
    expect(rows.slice(2)).toEqual(
      expect.arrayContaining([
        ['plan.hotel.price', 'edited', 420, 310, 'included'],
        ['plan.hotel.packing: jacket', 'added', undefined, 'jacket', 'included'],
        ['plan.hotel.packing: suitcase', 'added', undefined, 'suitcase', 'included'],
        ['plan.hotel.rooms.0.beds', 'edited', 2, 1, 'included'],
        ['plan.food', 'added', undefined, { budget: 40, lunch: { place: 'Nishiki' } }, 'included'],
      ])
    );
  });

  it('names a place inside a list by its key', () => {
    const beds = pullRequestChanges(review).find(({ name }) => name.endsWith('beds'));
    expect(beds?.crumbs).toEqual(['Plan', 'Hotel', 'Rooms', 'Twin room', 'Beds']);
  });

  it('keeps the order and still shows what was reverted', () => {
    const choices = {
      [changeId('plan/budget', '/body')]: { value: '1150' },
      [changeId('plan/old')]: 'source' as const,
      [changeId('plan/food')]: 'target' as const,
    };
    const decided = pullRequestChanges(review, choices);
    expect(decided.map(({ id }) => id)).toEqual(pullRequestChanges(review).map(({ id }) => id));
    const find = (name: string) => decided.find((change) => change.name === name);
    expect(find('plan.budget.body')).toMatchObject({ decision: 'own', after: '1150' });
    expect(find('plan.old')).toMatchObject({ decision: 'reviewed' });
    expect(find('plan.food')).toMatchObject({ decision: 'kept', after: { budget: 40 } });
  });

  it('finds the changes of a place, also when a section around it is the change', () => {
    const changes = pullRequestChanges(review);
    const names = (path: string, field?: string) =>
      changesAt(changes, path, field).map(({ name }) => name);
    expect(names('plan/food/lunch', 'place')).toEqual(['plan.food']);
    expect(names('plan/hotel', 'price')).toEqual(['plan.hotel.price']);
    expect(names('plan/hotel', 'packing')).toHaveLength(2);
    expect(names('plan/hotel', 'stars')).toEqual([]);
  });

  it('names a list item by the field that the schema gives', () => {
    const day = (date: string, plan: string) => ({ date, plan });
    const trip = withChanges({
      nodes: [
        {
          path: 'plan/trip',
          status: 'conflict',
          presence: both,
          item_fields: { '/days': 'date' },
          slots: [
            {
              key: 'days',
              base: [day('1 March', 'Museum'), day('2 March', 'Beach'), day('3 March', 'Market')],
              source: [day('1 March', 'Museum'), day('2 March', 'Boat')],
              target: [day('1 March', 'Park'), day('2 March', 'Hike'), day('3 March', 'Market')],
              conflict: true,
            },
          ],
        },
      ],
    }) as unknown as ApiPullRequestMergeReview;
    const changes = pullRequestChanges(trip);
    expect(changes.map(({ crumbs, conflict }) => [crumbs.slice(2).join(' › '), conflict])).toEqual([
      ['Days › 2 March › Plan', true],
      ['Days › 3 March', false],
    ]);
    expect(previewMerge(trip, { [changes[0].id]: 'source' }).get('plan/trip')).toEqual({
      days: [day('1 March', 'Park'), day('2 March', 'Boat')],
    });
  });
});
