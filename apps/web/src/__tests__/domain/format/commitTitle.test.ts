import { expect, it } from 'vitest';
import { commitTitle } from '@/domain/format/formatters';

const budget = 'content/trees/[key=trip_plan]/children/[key=budget.yaml]/slots';

it('names a commit without a message by the fields it changed', () => {
  expect(commitTitle(null, 1, [`${budget}/limit`])).toBe('Change Limit in budget.yaml');
  expect(commitTitle('', 2, [`${budget}/limit`, `${budget}/flights`])).toBe(
    'Change 2 fields in budget.yaml'
  );
});

it('keeps the recorded message, and says so when nothing names the commit', () => {
  expect(commitTitle('Raise the limit', 1, [`${budget}/limit`])).toBe('Raise the limit');
  expect(commitTitle(null, 3)).toBe('No message · 3 edits');
  expect(commitTitle(null)).toBe('No commit message');
});
