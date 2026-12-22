import { expect, it } from 'vitest';
import {
  comparisonHref,
  historyLocation,
  stateReturnLabel,
} from '@/domain/project/historyLocation';
import { historyCommitHref } from '@/domain/project/objectLocation';

const base = '/team/repo';

it('unwraps only the branch list for this repository and preserves its actual caller', () => {
  const caller = base + '/branches/feature%2Fdocs/workspace-shell';
  const list =
    base +
    '/branches/feature%2Fdocs/history?' +
    new URLSearchParams({ q: 'notes', returnTo: caller });
  const selected = new URL(
    historyCommitHref(list, { hash: 'hash', address_number: '8' }),
    'https://t3x.local'
  );
  expect(historyLocation(base, selected.pathname, selected.search, true)).toEqual({
    branch: 'feature/docs',
    listPath: list.split('?')[0],
    caller,
    returnHref: caller,
    backLabel: 'Back to Workspace',
  });
  expect(stateReturnLabel(selected.pathname + selected.search)).toBe('Back to History');
});

it('keeps foreign list URLs out of the branch filter and falls back safely on an external return', () => {
  const foreign = '/other/repo/branches/secret/history';
  const route = (returnTo: string) =>
    historyLocation(base, base + '/history/4', new URLSearchParams({ returnTo }).toString(), true);
  expect(route(foreign)).toMatchObject({
    branch: 'all',
    listPath: base + '/history',
    backLabel: 'Back to previous page',
  });
  expect(route('//outside.example')).toMatchObject({
    returnHref: base + '?view=overview',
    backLabel: 'Back to State',
  });
  expect(route(base + '/branches/main/history?returnTo=%2F%2Foutside.example').returnHref).toBe(
    base + '?view=overview'
  );
});

it('pins both ends of a branch comparison and can return to an encoded branch', () => {
  const caller = base + '/branches/feature%2Fone/workspace-shell';
  const result = new URL(
    comparisonHref('p', base, 'base:a', 'head:b', caller, 'feature/one'),
    'https://t3x.local'
  );
  expect(result.pathname).toBe(base + '/branches/feature%2Fone/diff');
  expect(Object.fromEntries(result.searchParams)).toEqual({
    base: 'base:a',
    target: 'head:b',
    returnTo: caller,
  });
});
