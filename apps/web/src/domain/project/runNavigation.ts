import type { ApiCommit } from '@/types/api';
import { withReturnTo } from '@/utils/navigationReturn';
import { type CheckRecord, checksReturnTo } from './checks';
import { comparisonReturnLabel } from './historyLocation';
import { stateVersionHref } from './objectLocation';
import { indexStatePointValues } from './stateViewModel';

const listKeys = ['workspace', 'pr', 'commit', 'kind', 'q', 'result'];
const reportKeys = ['check', 'panel', 'severity', 'finding', 'step', 'log', 'logLevel', 'line'];

function projectQuery(params: URLSearchParams, keys: string[]) {
  const next = new URLSearchParams();
  for (const [key, value] of params) if (keys.includes(key)) next.set(key, value);
  return next;
}

function address(path: string, query: URLSearchParams) {
  return path + (query.size ? '?' + query : '');
}

/** Carry at most one source and one list through a report. Do not copy a cursor or arbitrary URL data. */
export function runLocations(
  base: string,
  projectId: string,
  pathname: string,
  params: URLSearchParams
) {
  const source = checksReturnTo(params.get('returnTo'), projectId, pathname);
  const listPath = base + '/checks';
  const list = projectQuery(params, listKeys);
  const detail = projectQuery(params, reportKeys);
  if (source) {
    const previous = new URL(source, 'https://t3x.local');
    if (previous.pathname === listPath) {
      const filters = projectQuery(previous.searchParams, listKeys);
      const origin = checksReturnTo(previous.searchParams.get('returnTo'), projectId, pathname);
      if (origin && !isRunPath(new URL(origin, 'https://t3x.local').pathname, base))
        filters.set('returnTo', withoutCaller(origin));
      if (filters.size) detail.set('returnTo', address(listPath, filters));
    } else if (!isRunPath(previous.pathname, base)) {
      list.set('returnTo', withoutCaller(source));
    }
  }
  return { source, listHref: address(listPath, list), reportHref: address(pathname, detail) };
}

function withoutCaller(source: string) {
  const url = new URL(source, 'https://t3x.local');
  url.searchParams.delete('returnTo');
  return url.pathname + url.search + url.hash;
}
function isRunPath(pathname: string, base: string) {
  return pathname === base + '/checks' || pathname.startsWith(base + '/checks/');
}

export function prChecksNumber(base: string, href: string | null) {
  if (!href) return;
  const { pathname, searchParams } = new URL(href, 'https://t3x.local');
  if (
    (pathname === base + '/pull-requests' ||
      (pathname === base && searchParams.get('tab') === 'pull-requests')) &&
    searchParams.getAll('pr').length === 1 &&
    searchParams.getAll('prTab').length === 1 &&
    searchParams.get('prTab') === 'checks' &&
    Number.isSafeInteger(Number(searchParams.get('pr'))) &&
    /^[1-9]\d*$/.test(searchParams.get('pr') ?? '')
  ) {
    return Number(searchParams.get('pr'));
  }
}

export function runReturnLabel(base: string, href: string, record?: CheckRecord) {
  const { pathname, searchParams } = new URL(href, 'https://t3x.local');
  if (pathname === base + '/checks') return 'Back to runs';
  const pr = prChecksNumber(base, href);
  if (pr) return 'Back to PR #' + pr + ' checks';
  const state = pathname.match(/\/commits\/(\d+)\/?$/);
  if (state) return `Back to State at #${state[1]}`;
  const review = pathname.match(/\/reviews\/(\d+)\/?$/);
  if (review) return `Back to Review #${review[1]}`;
  const legacy = searchParams.get('reviewSnapshot');
  if (legacy && /\/workspaces\/?$/.test(pathname)) {
    const number =
      record?.kind === 'review' &&
      record.payload.snapshot_id === legacy &&
      /^review-([1-9]\d*)$/.exec(record.address ?? '');
    return number ? `Back to Review #${number[1]}` : 'Back to review';
  }
  return comparisonReturnLabel(base, href);
}

export function prReportHref(base: string, number: number, id: string, source?: string | null) {
  if (!source || !source.startsWith(base + '/checks/')) return;
  const url = new URL(source, 'https://t3x.local');
  const expected = [`pr-${number}`, `pull-request:${id}`];
  if (!expected.some((value) => url.pathname === `${base}/checks/${encodeURIComponent(value)}`))
    return;
  return source;
}

// A decision's resulting commit is not the input of that review. Workspace and PR
// checks also do not establish that an arbitrary field came from either head.
export function checkedStateHash(record: CheckRecord, projectId: string) {
  const { project_id, commit_hash } = record.payload;
  if (project_id !== undefined && project_id !== projectId) return;
  if (record.kind === 'schema' && typeof commit_hash === 'string' && commit_hash)
    return commit_hash;
}

export function checkedStateFields(
  commit: Pick<ApiCommit, 'project_id' | 'hash' | 'branch' | 'content' | 'address_number'>,
  projectId: string,
  hash: string,
  base?: string
) {
  if (commit.project_id !== projectId || commit.hash !== hash) return;
  const fields = indexStatePointValues(commit.content);
  return (path: string, back: string) => {
    // State marks duplicate paths as ambiguous. Never substitute a parent, suffix or nearby value.
    if (!path || !fields.get(path)) return;
    return withReturnTo(stateVersionHref(base, commit, 'structure', path), back);
  };
}
