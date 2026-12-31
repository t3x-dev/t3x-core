import { expect, it } from 'vitest';
import { branchNameProblem } from '../branch-name';

it.each(['main', 'feature/new-prices', 'v1.2', 'neue-preise-ü', '价格'])('takes %s', (name) => {
  expect(branchNameProblem(name, ['other'])).toBeUndefined();
});

it.each([
  '',
  ' ',
  'a  b ?#',
  'a b',
  '/a',
  'a/',
  'a//b',
  'a..b',
  '.a',
  'a/.b',
  'a.',
  'a.lock',
  'a@{b',
  '-a',
  '@',
  'HEAD',
  'a\u0000b',
  'x'.repeat(201),
])('refuses %j', (name) => {
  expect(branchNameProblem(name)).toMatch(/name/);
});

it('refuses a name that only differs in capital letters', () => {
  expect(branchNameProblem('Main', ['main'])).toBe('There is already a branch called “main”.');
});
