import { afterEach, describe, expect, it, vi } from 'vitest';

// -- Mocks --

const mockDB = {
  transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback(mockDB),
};
const mockApiClient = {
  createProject: vi.fn(),
  createBranch: vi.fn(),
  createPin: vi.fn(),
};

vi.mock('../db.js', () => ({
  getDB: vi.fn(() => Promise.resolve(mockDB)),
}));

vi.mock('@t3x-dev/api-client', () => ({
  createClient: vi.fn(() => mockApiClient),
}));

// -- Mock data --

const MOCK_COMMIT_A = {
  hash: 'sha256:aaa',
  schema: 't3x/commit/v4',
  parents: [],
  content: {
    trees: [{ key: 'trip', type: 'node', slots: { budget: 5000 }, children: [] }],
    relations: [],
  },
  project_id: 'proj_test1',
  branch: 'feature',
};

const MOCK_COMMIT_B = {
  hash: 'sha256:bbb',
  schema: 't3x/commit/v4',
  parents: [],
  content: {
    trees: [{ key: 'trip', type: 'node', slots: { budget: 8000 }, children: [] }],
    relations: [],
  },
  project_id: 'proj_test1',
  branch: 'release',
};

const MOCK_PROJECT = {
  projectId: 'proj_new',
  name: 'New Project',
  createdAt: new Date('2026-01-01'),
  metadataJson: null,
  deletedAt: null,
  ownerId: null,
};

const MOCK_BRANCH = {
  branchId: 'branch_feat',
  projectId: 'proj_test1',
  name: 'feature-x',
  parentBranch: 'main',
  headCommitHash: null,
  description: null,
  isCurrent: 0,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const MOCK_PIN = {
  id: 'pin_new',
  project_id: 'proj_test1',
  type: 'conversation' as const,
  ref_id: 'conv_abc',
  pinned_at: '2026-01-01T00:00:00.000Z',
};

const MOCK_LEAF = {
  id: 'leaf_new',
  commit_hash: 'sha256:aaa',
  type: 'tweet',
  title: 'Trip Summary',
  constraints: [
    {
      id: 'cst_1',
      type: 'require',
      match_mode: 'exact',
      value: 'Tokyo',
    },
  ],
  config: { model: 'gpt-5.4' },
  output: null,
  assertions: [],
  project_id: 'proj_test1',
  created_at: '2026-01-01T00:00:00.000Z',
  created_by: null,
};

// -- Storage mock --

vi.mock('@t3x-dev/storage', () => ({
  getVerifiedTransitionCommitGraph: vi.fn((_db: unknown, projectId: string, hash: string) => {
    const commits: Record<string, unknown> = {
      'sha256:aaa': MOCK_COMMIT_A,
      'sha256:bbb': MOCK_COMMIT_B,
    };
    const commit = commits[hash] as typeof MOCK_COMMIT_A | undefined;
    if (!commit || commit.project_id !== projectId) return Promise.resolve(null);
    return Promise.resolve({
      recordedAt: '2026-04-13T00:00:00.000Z',
      state: { content: commit.content },
      commit: { schema: 't3x/commit/v2', parents: [] },
    });
  }),
  getLatestCommit: vi.fn((_db: unknown, projectId: string, branch: string) => {
    if (projectId === 'proj_test1' && branch === 'release') return Promise.resolve(MOCK_COMMIT_B);
    return Promise.resolve(null);
  }),
  getTransitionRefHead: vi.fn(() =>
    Promise.resolve({ format: 'transition_v2', head: 'sha256:bbb' })
  ),
  insertProject: vi.fn(() => Promise.resolve(MOCK_PROJECT)),
  insertBranch: vi.fn(() => Promise.resolve(MOCK_BRANCH)),
  createLeaf: vi.fn(() => Promise.resolve(MOCK_LEAF)),
  createPin: vi.fn(() => Promise.resolve(MOCK_PIN)),
  deletePin: vi.fn((_db: unknown, id: string) => Promise.resolve(id === 'pin_new')),
}));

// -- Core mock --

vi.mock('@t3x-dev/core', () => ({
  ALL_LEAF_TYPES: [
    'tweet',
    'linkedin',
    'reddit',
    'threads',
    'article',
    'email',
    'slack',
    'deploy_agent',
  ],
  diffCommits: vi.fn(() => ({
    identical: [],
    modified: [
      {
        path: 'trip',
        slotDiffs: [{ key: 'budget', type: 'changed', oldValue: 5000, newValue: 8000 }],
      },
    ],
    onlyInSource: [],
    onlyInTarget: [],
    relationsAdded: [],
    relationsRemoved: [],
  })),
  decodeRepositorySemanticState: vi.fn(
    (state: { content: typeof MOCK_COMMIT_A.content }) => state.content
  ),
  normalizeRuntimeProviderId: vi.fn((providerId: string | null | undefined) =>
    providerId === 'claude' ? 'anthropic' : providerId
  ),
  isGenerationRuntimeProviderId: vi.fn((providerId: string) =>
    ['openai', 'anthropic', 'gemini'].includes(providerId)
  ),
  runtimeProviderIdForPublic: vi.fn((providerId: string | null | undefined) =>
    providerId === 'claude' ? 'anthropic' : providerId
  ),
}));

// -- Import handlers after mocks --

import { adminHandler } from '../tools/advanced/admin.js';
import { diffHandler } from '../tools/advanced/diff.js';

const originalBackend = process.env.T3X_MCP_BACKEND;

afterEach(() => {
  vi.clearAllMocks();
  if (originalBackend === undefined) {
    delete process.env.T3X_MCP_BACKEND;
  } else {
    process.env.T3X_MCP_BACKEND = originalBackend;
  }
});

// ================================================================
// t3x_diff
// ================================================================

describe('t3x_diff handler', () => {
  it('rejects legacy source/target calls and requires base', async () => {
    const result = await diffHandler({
      source: 'sha256:aaa',
      target: 'sha256:bbb',
    });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('"base" is required');
  });

  it('returns error when base is missing', async () => {
    const result = await diffHandler({ target: 'sha256:bbb' });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('"base" is required');
  });

  it('returns error when target is missing', async () => {
    const result = await diffHandler({ base: 'sha256:aaa' });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('"target" is required');
  });

  it('returns error when base commit not found', async () => {
    const result = await diffHandler({
      base: 'sha256:missing',
      target: 'sha256:bbb',
      project_id: 'proj_test1',
    });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('Base commit not found');
  });

  it('returns error when target commit not found', async () => {
    const result = await diffHandler({
      base: 'sha256:aaa',
      target: 'sha256:missing',
      project_id: 'proj_test1',
    });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('Target commit not found');
  });

  it('returns structured diff on success', async () => {
    const result = await diffHandler({
      base: 'sha256:aaa',
      target: 'sha256:bbb',
      project_id: 'proj_test1',
    });
    expect(result.isError).toBeUndefined();
    const data = JSON.parse(result.content[0].text);
    expect(data.base).toBe('sha256:aaa');
    expect(data.target).toBe('sha256:bbb');
    expect(data.summary.modified).toBe(1);
    expect(data.diff.modified).toHaveLength(1);
    expect(data.diff.modified[0].path).toBe('trip');
  });
});

// ================================================================
// t3x_admin
// ================================================================

describe('t3x_admin handler', () => {
  // -- Validation --

  it('returns error when action is missing', async () => {
    const result = await adminHandler({});
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('Missing or invalid "action"');
  });

  // -- create_project --

  it('create_project: returns error when name missing', async () => {
    const result = await adminHandler({ action: 'create_project' });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('"name" is required');
  });

  it('create_project: creates project and returns id', async () => {
    const result = await adminHandler({ action: 'create_project', name: 'New Project' });
    expect(result.isError).toBeUndefined();
    const data = JSON.parse(result.content[0].text);
    expect(data.project_id).toBe('proj_new');
    expect(data.name).toBe('New Project');
  });

  it('create_project: uses api client when api backend is enabled', async () => {
    process.env.T3X_MCP_BACKEND = 'api';
    mockApiClient.createProject.mockResolvedValueOnce({
      project_id: 'proj_api1',
      name: 'API Project',
      created_at: '2026-04-23T00:00:00.000Z',
    });

    const { getDB } = await import('../db.js');
    const getDBMock = getDB as ReturnType<typeof vi.fn>;
    const beforeCalls = getDBMock.mock.calls.length;

    const result = await adminHandler({ action: 'create_project', name: 'API Project' });

    expect(result.isError).toBeUndefined();
    expect(mockApiClient.createProject).toHaveBeenCalledWith({ name: 'API Project' });
    expect(getDBMock.mock.calls.length).toBe(beforeCalls);
    expect(JSON.parse(result.content[0].text)).toEqual({
      project_id: 'proj_api1',
      name: 'API Project',
      created_at: '2026-04-23T00:00:00.000Z',
    });
  });

  // -- create_branch --

  it('create_branch: returns error when project_id missing', async () => {
    const result = await adminHandler({ action: 'create_branch', name: 'feat' });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('"project_id" is required');
  });

  it('create_branch: creates branch and returns id', async () => {
    const result = await adminHandler({
      action: 'create_branch',
      project_id: 'proj_test1',
      name: 'feature-x',
      parent_branch: 'main',
    });
    expect(result.isError).toBeUndefined();
    const data = JSON.parse(result.content[0].text);
    expect(data.branch_id).toBe('branch_feat');
    expect(data.name).toBe('feature-x');
    expect(data.parent_branch).toBe('main');
  });

  it('create_branch: forwards a pinned Commit and the parent ref to the API verbatim', async () => {
    process.env.T3X_MCP_BACKEND = 'api';
    const input = {
      project_id: 'proj_test1',
      name: 'historical-fork',
      parent_branch: 'main',
      head_commit_hash: 'sha256:historical',
      description: 'Start from a historical Commit',
    };
    const branch = { ...input, branch_id: 'branch_api' };
    mockApiClient.createBranch.mockResolvedValueOnce(branch);

    const result = await adminHandler({ action: 'create_branch', ...input });

    expect(mockApiClient.createBranch).toHaveBeenCalledWith(input);
    expect(JSON.parse(result.content[0].text)).toEqual(branch);
  });

  it('create_branch: rejects an exact head on the legacy local path before opening storage', async () => {
    const { getDB } = await import('../db.js');
    const result = await adminHandler({
      action: 'create_branch',
      project_id: 'proj_test1',
      name: 'historical-fork',
      head_commit_hash: 'sha256:historical',
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('T3X_MCP_BACKEND=api');
    expect(getDB).not.toHaveBeenCalled();
  });

  // -- create_pin --

  it('create_pin: returns error when type missing', async () => {
    const result = await adminHandler({
      action: 'create_pin',
      project_id: 'proj_test1',
      ref_id: 'conv_abc',
    });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('"type" is required');
  });

  it('create_pin: returns error for invalid type', async () => {
    const result = await adminHandler({
      action: 'create_pin',
      project_id: 'proj_test1',
      type: 'invalid',
      ref_id: 'conv_abc',
    });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('Invalid pin type');
  });

  it.each([
    'conversation',
    'conversation_turn',
    'import',
  ])('create_pin: forwards %s pins to the API', async (type) => {
    process.env.T3X_MCP_BACKEND = 'api';
    const input = { type, ref_id: 'ref_abc' };
    mockApiClient.createPin.mockResolvedValueOnce({ ...MOCK_PIN, ...input });

    const result = await adminHandler({ action: 'create_pin', project_id: 'proj_test1', ...input });

    expect(result.isError).toBeUndefined();
    expect(mockApiClient.createPin).toHaveBeenCalledWith('proj_test1', input);
  });

  it('create_pin: rejects retired leaf pins before calling the API', async () => {
    process.env.T3X_MCP_BACKEND = 'api';
    const result = await adminHandler({
      action: 'create_pin',
      project_id: 'proj_test1',
      type: 'leaf',
      ref_id: 'leaf_abc',
    });
    expect(result.isError).toBe(true);
    expect(mockApiClient.createPin).not.toHaveBeenCalled();
  });

  it('create_pin: creates pin and returns result', async () => {
    const result = await adminHandler({
      action: 'create_pin',
      project_id: 'proj_test1',
      type: 'conversation',
      ref_id: 'conv_abc',
    });
    expect(result.isError).toBeUndefined();
    const data = JSON.parse(result.content[0].text);
    expect(data.pin_id).toBe('pin_new');
    expect(data.type).toBe('conversation');
    expect(data.ref_id).toBe('conv_abc');
  });

  // -- delete_pin --

  it('delete_pin: returns error when pin_id missing', async () => {
    const result = await adminHandler({ action: 'delete_pin' });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('"pin_id" is required');
  });

  it('delete_pin: deletes pin successfully', async () => {
    const result = await adminHandler({ action: 'delete_pin', pin_id: 'pin_new' });
    expect(result.isError).toBeUndefined();
    const data = JSON.parse(result.content[0].text);
    expect(data.deleted).toBe(true);
  });

  it('delete_pin: returns error when pin not found', async () => {
    const result = await adminHandler({ action: 'delete_pin', pin_id: 'pin_missing' });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('not found or already deleted');
  });
});
