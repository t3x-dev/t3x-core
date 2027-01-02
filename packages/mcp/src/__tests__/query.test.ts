import { afterEach, describe, expect, it, vi } from 'vitest';

const mockApiClient = vi.hoisted(() => ({
  getProject: vi.fn(),
  getCommit: vi.fn(),
  getPin: vi.fn(),
  listProjects: vi.fn(),
  listCommits: vi.fn(),
  listPins: vi.fn(),
  listBranches: vi.fn(),
  listPullRequestPage: vi.fn(),
  listIssues: vi.fn(),
  getIssue: vi.fn(),
  sourceThreads: { get: vi.fn(), list: vi.fn(), evidence: vi.fn() },
  workspaces: { get: vi.fn(), list: vi.fn(), authoring: { read: vi.fn() } },
}));
vi.mock('@t3x-dev/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@t3x-dev/api-client')>()),
  createClient: vi.fn(() => mockApiClient),
}));

import { queryHandler } from '../tools/core/query.js';

describe('t3x_query handler', () => {
  afterEach(() => {
    vi.resetAllMocks();
  });

  it('returns error when target is missing', async () => {
    const result = await queryHandler({});
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('Missing or invalid "target"');
  });

  it('returns error when target is invalid', async () => {
    const result = await queryHandler({ target: 'unicorns' });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('Missing or invalid "target"');
  });

  it('does not advertise the retired Agent Draft query surface', async () => {
    const result = await queryHandler({ target: 'agent_drafts', project_id: 'proj_test1' });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('Missing or invalid "target"');
  });

  it('lists pull requests in every state, open ones first', async () => {
    const page = { next_before: null, state_counts: { open: 0, merged: 1, closed: 0 } };
    mockApiClient.listPullRequestPage.mockResolvedValue({
      pull_requests: [
        {
          number: 1,
          title: 'Add Osaka',
          status: 'merged',
          source_branch: 'a',
          target_branch: 'main',
        },
      ],
      page,
    });
    const ask = (input: object) =>
      queryHandler({ target: 'pull_requests', project_id: 'proj_1', ...input });
    await ask({});
    expect(mockApiClient.listPullRequestPage).toHaveBeenLastCalledWith(
      'proj_1',
      expect.objectContaining({ status: 'active' })
    );
    const merged = await ask({ status: 'merged' });
    expect(mockApiClient.listPullRequestPage).toHaveBeenLastCalledWith(
      'proj_1',
      expect.objectContaining({ state: 'merged' })
    );
    expect(JSON.parse(merged.content[0].text)).toMatchObject({
      pull_requests: [{ number: 1, status: 'merged', branch: 'a', into: 'main' }],
      counts: page.state_counts,
    });
    expect((await ask({ status: 'all' })).isError).toBe(true);
  });

  it('lists issues and reads one by its number', async () => {
    mockApiClient.listIssues.mockResolvedValue({ issues: [] });
    mockApiClient.getIssue.mockResolvedValue({ number: 3 });
    await queryHandler({ target: 'issues', project_id: 'proj_1' });
    expect(mockApiClient.listIssues).toHaveBeenCalledWith(
      'proj_1',
      expect.objectContaining({ status: 'open' })
    );
    await queryHandler({ target: 'issue', project_id: 'proj_1', id: '3' });
    expect(mockApiClient.getIssue).toHaveBeenCalledWith('proj_1', 3);
    for (const wrong of [
      { target: 'issue', project_id: 'proj_1', id: '3x' },
      { target: 'issues', project_id: 'proj_1', status: 'merged' },
    ])
      expect((await queryHandler(wrong)).isError).toBe(true);
  });

  it('returns error when singular target lacks id', async () => {
    const result = await queryHandler({ target: 'project' });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('"id" is required');
  });

  it('returns error when plural target (non-projects) lacks project_id', async () => {
    const result = await queryHandler({ target: 'commits' });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('"project_id" is required');
  });

  it('uses the authenticated Source capability for api source-thread queries', async () => {
    mockApiClient.sourceThreads.get.mockResolvedValueOnce({
      conversation_id: 'conv_api1',
      project_id: 'proj_api1',
      title: 'API source',
    });

    const result = await queryHandler({ target: 'source_thread', id: 'conv_api1' });

    expect(result.isError).toBeUndefined();
    expect(mockApiClient.sourceThreads.get).toHaveBeenCalledWith('conv_api1');
  });

  it('reads source evidence only through the project-scoped API capability', async () => {
    mockApiClient.sourceThreads.evidence.mockResolvedValueOnce({
      availability: { mode: 'available', reasons: [] },
      source: { id: 'conv_api1', project_id: 'proj_api1' },
    });

    const result = await queryHandler({
      target: 'source_evidence',
      id: 'conv_api1',
      project_id: 'proj_api1',
      limit: 10,
      offset: 2,
    });

    expect(result.isError).toBeUndefined();
    expect(mockApiClient.sourceThreads.evidence).toHaveBeenCalledWith('proj_api1', 'conv_api1', {
      limit: 10,
      offset: 2,
    });
  });

  it('requires project scope before reading source evidence', async () => {
    const result = await queryHandler({ target: 'source_evidence', id: 'conv_api1' });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('"project_id" is required');
    expect(mockApiClient.sourceThreads.evidence).not.toHaveBeenCalled();
  });

  it('reads a project-scoped Workspace only through the authenticated API capability', async () => {
    mockApiClient.workspaces.get.mockResolvedValueOnce({
      candidate_id: 'candidate_1',
      workspace: { id: 'workspace_1', projectId: 'proj_api1', revision: 2 },
    });

    const result = await queryHandler({
      target: 'workspace',
      id: 'workspace_1',
      project_id: 'proj_api1',
    });

    expect(result.isError).toBeUndefined();
    expect(mockApiClient.workspaces.get).toHaveBeenCalledWith('proj_api1', 'workspace_1');
  });

  it('lists persisted Workspaces only through the authenticated API capability', async () => {
    mockApiClient.workspaces.list.mockResolvedValueOnce({
      workspaces: [{ id: 'workspace_1', projectId: 'proj_api1', revision: 2 }],
    });

    const result = await queryHandler({
      target: 'workspaces',
      project_id: 'proj_api1',
    });

    expect(result.isError).toBeUndefined();
    expect(mockApiClient.workspaces.list).toHaveBeenCalledWith('proj_api1');
    expect(JSON.parse(result.content[0].text)).toHaveLength(1);
  });

  it('reads one project, commit or pin, and a conversation by its older name', async () => {
    mockApiClient.getProject.mockResolvedValue({ project_id: 'p' });
    mockApiClient.getCommit.mockResolvedValue({ digest: 'sha256:a' });
    mockApiClient.getPin.mockResolvedValue({ id: 'pin_1' });
    mockApiClient.sourceThreads.get.mockResolvedValue({ conversation_id: 'conv_1' });
    const read = async (args: Record<string, unknown>) =>
      JSON.parse((await queryHandler(args)).content[0].text);
    expect(await read({ target: 'project', id: 'p' })).toEqual({ project_id: 'p' });
    expect(await read({ target: 'commit', id: 'sha256:a', project_id: 'p' })).toEqual({
      digest: 'sha256:a',
    });
    expect(mockApiClient.getCommit).toHaveBeenCalledWith('p', 'sha256:a');
    expect((await queryHandler({ target: 'commit', id: 'sha256:a' })).isError).toBe(true);
    expect(await read({ target: 'pin', id: 'pin_1' })).toEqual({ id: 'pin_1' });
    expect(await read({ target: 'conversation', id: 'conv_1' })).toEqual({
      conversation_id: 'conv_1',
    });
  });

  it('lists each kind without its envelope and passes the page on', async () => {
    const page = { limit: 5, offset: 10 };
    mockApiClient.listProjects.mockResolvedValue({ projects: [1] });
    mockApiClient.listCommits.mockResolvedValue({ commits: [2] });
    mockApiClient.listPins.mockResolvedValue([3]);
    mockApiClient.listBranches.mockResolvedValue({ branches: [4] });
    mockApiClient.sourceThreads.list.mockResolvedValue({ conversations: [5] });
    const list = async (target: string) =>
      JSON.parse((await queryHandler({ target, project_id: 'p', ...page })).content[0].text);
    expect(await list('projects')).toEqual([1]);
    expect(await list('commits')).toEqual([2]);
    expect(mockApiClient.listCommits).toHaveBeenCalledWith('p', page);
    expect(await list('pins')).toEqual([3]);
    expect(await list('branches')).toEqual([4]);
    expect(await list('source_threads')).toEqual([5]);
    expect(await list('conversations')).toEqual([5]);
  });
});

describe('authoring query', () => {
  it('reads an exact relation path and distinguishes null from a missing value', async () => {
    mockApiClient.workspaces.authoring.read.mockResolvedValue({
      current: { content: { relations: [{ 'key/part': null }] } },
      workspaceRevision: 5,
      compositionRevision: 2,
      basis: { refName: 'main', refHead: null, baseDigest: 'base' },
    });
    const current = { target: 'workspace_activity', project_id: 'proj_1', id: 'ws' };
    const read = await queryHandler({ ...current, path: '/content/relations/0/key~1part' });
    expect(JSON.parse(read.content[0].text)).toMatchObject({
      found: true,
      value: null,
      workspaceRevision: 5,
    });
    const absent = await queryHandler({ ...current, path: '/content/relations/0/other' });
    expect(JSON.parse(absent.content[0].text)).toMatchObject({ found: false });
    expect((await queryHandler({ ...current, path: '/content/~2' })).isError).toBe(true);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });
  it('preserves inspected historical action and pagination independently from the current revision', async () => {
    mockApiClient.workspaces.authoring.read.mockResolvedValue({
      compositionRevision: 20,
      selected: { actionId: 'old' },
      history: { nextBeforeSequence: 8 },
    });
    const result = await queryHandler({
      target: 'workspace_activity',
      project_id: 'proj_1',
      id: 'ws',
      action_id: 'old',
      node_id: 'node:x',
      before_sequence: 15,
      limit: 7,
    });
    expect(result.isError).toBeUndefined();
    expect(mockApiClient.workspaces.authoring.read).toHaveBeenCalledWith('proj_1', 'ws', {
      action_id: 'old',
      node_id: 'node:x',
      before_sequence: 15,
      limit: 7,
    });
  });
});
