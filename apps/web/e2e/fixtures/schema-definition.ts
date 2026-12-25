import { randomUUID } from 'node:crypto';
import type { APIRequestContext, APIResponse, Response } from '@playwright/test';
import { API_BASE } from './api-helpers';
import { expect } from './test';

export async function data(response: APIResponse | Response) {
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()).data;
}

/** Start an empty draft bound to a real saved definition, without retaining Studio sources. */
export async function bindSchemaFixture(
  request: APIRequestContext,
  projectId: string,
  workspaceId: string,
  definition: Record<string, unknown>
) {
  const endpoint = `${API_BASE}/projects/${projectId}/workspaces/${workspaceId}`;
  const studio = `${API_BASE}/projects/${projectId}/schema-studio`;
  const saved = await data(await request.patch(endpoint, { data: { workspace: {
    id: workspaceId, projectId, title: 'Schema loop', targetBranch: 'main', status: 'draft',
    summary: '', updatedAt: new Date().toISOString(), baseCommitHash: null, sourceBundle: [],
    schemaBindings: [], schemaCandidate: { summary: '', fields: [] },
    schemaReview: { verdict: 'ready', summary: '', gaps: [] },
    yopsDraft: { id: 'schema-loop-draft', operations: [] }, outputTargets: [],
  } } }));
  await data(await request.post(`${endpoint}/authoring`, { data: {
    request_id: randomUUID(), expected_workspace_revision: saved.workspace.revision, expected_ref_head: null,
  } }));
  const source = await data(await request.post(`${studio}/candidates`, { data: { canonicalName: 't3x/prd-core', version: '1.1.0' } }));
  const candidateIds = [source.id];
  const base = await data(await request.post(`${studio}/preview`, { data: { candidateIds, workspaceId } }));
  const edit = await data(await request.put(`${studio}/edit-candidates/${workspaceId}`, { data: {
    workspaceId, candidateIds, ifRevision: 0, retryKey: randomUUID(), intent: 'Isolated empty-content fixture', origin: 'studio', localContribution: {},
    baseSchemaHash: base.schemaHash,
    schemaDefinition: { ...base.schema, relationTypes: {}, rules: [], ...definition },
  } }));
  const schemaEditCandidate = { candidateId: edit.candidate.candidateId, revision: edit.candidate.revision };
  const preview = await data(await request.post(`${studio}/preview`, { data: { candidateIds, workspaceId, schemaEditCandidate } }));
  const input = { target: { kind: 'studio', candidateIds, schemaEditCandidate, reviewHash: preview.reviewHash }, ifRevision: preview.workspace.revision, commands: [], confirmedChanges: [] };
  const checked = await data(await request.post(`${studio}/preparation/${workspaceId}/preview`, { data: input }));
  expect(checked.canPrepare).toBe(true);
  await data(await request.post(`${studio}/preparation/${workspaceId}`, { data: { ...input, previewHash: checked.previewHash, requestId: randomUUID() } }));
  return { endpoint, studio };
}
