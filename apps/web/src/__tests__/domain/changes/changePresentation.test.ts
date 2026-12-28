import { describe, expect, it } from 'vitest';
import {
  type ChangeKind,
  changeCrumbs,
  changeHeadline,
  listChanges,
  storedCrumbs,
} from '@/domain/changes/changePresentation';

const change = (path: string, kind: ChangeKind = 'edited') => ({
  kind,
  crumbs: changeCrumbs(path),
});

describe('change presentation', () => {
  it('reads plain keys as words and shows every other key exactly', () => {
    expect(changeCrumbs('candidate/agent_rules/max-turns')).toEqual(['Agent rules', 'Max turns']);
    expect(changeCrumbs('candidate')).toEqual(['Candidate']);
    expect(changeCrumbs('apiKey/负责人')).toEqual(['apiKey', '负责人']);
    expect(changeCrumbs('')).toEqual(['Document']);
  });

  it('keeps slashes inside quoted keys and selectors, and counts list items from one', () => {
    expect(changeCrumbs('paths/"a/b"/[key=c/d]')).toEqual(['Paths', '"a/b"', '[key=c/d]']);
    expect(changeCrumbs('points/[0]')).toEqual(['Points', 'Item 1']);
    expect(storedCrumbs({ path: 'points/2', item: 2 })).toEqual(['Points', 'Item 3']);
    expect(storedCrumbs({ path: 'points/2' })).toEqual(['Points', '2']);
  });

  it('says what changed and where in one line', () => {
    expect(changeHeadline([])).toBe('No content changes');
    expect(changeHeadline([change('tools/body')])).toBe('Update Body in Tools');
    expect(changeHeadline([change('title', 'added')])).toBe('Add Title');
    expect(changeHeadline([change('tools/body'), change('tools/points')])).toBe(
      'Update 2 fields in Tools'
    );
    expect(changeHeadline([change('tools/body'), change('goals/owner', 'removed')])).toBe(
      'Change 2 fields in Tools and Goals'
    );
    expect(changeHeadline([change('a/x'), change('b/x'), change('c/x')])).toBe(
      'Update 3 fields in 3 places'
    );
    // Two objects with the same name are still two places.
    expect(changeHeadline([change('a/rules/x'), change('b/rules/x'), change('c/x')])).toContain(
      '3 places'
    );
  });

  it('compares list items by value and reports order separately', () => {
    expect(listChanges(['a', 'b'], ['a', 'b', 'c'])).toEqual({
      changes: [{ kind: 'added', value: 'c' }],
      unchanged: 2,
      reordered: false,
    });
    expect(listChanges(['a', 'b'], ['b', 'a'])).toEqual({
      changes: [],
      unchanged: 2,
      reordered: true,
    });
    expect(listChanges(['a', 'b'], ['a', 'z']).changes).toEqual([
      { kind: 'edited', before: 'b', after: 'z' },
    ]);
    expect(listChanges(['a', 'a'], ['a'])).toEqual({
      changes: [{ kind: 'removed', value: 'a' }],
      unchanged: 1,
      reordered: false,
    });
    expect(listChanges([1, '1'], ['1']).changes).toEqual([{ kind: 'removed', value: 1 }]);
  });
});
