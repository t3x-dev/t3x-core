/**
 * Branches CRUD API
 */

import { API_V1, ApiError, buildQueryString, fetchWithTimeout, handleResponse } from './core';
import type { Branch, BranchListData, BranchRulesUpdate } from './types';

export async function listBranches(projectId: string, offset?: number): Promise<BranchListData> {
  const query = buildQueryString({ project_id: projectId, offset });
  const res = await fetchWithTimeout(`${API_V1}/branches?${query}`);
  return handleResponse<BranchListData>(res);
}

export async function getCurrentBranch(projectId: string): Promise<Branch> {
  const query = buildQueryString({ project_id: projectId });
  const res = await fetchWithTimeout(`${API_V1}/branches/current?${query}`);
  return handleResponse<Branch>(res);
}

export async function createBranch(
  projectId: string,
  name: string,
  parentBranch?: string,
  description?: string,
  headCommitHash?: string,
  /** The API answers with a matching branch that was there before. A new one must be new. */
  mustBeNew = false
): Promise<Branch> {
  const res = await fetchWithTimeout(`${API_V1}/branches`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      project_id: projectId,
      name,
      head_commit_hash: headCommitHash,
      parent_branch: parentBranch, // Fixed: was 'from_branch', backend expects 'parent_branch'
      description,
    }),
  });
  if (mustBeNew && res.status === 200)
    throw new ApiError('BRANCH_EXISTS', `There is already a branch called “${name}”.`);
  return handleResponse<Branch>(res);
}

export async function updateBranchRules(
  projectId: string,
  branchName: string,
  rules: BranchRulesUpdate
): Promise<Branch> {
  const res = await fetchWithTimeout(`${API_V1}/branches/rules`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ project_id: projectId, branch_name: branchName, rules }),
  });
  return handleResponse<Branch>(res);
}

export async function switchBranch(
  projectId: string,
  name: string,
  create = false,
  fromBranch?: string
): Promise<Branch> {
  const res = await fetchWithTimeout(`${API_V1}/branches/switch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      project_id: projectId,
      branch_name: name,
      create_if_missing: create,
      parent_branch: fromBranch,
    }),
  });
  return handleResponse<Branch>(res);
}

/** Deletes the branch as the person saw it. Its commits stay. */
export async function deleteBranch(
  projectId: string,
  name: string,
  head: string | null,
  unmerged = false
): Promise<void> {
  const res = await fetchWithTimeout(`${API_V1}/branches`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ project_id: projectId, name, expected_head: head, unmerged }),
  });
  await handleResponse(res);
}
