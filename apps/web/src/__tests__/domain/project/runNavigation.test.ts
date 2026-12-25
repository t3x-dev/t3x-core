import { describe, expect, it } from 'vitest';
import { stateReturnLabel } from '@/domain/project/historyLocation';
import {
  checkedStateFields,
  checkedStateHash,
  prReportHref,
  runLocations,
  runReturnLabel,
} from '@/domain/project/runNavigation';

const base = '/owner/repo';
const list = base + '/checks';
const report = list + '/schema-4';
const read = (url: string) => new URL(url, 'https://t3x.local');
it('returns from a single Run check to the Checks tab on the precise PR', () => {
  expect(runReturnLabel(base, base + '/pull-requests?pr=17&prTab=checks')).toBe(
    'Back to PR #17 checks'
  );
  expect(runReturnLabel('/project/p', '/project/p?tab=pull-requests&pr=17&prTab=checks')).toBe(
    'Back to PR #17 checks'
  );
  expect(runReturnLabel(base, base + '/pull-requests?pr=1x&prTab=checks')).not.toContain('#1');
  expect(runReturnLabel(base, base + '/pull-requests?pr=1&pr=2&prTab=checks')).not.toContain('#1');
});
const version = {
  project_id: 'p',
  branch: 'main',
  hash: 'abc',
  address_number: '12',
  content: {
    trees: [
      {
        key: 'settings',
        slots: { title: 'recorded', flag: false, 'nested.a': 'one', nested: { a: 'two' } },
        children: [],
      },
    ],
  },
};
describe('Run navigation', () => {
  it('keeps the source, filtered list, check, severity and log position on the way back', () => {
    const state = base + '/commits/12?view=structure&field=a';
    const { listHref } = runLocations(
      base,
      'p',
      list,
      new URLSearchParams({
        returnTo: state,
        commit: 'abc',
        kind: 'schema',
        cursor: 'hidden',
        q: 'message',
      })
    );
    const { reportHref } = runLocations(
      base,
      'p',
      report,
      new URLSearchParams({
        returnTo: listHref,
        panel: 'logs',
        severity: 'gap',
        check: 'schema',
        log: 'step:2',
        logLevel: 'error',
        line: '42',
        unrelated: 'hidden',
      })
    );
    const params = read(reportHref).searchParams;
    expect(params.get('returnTo')).toBe(listHref);
    expect(params.get('line')).toBe('42');
    expect(params.get('logLevel')).toBe('error');
    expect(params.get('severity')).toBe('gap');
    expect(read(listHref).searchParams.get('q')).toBe('message');
    expect(read(listHref).searchParams.get('returnTo')).toBe(state);
    expect(reportHref).not.toContain('hidden');
    expect(stateReturnLabel(reportHref)).toBe('Back to Run');
    expect(runReturnLabel(base, state)).toBe('Back to State at #12');
    expect(runReturnLabel(base, listHref)).toBe('Back to runs');
    const caller = base + '/workspaces?reviewSnapshot=saved';
    const record = {
      kind: 'review' as const,
      id: 'review:saved',
      created_at: '',
      payload: { snapshot_id: 'saved' },
      address: 'review-7',
    };
    expect(runReturnLabel(base, caller, record)).toBe('Back to Review #7');
    expect(runReturnLabel(base, caller + '-other', record)).toBe('Back to review');
    expect(runReturnLabel(base, base + '/reviews/14')).toBe('Back to Review #14');
  });
  it('drops circular, external and other-repository navigation', () => {
    for (const source of [
      report,
      '//outside',
      '/owner/other/checks',
      '/owner/repo/../other/checks',
    ]) {
      const { listHref, reportHref } = runLocations(
        base,
        'p',
        report,
        new URLSearchParams({ returnTo: source })
      );
      expect(listHref).toBe(list);
      expect(reportHref).toBe(report);
    }
    const nested = runLocations(
      base,
      'p',
      list,
      new URLSearchParams({ returnTo: base + '/history?returnTo=loop' })
    );
    expect(nested.listHref).not.toContain('loop');
    expect(prReportHref(base, 7, 'a', list + '/pr-7?check=lint')).toBe(list + '/pr-7?check=lint');
    expect(prReportHref(base, 7, 'a', list + '/pr-77')).toBeUndefined();
    expect(prReportHref(base, 7, 'a', report)).toBeUndefined();
    expect(prReportHref(base, 7, 'a', list + '/pull-request%3Aa')).toBe(list + '/pull-request%3Aa');
  });
  it('only locates a unique stored field on the checked version', () => {
    const locate = checkedStateFields(version, 'p', 'abc', base)!;
    const href = read(locate('settings/flag', report)!);
    expect(href.pathname).toBe(base + '/commits/12');
    expect(href.searchParams.get('view')).toBe('structure');
    expect(href.searchParams.get('field')).toBe('settings/flag');
    expect(href.searchParams.get('returnTo')).toBe(report);
    for (const path of ['settings/missing', 'settings/nested/a', 'settings.title', 'title', ''])
      expect(locate(path, report)).toBeUndefined();
    expect(checkedStateFields(version, 'p', 'stale', base)).toBeUndefined();
    expect(checkedStateFields(version, 'other', 'abc', base)).toBeUndefined();
  });
  it('does not resolve draft, review result or PR paths against an unrelated commit', () => {
    const record = {
      id: 'schema:1',
      created_at: '',
      payload: { project_id: 'p', commit_hash: 'abc' },
    };
    for (const kind of ['validation', 'review', 'pull-request'] as const)
      expect(checkedStateHash({ ...record, kind }, 'p')).toBeUndefined();
    expect(checkedStateHash({ ...record, kind: 'schema' }, 'other')).toBeUndefined();
    expect(checkedStateHash({ ...record, kind: 'schema' }, 'p')).toBe('abc');
  });
});
