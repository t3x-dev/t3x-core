import { expect, it } from 'vitest';
import { suggestedPullRequestWords } from '../lib/pull-request-comparison';

it('names a pull request after its branch when nobody described it', () => {
  expect(suggestedPullRequestWords({ name: 'one-more-night' })).toEqual({
    title: 'One more night',
    description: '',
  });
});

it('never shows the mark that an AI tool leaves on its branch', () => {
  const description = 'Started by t3x_propose_change, request 5f1c';
  expect(suggestedPullRequestWords({ name: 'one-more-night', description })).toEqual({
    title: 'One more night',
    description: '',
  });
});

it('keeps what a person wrote', () => {
  const description = 'Stay until the 14th';
  expect(suggestedPullRequestWords({ name: 'x', description })).toEqual({
    title: description,
    description,
  });
});
