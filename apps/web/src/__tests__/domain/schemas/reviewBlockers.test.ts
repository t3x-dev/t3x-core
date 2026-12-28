import { expect, it } from 'vitest';
import { reviewBlockers } from '@/domain/schemas/reviewBlockers';

const passed = {
  report: { valid: true, issues: [], layers: [] },
  adoption: { allowed: true, reason: null },
  impact: null,
};
const issue = (message: string, path?: string, blocking = true) => ({
  code: 'X',
  message,
  path,
  blocking,
});
const blockedImpact = (path: string, message: string) => ({
  status: 'blocked' as const,
  canAdopt: false,
  canPublish: false,
  changes: [],
  items: [
    { kind: 'blocked' as const, code: 'B', path, message, affectedPaths: [] },
    { kind: 'needs_input' as const, code: 'N', path: 'trip', message: 'Later', affectedPaths: [] },
  ],
  content: { source: 'empty' as const, hash: null, valid: null, ready: null, issues: [] },
});

it('finds nothing to fix in a schema that passed', () => {
  expect(reviewBlockers(passed)).toEqual([]);
});

it('names each blocking problem once, with its place, and leaves out advice', () => {
  expect(
    reviewBlockers({
      ...passed,
      report: {
        valid: false,
        layers: [],
        issues: [
          issue('Two modules define this.', 'trip/budget'),
          issue('Two modules define this.', 'trip/budget'),
          issue('Only advice.', 'trip', false),
          issue('A module is missing.', '$sources'),
        ],
      },
      adoption: { allowed: false, reason: 'You cannot use this module.' },
      impact: blockedImpact('$', 'Resolve the definition checks first.'),
    })
  ).toEqual([
    { message: 'Two modules define this.', path: 'trip/budget' },
    { message: 'A module is missing.', path: undefined },
    { message: 'You cannot use this module.', path: undefined },
  ]);
});

it('says why the saved values could not be checked', () => {
  expect(reviewBlockers({ ...passed, impact: blockedImpact('$', 'No single root.') })).toEqual([
    { message: 'No single root.', path: undefined },
  ]);
});

it('always gives a reason', () => {
  expect(reviewBlockers({ ...passed, report: { ...passed.report, valid: false } })).toHaveLength(1);
});
