import { describe, expect, it } from 'vitest';
import { fixedIssueNumbers, issuesToFix, withFixedIssue } from '@/domain/project/issues';

describe('the issue that a pull request fixes', () => {
  it('reads the words of GitHub, each number once', () => {
    expect(fixedIssueNumbers('Fixes #4, closes: #7 and resolved #4. See #9.')).toEqual([4, 7]);
  });
  it('adds the words to the description, and never twice', () => {
    expect(withFixedIssue('', 4)).toBe('Fixes #4');
    expect(withFixedIssue('A quieter hotel.\n', 4)).toBe('A quieter hotel.\n\nFixes #4');
    expect(withFixedIssue('closes #4', 4)).toBe('closes #4');
  });
  it('puts an issue about a changed value first', () => {
    const issue = (path?: string) => ({ about: path ? { path, branch: 'main' } : null });
    const rows = issuesToFix([issue(), issue('trip/hotel')], ['trip/hotel']);
    expect(rows.map(({ issue: { about }, changedHere }) => [about?.path, changedHere])).toEqual([
      ['trip/hotel', true],
      [undefined, false],
    ]);
  });
});
