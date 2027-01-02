import { describe, expect, it } from 'vitest';
import {
  type ApiPullRequestMergeReview,
  chooseSideForRemaining,
  openConflicts,
  parseCustomValue,
  previewMerge,
  savedChoices,
} from '@/domain/project/pullRequestMergeReview';
import { changeId, withChanges } from '../../fixtures/mergeReview';

const everywhere = { base: true, source: true, target: true };
const review = withChanges({
  nodes: [
    {
      path: 'candidate/product',
      status: 'conflict',
      presence: everywhere,
      slots: [
        { key: 'goal', base: 'old', source: 'dev goal', target: 'main goal', conflict: true },
        { key: 'name', base: 'T3X', source: 'T3X', target: 'T3X', merged: 'T3X', conflict: false },
        { key: 'owner', base: 'a', source: 'b', target: 'a', merged: 'b', conflict: false },
        { key: 'score', base: 1, source: 2, target: 3, conflict: true },
        {
          key: 'tags',
          base: ['a'],
          source: ['a', 'b', 'c'],
          target: ['a', 'd'],
          merged: ['a', 'b', 'c', 'd'],
          conflict: false,
        },
      ],
    },
    {
      path: 'candidate/legacy',
      status: 'conflict',
      presence: { base: true, source: false, target: true },
      slots: [{ key: 'note', base: 'x', target: 'y', conflict: true }],
    },
    {
      path: 'candidate/extra',
      status: 'source_only',
      presence: { base: false, source: true, target: false },
      slots: [{ key: 'ready', source: true, merged: true, conflict: false }],
    },
  ],
}) as unknown as ApiPullRequestMergeReview;
const goal = changeId('candidate/product', '/goal');
const score = changeId('candidate/product', '/score');
const legacy = changeId('candidate/legacy');
const extra = changeId('candidate/extra');
const item = (name: string) => JSON.stringify(['candidate/product', '/tags', JSON.stringify(name)]);

describe('pull request merge choices', () => {
  it('waits for every conflict and fills only the ones that are left', () => {
    const open = openConflicts(review, { [goal]: { value: 'mine' } });
    expect(open.map(({ id }) => id).sort()).toEqual([legacy, score].sort());
    expect(chooseSideForRemaining(review, { [goal]: { value: 'mine' } }, 'target')).toEqual({
      [goal]: { value: 'mine' },
      [score]: 'target',
      [legacy]: 'target',
    });
  });

  it('shows the result of single fields, list items and whole sections', () => {
    const merged = previewMerge(review, {
      [goal]: 'target',
      [score]: { value: 42 },
      [item('c')]: 'target',
      [legacy]: 'source',
      [extra]: 'target',
      'from another version': 'source',
    });
    expect(merged.get('candidate/product')).toEqual({
      goal: 'main goal',
      name: 'T3X',
      owner: 'b',
      score: 42,
      tags: ['a', 'b', 'd'],
    });
    expect(merged.has('candidate/legacy')).toBe(false);
    expect(merged.has('candidate/extra')).toBe(false);
  });

  it('keeps typed text as text only when the field holds text', () => {
    expect(parseCustomValue('123', { source: 'a', target: 'b' })).toBe('123');
    expect(parseCustomValue('123', { source: 1, target: 'b' })).toBe(123);
    expect(parseCustomValue('{bad', { source: 1 })).toBe('{bad');
  });

  it('reads a review that was decided per section as choices', () => {
    const decisions = {
      conflictResolutions: {
        'candidate/product': {
          edit: { key: 'product', slots: { goal: 'dev goal', owner: 'b', score: 9 }, children: [] },
        },
        'candidate/legacy': 'target' as const,
      },
      keepFromSource: [],
      keepFromTarget: [],
      keepRelationsFromSource: true,
      keepRelationsFromTarget: true,
    };
    expect(savedChoices({ ...review, decisions })).toEqual({
      [goal]: 'source',
      [score]: { value: 9 },
      [legacy]: 'target',
      [extra]: 'target',
    });
    expect(savedChoices({ ...review, decisions, choices: { [goal]: 'target' } })).toEqual({
      [goal]: 'target',
    });
    // An earlier choice was about a place that is now merged in smaller parts.
    const older = { [goal]: 'target' as const, 'the whole list': 'source' as const };
    expect(savedChoices({ ...review, decisions, choices: older })).toEqual({
      [goal]: 'target',
      [score]: { value: 9 },
      [legacy]: 'target',
      [extra]: 'target',
    });
  });
});
