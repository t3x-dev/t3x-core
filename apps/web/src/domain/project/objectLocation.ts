import { getProjectIdRepoPath, repositoryBranchHref } from './repoPath';

export function numberedRepositoryObject(suffix: string) {
  const match = /^\/(commits|history|reviews)\/([1-9][0-9]{0,17})\/?$/.exec(suffix);
  if (!match) return null;
  const [, value, number] = match;
  const section = value as 'commits' | 'history' | 'reviews';
  return {
    section,
    number,
    kind: section === 'reviews' ? ('review' as const) : ('commit' as const),
  };
}

/** A file as it was called in one numbered Commit. Moves are followed when the link opens. */
export function permanentFile(suffix: string) {
  const match = /^\/files\/([1-9][0-9]{0,17})\/(.+?)\/?$/.exec(suffix);
  if (!match) return null;
  try {
    return { commit: match[1], path: match[2].split('/').map(decodeURIComponent).join('/') };
  } catch {
    return null;
  }
}

export function permanentFileHref(base: string, commitNumber: string, path: string) {
  return `${base}/files/${commitNumber}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

export function repositoryObjectHref(
  base: string,
  section: 'commits' | 'history' | 'reviews',
  number: string,
  search?: URLSearchParams
) {
  const params = new URLSearchParams(search);
  const branch = params.get('branch');
  if (section === 'history' && branch && branch !== 'all') {
    const listQuery = new URLSearchParams(params);
    listQuery.delete('commit');
    listQuery.delete('tab');
    params.set('returnTo', repositoryBranchHref(base, '/history', branch, listQuery));
  }
  params.delete('tab');
  params.delete('branch');
  if (section === 'reviews') {
    params.delete('reviewSnapshot');
    params.delete('workspace');
    params.delete('workspaceMode');
  } else {
    params.delete('commit');
  }
  return `${base}/${section}/${number}${params.size ? `?${params}` : ''}`;
}

export function historyCommitHref(
  historyHref: string,
  commit: { hash: string; address_number?: string }
) {
  const [path, query] = historyHref.split('?');
  const params = new URLSearchParams(query);
  if (commit.address_number && !path.startsWith('/project/')) {
    if (/\/branches\/[^/]+\/history$/.test(path)) params.set('returnTo', historyHref);
    return repositoryObjectHref(
      path.split('/').slice(0, 3).join('/'),
      'history',
      commit.address_number,
      params
    );
  }
  params.set('commit', commit.hash);
  return `${path}?${params}`;
}
export function commitStructureHref(
  repositoryPath: string | undefined,
  commit: { project_id: string; hash: string; branch: string | null; address_number?: string },
  preview = false
) {
  const query = new URLSearchParams({ view: 'structure' });
  if (preview) query.set('artifact', '1');
  if (repositoryPath && commit.address_number) {
    return repositoryObjectHref(repositoryPath, 'commits', commit.address_number, query);
  }
  query.set('commit', commit.hash);
  return repositoryBranchHref(
    repositoryPath ?? getProjectIdRepoPath(commit.project_id),
    '',
    commit.branch,
    query
  );
}

/** A share or return address carries no transient tools, filters, or access credentials. */
export function stateVersionHref(
  repositoryPath: string | undefined,
  commit: Parameters<typeof commitStructureHref>[1],
  view: 'overview' | 'structure' | 'code',
  field?: string
) {
  const url = new URL(commitStructureHref(repositoryPath, commit), 'https://t3x.local');
  url.searchParams.set('view', view);
  if (field && (view === 'structure' || view === 'code')) url.searchParams.set('field', field);
  return url.pathname + url.search;
}
