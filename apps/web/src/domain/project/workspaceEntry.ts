import { branchWorkspaceId } from '@/domain/workspaces/navigation';
import { workspaceShellLocation } from './repoPath';

/** Workspace opens the signed-in user's own draft of a branch unless the address names another one. */
export function isBranchDraft(
  workspaceId: string,
  branch: string | undefined,
  userId: string | null
) {
  return !!branch && workspaceId === branchWorkspaceId(branch, userId);
}

export function draftReviewHref(base: string, branch: string) {
  return workspaceShellLocation(base, branch, new URLSearchParams({ tool: 'review' }));
}

/** The address of one exact draft, so that a link never opens another draft instead. */
export function draftHref(
  base: string,
  branch: string,
  workspaceId: string,
  userId: string | null,
  tool?: 'review'
) {
  const query = new URLSearchParams(tool && { tool });
  if (!isBranchDraft(workspaceId, branch, userId)) query.set('draft', workspaceId);
  return workspaceShellLocation(base, branch, query);
}

export type StateEntry = {
  intent: 'propose' | 'share';
  commit: string;
  view: 'overview' | 'structure' | 'code';
  field?: string;
};

export function stateWorkspaceHref(
  base: string,
  branch: string,
  entry?: StateEntry,
  resume?: 'history' | 'schema'
) {
  if (!entry) return workspaceShellLocation(base, branch);
  const query = new URLSearchParams({
    tool: entry.intent,
    fromCommit: entry.commit,
    fromView: entry.view,
  });
  if (entry.view !== 'overview' && entry.field) query.set('field', entry.field);
  if (resume && entry.intent === 'propose' && query.has('field')) query.set('resume', resume);
  return workspaceShellLocation(base, branch, query);
}

// Only a committed address travels to the Shell. Resolve a private draft in
// the current session. Do not accept a return URL or a workspace ID here.
export function parseStateEntry(
  params: Pick<URLSearchParams, 'get' | 'getAll'>
): StateEntry | 'invalid' | undefined {
  const intent = params.get('tool');
  if (intent !== 'propose' && intent !== 'share') return;
  const commit = params.get('fromCommit');
  const view = params.get('fromView');
  const field = params.get('field');
  if (
    !commit ||
    !/^[a-zA-Z0-9][a-zA-Z0-9:_-]*$/.test(commit) ||
    (view !== 'overview' && view !== 'structure' && view !== 'code') ||
    ['tool', 'fromCommit', 'fromView', 'field'].some((key) => params.getAll(key).length > 1) ||
    (field !== null && (!field || view === 'overview'))
  )
    return 'invalid';
  return { intent, commit, view, field: field ?? undefined };
}
