import { expect, type APIRequestContext } from '@playwright/test';
import { API_BASE, cleanupProject, createTestMaterial, createTestProject } from './api-helpers';

export const WORKSPACE_PRD = {
  title: 'Post-commit workspace smoke',
  summary: {
    problem: 'Users need to continue working after a commit.',
    audience: 'Product teams',
    outcome: 'A fresh iteration keeps the committed baseline.',
  },
  requirements: {
    continue_after_commit: {
      title: 'Continue after commit',
      priority: 'must',
      acceptance: ['Users can continue from the committed baseline.'],
    },
  },
};

export interface RenewedWorkspaceFixture {
  commitHash: string;
  material: { materialId: string; contentHash: string };
  projectId: string;
  repoPath: string;
  workspaceId: string;
}

function repoSlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

/** Commits a whole PRD on one branch, in the format that a project with a schema keeps. */
export async function commitPrd(
  request: APIRequestContext,
  {
    projectId,
    branch,
    base,
    material,
    prd,
    reason,
  }: {
    projectId: string;
    branch: string;
    base: string | null;
    material: { materialId: string; contentHash: string };
    prd: typeof WORKSPACE_PRD;
    reason: string;
  }
): Promise<string> {
  const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const workspaceId = `workspace_branch:${branch}`;
  const endpoint = `${API_BASE}/projects/${projectId}/workspaces/${encodeURIComponent(workspaceId)}`;
  let currentResponse = await request.get(endpoint);
  if (currentResponse.status() === 404) {
    const created = await request.patch(endpoint, {
      data: {
        workspace: {
          id: workspaceId,
          projectId,
          title: `Workspace of ${branch}`,
          targetBranch: branch,
          status: 'draft',
          summary: '',
          updatedAt: new Date().toISOString(),
          baseCommitHash: base,
          sourceBundle: [
            {
              id: `material:${material.materialId}`,
              type: 'document',
              title: 'release-evidence.txt',
              materialId: material.materialId,
              contentHash: material.contentHash,
            },
          ],
          schemaBindings: [
            {
              canonicalName: 't3x/prd',
              mode: 'pinned',
              schemaName: 'PRD Schema',
              version: 'v2',
            },
          ],
          schemaCandidate: { summary: '', fields: [] },
          schemaReview: { verdict: 'ready', summary: '', gaps: [] },
          yopsDraft: { id: `draft:${workspaceId}`, operations: [] },
          outputTargets: [],
        },
      },
    });
    expect(created.ok(), await created.text()).toBe(true);
    currentResponse = await request.get(endpoint);
  }
  expect(currentResponse.ok(), await currentResponse.text()).toBe(true);
  const current = (await currentResponse.json()).data.workspace;
  // A branch made from a commit already has its draft.
  let initialized = await request.get(`${endpoint}/authoring`);
  if (!initialized.ok())
    initialized = await request.post(`${endpoint}/authoring`, {
      data: {
        request_id: `initialize-${token}`,
        expected_workspace_revision: current.revision,
        expected_ref_head: base,
      },
    });
  expect(initialized.ok(), await initialized.text()).toBe(true);
  const initializedData = (await initialized.json()).data;
  const action = await request.post(`${endpoint}/authoring/actions`, {
    data: {
      request_id: `action-${token}`,
      expected_workspace_revision: initializedData.workspaceRevision,
      expected_revision: initializedData.compositionRevision,
      expected_ref_head: base,
      operations: [{ set: { path: 'prd', value: prd } }],
      reason,
    },
  });
  expect(action.ok(), await action.text()).toBe(true);
  const actionData = (await action.json()).data;
  const review = await request.post(`${endpoint}/authoring/reviews`, {
    data: {
      request_id: `review-${token}`,
      expected_workspace_revision: actionData.workspaceRevision,
      expected_revision: actionData.compositionRevision,
      expected_ref_head: base,
    },
  });
  expect(review.ok(), await review.text()).toBe(true);
  const reviewed = (await review.json()).data;
  const decision = await request.post(
    `${API_BASE}/projects/${projectId}/transitions/${reviewed.view.transition_id}/decisions`,
    {
      data: {
        request_id: `decision-${token}`,
        outcome: 'accepted',
        precondition: reviewed.view.precondition,
      },
    }
  );
  expect(decision.ok(), await decision.text()).toBe(true);
  const decisionData = (await decision.json()).data;
  const committed = await request.post(
    `${API_BASE}/projects/${projectId}/transitions/${reviewed.view.transition_id}/commits`,
    {
      data: {
        request_id: `commit-${token}`,
        decision_digest: decisionData.decision_digest,
        expected_head: reviewed.view.precondition.ref_head,
      },
    }
  );
  expect(committed.ok(), await committed.text()).toBe(true);
  return (await committed.json()).data.commit_digest as string;
}

export async function createRenewedWorkspaceFixture(
  request: APIRequestContext,
  scenario: string,
  namespace = 't3x-dev'
): Promise<RenewedWorkspaceFixture> {
  const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const projectName = `Post commit ${scenario} ${token}`;
  const { projectId } = await createTestProject(request, projectName);
  const material = await createTestMaterial(
    request,
    projectId,
    'Product teams need to continue working from the committed PRD baseline.'
  );
  const workspaceId = 'workspace_branch:main';
  try {
    const commitHash = await commitPrd(request, {
      projectId,
      branch: 'main',
      base: null,
      material,
      prd: WORKSPACE_PRD,
      reason: `Prepare the ${scenario} post-commit baseline.`,
    });
    return {
      commitHash,
      material,
      projectId,
      repoPath: `/${namespace}/${repoSlug(projectName)}`,
      workspaceId,
    };
  } catch (error) {
    await cleanupProject(request, projectId).catch(() => {});
    throw error;
  }
}

export async function readWorkspace(request: APIRequestContext, fixture: RenewedWorkspaceFixture) {
  const response = await request.get(
    `${API_BASE}/projects/${fixture.projectId}/workspaces/${encodeURIComponent(fixture.workspaceId)}`
  );
  expect(response.status()).toBe(200);
  return (await response.json()).data.workspace;
}

export interface WorkspaceChange {
  projectId: string;
  workspaceId: string;
  expectedHead: string;
  path: string;
  value: unknown;
}

export async function saveWorkspaceChange(request: APIRequestContext, input: WorkspaceChange) {
  const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const endpoint = `${API_BASE}/projects/${input.projectId}/workspaces/${encodeURIComponent(input.workspaceId)}`;
  const currentResponse = await request.get(endpoint);
  expect(currentResponse.ok(), await currentResponse.text()).toBe(true);
  const current = (await currentResponse.json()).data.workspace;
  const action = await request.post(`${endpoint}/authoring/actions`, {
    data: {
      request_id: `action-${token}`,
      expected_workspace_revision: current.revision,
      expected_revision: current.authoringLedger.compositionRevision,
      expected_ref_head: input.expectedHead,
      operations: [{ set: { path: input.path, value: input.value } }],
      reason: 'Verify continuation from an exact committed version.',
    },
  });
  expect(action.ok(), await action.text()).toBe(true);
  const actionData = (await action.json()).data;
  return { token, endpoint, actionData };
}

export async function prepareWorkspaceChange(request: APIRequestContext, input: WorkspaceChange) {
  const { token, endpoint, actionData } = await saveWorkspaceChange(request, input);
  const review = await request.post(`${endpoint}/authoring/reviews`, {
    data: {
      request_id: `review-${token}`,
      expected_workspace_revision: actionData.workspaceRevision,
      expected_revision: actionData.compositionRevision,
      expected_ref_head: input.expectedHead,
    },
  });
  expect(review.ok(), await review.text()).toBe(true);
  return (await review.json()).data.view;
}
