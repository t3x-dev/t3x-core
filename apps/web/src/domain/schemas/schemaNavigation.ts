import { exploreListHref, safeExploreReturn } from '@/domain/project/exploreLocation';
import { numberedRepositoryObject } from '@/domain/project/objectLocation';
import {
  getCanonicalRepositoryPath,
  repositoryBranchHref,
  repositoryBranchRoute,
} from '@/domain/project/repoPath';
import { workspaceReviewHref } from '@/domain/workspaces/reviewNavigation';
import { safeInternalReturnTo } from '@/utils/navigationReturn';

const readingKeys = [
  'schemaCommit',
  'schemaRevision',
  'schemaHash',
  'schemaTab',
  'schemaField',
  'definitionField',
  'ruleField',
] as const;

export function schemaBrowseHref(
  projectId: string,
  workspace?: string,
  branch?: string,
  reading?: Pick<URLSearchParams, 'get'>,
  editor?: { section: string; field?: string; rule?: string }
) {
  const params = new URLSearchParams({ type: 'schemas', studioTarget: projectId });
  if (branch) params.set('branch', branch);
  if (workspace) params.set('workspace', workspace);
  if (reading) {
    params.set('schemaMode', 'read');
    for (const key of readingKeys) {
      const value = reading.get(key);
      if (value) params.set(key, value);
    }
  }
  if (editor && !reading) {
    if (editor.section !== 'Structure') params.set('schemaTab', editor.section.toLowerCase());
    if (editor.field) params.set('definitionField', editor.field);
    if (editor.rule) params.set('ruleField', editor.rule);
  }
  return exploreListHref('browse', params);
}

/** Only copy definition coordinates. The destination comes from the verified project. */
export function libraryReturnParams(params: URLSearchParams) {
  const next = new URLSearchParams();
  if (params.get('schemaMode') === 'read') {
    next.set('schemaMode', 'read');
    for (const key of readingKeys) {
      const value = params.get(key);
      if (value) next.set(key, value);
    }
  } else {
    next.set('schemaMode', 'edit');
    for (const key of ['schemaTab', 'definitionField', 'ruleField']) {
      const value = params.get(key);
      if (value) next.set(key, value);
    }
  }
  const workspace = params.get('workspace');
  if (workspace) next.set('workspace', workspace);
  return next;
}

/** A source return keeps its exact release/filter, but uses the current adoption target. */
export function schemaSourceHref(
  returnTo: string | null,
  projectId: string,
  workspace?: string,
  branch?: string
) {
  const safe = safeExploreReturn(returnTo);
  if (!safe) return undefined;
  const target = new URL(safe, 'http://local');
  const params = target.searchParams;
  params.set('studioTarget', projectId);
  for (const [key, value] of [
    ['workspace', workspace],
    ['branch', branch],
  ] as const) {
    if (value) params.set(key, value);
    else params.delete(key);
  }
  return `${target.pathname}?${params}${target.hash}`;
}

export function schemaWorkspaceHref(
  pathname: string,
  query: string,
  workspace: { id?: string; targetBranch: string },
  switching = false
) {
  const params = new URLSearchParams(query);
  params.delete('schemaView');
  if (workspace.id) params.set('workspace', workspace.id);
  else params.delete('workspace');
  params.set('branch', workspace.targetBranch);
  if (switching) {
    params.delete('candidate');
    params.delete('importSource');
    params.delete('mode');
    for (const key of [
      'definitionField',
      'schemaField',
      'ruleField',
      'readCommit',
      'readRevision',
      'readHash',
    ])
      params.delete(key);
  }
  const base = getCanonicalRepositoryPath(pathname);
  return base
    ? repositoryBranchHref(base, '/schemas', workspace.targetBranch, params)
    : `${pathname}?${params}`;
}

/** All Schema review entry points use the shared Workspace workbench. */
export function schemaReviewHref(
  projectId: string,
  workspaceId: string,
  snapshotId?: string,
  branch?: string,
  repositoryPath?: string
) {
  return workspaceReviewHref(projectId, workspaceId, { snapshotId, branch, repositoryPath });
}

/** A State return opens the original commit; it never changes the Schema editing target. */
export function schemaStateReturn(returnTo: string | null, repository: string) {
  const safe = safeInternalReturnTo(returnTo, '');
  if (!safe) return undefined;
  const { pathname, searchParams } = new URL(safe, 'https://t3x.local');
  if (pathname !== repository && !pathname.startsWith(repository + '/')) return undefined;
  if (!['overview', 'structure', 'code'].includes(searchParams.get('view') ?? '')) return undefined;
  if ([...searchParams.keys()].some((key) => !['commit', 'branch', 'view', 'field'].includes(key)))
    return undefined;
  const suffix = pathname.slice(repository.length);
  const numbered = numberedRepositoryObject(suffix);
  if (numbered?.section === 'commits') return searchParams.has('commit') ? undefined : safe;
  if (!suffix || repositoryBranchRoute(suffix)?.suffix === '') {
    return searchParams.get('commit')?.trim() ? safe : undefined;
  }
  return undefined;
}
