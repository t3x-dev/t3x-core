import { setTimeout as delay } from 'node:timers/promises';
import type { APIRequestContext } from '@playwright/test';
import type { DemoTreeNode } from './open-source-demo-datasets';
import postgres from 'postgres';

export const API_ORIGIN = process.env.API_URL ?? 'http://localhost:8000';
export const API_BASE = `${API_ORIGIN}/api/v1`;

/**
 * Forget the requests counted so far in this run's own test database, as if the
 * one-minute window had passed. The API still counts and limits every request.
 */
async function startNewRequestWindow() {
  const url = process.env.T3X_E2E_DATABASE_URL;
  if (!url || !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) return false;
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`DELETE FROM rate_limit_buckets`;
  } finally {
    await sql.end();
  }
  return true;
}

export async function waitForRequestBudget(
  request: APIRequestContext,
  minimumRemaining: number | 'fresh',
  session?: string
) {
  async function readBudget() {
    const response = await request.get(API_BASE + '/auth/me/credential', {
      headers: session ? { Authorization: 'Bearer ' + session } : {},
    });
    if (![200, 401, 429].includes(response.status())) {
      throw new Error(`Request budget probe returned HTTP ${response.status()}`);
    }
    const headers = response.headers();
    const limit = Number(headers['x-ratelimit-limit']);
    const remaining = Number(headers['x-ratelimit-remaining']);
    const reset = Number(headers['x-ratelimit-reset']) * 1000;
    if (
      !Number.isSafeInteger(limit) ||
      limit <= 0 ||
      !Number.isSafeInteger(remaining) ||
      remaining < 0 ||
      remaining >= limit ||
      !Number.isSafeInteger(reset) ||
      reset <= 0
    ) {
      throw new Error('Request budget probe returned invalid rate-limit headers');
    }
    return { limit, remaining, reset };
  }

  const budget = await readBudget();
  // This probe itself uses one request in an otherwise fresh window.
  const requiredRemaining = minimumRemaining === 'fresh' ? budget.limit - 1 : minimumRemaining;
  if (budget.remaining >= requiredRemaining) return;
  if (await startNewRequestWindow()) {
    const next = await readBudget();
    // An open page may already have sent a request in the new window.
    if (next.remaining < (minimumRemaining === 'fresh' ? 1 : minimumRemaining)) {
      throw new Error('The request budget did not recover in a new window');
    }
    return;
  }
  const waitMs = budget.reset - Date.now();
  if (waitMs > 0) await delay(Math.min(61_000, waitMs + 150));
  if (minimumRemaining === 'fresh') {
    const next = await readBudget();
    if (next.reset <= budget.reset || next.remaining === 0) {
      throw new Error('The request budget did not recover in the next window');
    }
  }
}

interface ApiTreeNode {
  key: string;
  slots: DemoTreeNode['slots'];
  children: ApiTreeNode[];
}

/**
 * Create a test project via API
 */
export async function createTestProject(
  request: APIRequestContext,
  name?: string
): Promise<{ projectId: string; name: string }> {
  const projectName = name || `E2E Test ${Date.now()}`;
  const response = await request.post(`${API_BASE}/projects`, {
    // Hosted qualification can select a provisioned personal namespace without
    // bypassing its real account/capacity policy. Standalone behavior is unchanged.
    data: { name: projectName, ...(process.env.T3X_E2E_NAMESPACE ? { namespace: process.env.T3X_E2E_NAMESPACE } : {}) },
  });
  const data = await response.json();
  if (!data.success) throw new Error(`Failed to create project: ${data.error?.message}`);
  return { projectId: data.data.project_id, name: projectName };
}

/**
 * Create a conversation in a project
 */
export async function createTestConversation(
  request: APIRequestContext,
  projectId: string,
  title?: string
): Promise<string> {
  const response = await request.post(`${API_BASE}/conversations`, {
    data: { project_id: projectId, title: title || 'Test Conversation' },
  });
  const data = await response.json();
  if (!data.success) throw new Error(`Failed to create conversation: ${data.error?.message}`);
  return data.data.conversation_id;
}

/**
 * Create a turn in a conversation
 */
export async function createTestTurn(
  request: APIRequestContext,
  projectId: string,
  conversationId: string,
  role: 'user' | 'assistant' | 'system' | 'tool',
  content: string
): Promise<string> {
  const response = await request.post(`${API_BASE}/turns`, {
    data: { project_id: projectId, conversation_id: conversationId, role, content },
  });
  const data = await response.json();
  if (!data.success) throw new Error(`Failed to create turn: ${data.error?.message}`);
  return data.data.turn_hash;
}

/** Upload a small text material that can be used as accepted source evidence. */
export async function createTestMaterial(
  request: APIRequestContext,
  projectId: string,
  content = 'Reviewed source evidence for the test release.'
): Promise<{ materialId: string; contentHash: string }> {
  const response = await request.post(`${API_BASE}/projects/${projectId}/materials/document`, {
    multipart: {
      file: {
        name: 'release-evidence.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from(content),
      },
    },
  });
  const data = await response.json();
  if (!data.success) throw new Error(`Failed to create material: ${data.error?.message}`);
  return { materialId: data.data.id, contentHash: data.data.content_hash };
}

/**
 * Create a frame-based commit
 */
export async function createTestCommit(
  request: APIRequestContext,
  projectId: string,
  nodes: Array<{ id: string; text: string }>,
  options?: { branch?: string; message?: string; parents?: string[]; expectedHead?: string | null }
): Promise<string> {
  const branch = options?.branch || 'main';
  await ensureTestBranch(request, projectId, branch);
  const expectedHead =
    options && 'expectedHead' in options
      ? options.expectedHead
      : await getBranchHead(request, projectId, branch);
  const trees = nodes.map((s) => ({
    key: s.id,
    type: 'legacy_sentence',
    slots: { text: s.text },
    children: [],
  }));
  const response = await request.post(`${API_BASE}/commits`, {
    data: {
      project_id: projectId,
      content: { trees, relations: [] },
      author: { type: 'human', name: 'E2E Tester' },
      branch,
      message: options?.message || 'E2E test commit',
      parents: options?.parents,
      expected_head: expectedHead,
    },
  });
  const data = await response.json();
  if (!data.success) throw new Error(`Failed to create commit: ${data.error?.message}`);
  return data.data.commit.digest;
}

function normalizeDemoTree(tree: DemoTreeNode): ApiTreeNode {
  return {
    key: tree.key,
    slots: tree.slots,
    children: (tree.children ?? []).map(normalizeDemoTree),
  };
}

/**
 * Create a tree-primary commit for visual and merge regression data.
 */
export async function createTestCommitFromTrees(
  request: APIRequestContext,
  projectId: string,
  trees: DemoTreeNode[],
  options?: { branch?: string; message?: string; parents?: string[]; expectedHead?: string | null }
): Promise<string> {
  const branch = options?.branch || 'main';
  await ensureTestBranch(request, projectId, branch);
  const expectedHead =
    options && 'expectedHead' in options
      ? options.expectedHead
      : await getBranchHead(request, projectId, branch);
  const response = await request.post(`${API_BASE}/commits`, {
    data: {
      project_id: projectId,
      content: { trees: trees.map(normalizeDemoTree), relations: [] },
      author: { type: 'human', name: 'E2E Tester' },
      branch,
      message: options?.message || 'E2E tree commit',
      parents: options?.parents,
      expected_head: expectedHead,
    },
  });
  const data = await response.json();
  if (!data.success) throw new Error(`Failed to create tree commit: ${data.error?.message}`);
  return data.data.commit.digest;
}

async function getBranchHead(
  request: APIRequestContext,
  projectId: string,
  branchName: string
): Promise<string | null> {
  const branches = await listTestBranches(request, projectId);
  return branches.find((branch) => branch.name === branchName)?.head_commit_hash ?? null;
}

async function ensureTestBranch(
  request: APIRequestContext,
  projectId: string,
  branchName: string
): Promise<void> {
  if (branchName === 'main') return;
  const branches = await listTestBranches(request, projectId);
  if (branches.some((branch) => branch.name === branchName)) return;
  await createTestBranch(request, projectId, branchName, { parentBranch: 'main' });
}

/**
 * Create a pin
 */
export async function createTestPin(
  request: APIRequestContext,
  projectId: string,
  type: 'conversation' | 'conversation_turn',
  refId: string
): Promise<string> {
  const response = await request.post(`${API_BASE}/projects/${projectId}/pins`, {
    data: { type, ref_id: refId },
  });
  const data = await response.json();
  if (!data.success) throw new Error(`Failed to create pin: ${data.error?.message}`);
  return data.data.id;
}

/**
 * Delete a project (cleanup)
 */
export async function cleanupProject(request: APIRequestContext, projectId: string): Promise<void> {
  await request.delete(`${API_BASE}/projects/${projectId}`);
}

/**
 * Cleanup multiple projects
 */
export async function cleanupProjects(
  request: APIRequestContext,
  projectIds: string[]
): Promise<void> {
  await Promise.all(projectIds.map((id) => cleanupProject(request, id)));
}

/**
 * Create a deploy agent
 */
export async function createTestDeployAgent(
  request: APIRequestContext,
  id: string,
  name: string,
  endpoint: string,
  projectId: string
): Promise<string> {
  const response = await request.post(`${API_BASE}/deploy-agents`, {
    data: { id, name, endpoint, type: 'http', project_id: projectId },
  });
  const data = await response.json();
  if (!data.success) throw new Error(`Failed to create deploy agent: ${data.error?.message}`);
  return data.data.deploy_agent_id;
}

/**
 * Delete a deploy agent (cleanup)
 */
export async function cleanupDeployAgent(
  request: APIRequestContext,
  agentId: string
): Promise<void> {
  await request.delete(`${API_BASE}/deploy-agents/${agentId}`);
}

/**
 * Create a branch
 */
export async function createTestBranch(
  request: APIRequestContext,
  projectId: string,
  name: string,
  options?: { parentBranch?: string; description?: string; headCommitHash?: string }
): Promise<{ branchId: string; name: string }> {
  const response = await request.post(`${API_BASE}/branches`, {
    data: {
      project_id: projectId,
      name,
      head_commit_hash: options?.headCommitHash,
      parent_branch: options?.parentBranch,
      description: options?.description,
    },
  });
  const data = await response.json();
  if (!data.success) throw new Error(`Failed to create branch: ${data.error?.message}`);
  return { branchId: data.data.branch_id, name: data.data.name };
}

/**
 * List branches for a project
 */
export async function listTestBranches(
  request: APIRequestContext,
  projectId: string
): Promise<
  Array<{ branch_id: string; name: string; is_current: boolean; head_commit_hash: string | null }>
> {
  const response = await request.get(`${API_BASE}/branches?project_id=${projectId}`);
  const data = await response.json();
  if (!data.success) throw new Error(`Failed to list branches: ${data.error?.message}`);
  return data.data.branches;
}

/**
 * Switch to a branch
 */
export async function switchTestBranch(
  request: APIRequestContext,
  projectId: string,
  branchName: string
): Promise<{ branch_id: string; name: string; is_current: boolean }> {
  const response = await request.post(`${API_BASE}/branches/switch`, {
    data: { project_id: projectId, branch_name: branchName },
  });
  const data = await response.json();
  if (!data.success) throw new Error(`Failed to switch branch: ${data.error?.message}`);
  return data.data;
}

/**
 * Get current branch
 */
export async function getCurrentBranch(
  request: APIRequestContext,
  projectId: string
): Promise<{
  branch_id: string;
  name: string;
  is_current: boolean;
  head_commit_hash: string | null;
}> {
  const response = await request.get(`${API_BASE}/branches/current?project_id=${projectId}`);
  const data = await response.json();
  if (!data.success) throw new Error(`Failed to get current branch: ${data.error?.message}`);
  return data.data;
}

/**
 * Create a run via API
 */
export async function createTestRun(
  request: APIRequestContext,
  leafId: string,
  options?: { projectId?: string; model?: string; promptVersion?: string }
): Promise<string> {
  const response = await request.post(`${API_BASE}/runs`, {
    data: {
      project_id: options?.projectId,
      leaf: { id: leafId, type: 'eval' },
      metadata: {
        model: options?.model || 'test-model',
        prompt_version: options?.promptVersion || 'v1',
      },
    },
  });
  const data = await response.json();
  if (!data.success) throw new Error(`Failed to create run: ${data.error?.message}`);
  return data.data.run_id;
}
