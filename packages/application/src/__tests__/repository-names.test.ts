import { expect, it } from 'vitest';
import { inspectRepositoryName } from '../repository-names';

it.each([
  ['My plan', 'My-plan'],
  ['Café Straße', 'Cafe-Strasse'],
  ['日本語 café', 'cafe'],
  ['한국어 plan 2', 'plan-2'],
  ['-draft-', '-draft-'],
])('makes an address from %s', (input, name) => {
  expect(inspectRepositoryName(input)).toMatchObject({ name, valid: true });
});

it('says what is missing when no letter can be used', () => {
  expect(inspectRepositoryName('发布计划')).toMatchObject({
    valid: false,
    code: 'NAME_REQUIRES_ALPHANUMERIC',
    message:
      'Use at least one letter from A to Z, or a number. The name is part of the web address.',
  });
  expect(inspectRepositoryName('  ').code).toBe('NAME_EMPTY');
});
