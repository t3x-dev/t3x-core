import { describe, expect, it, vi } from 'vitest';

// Mock the DB module so tools don't try to connect to a real database
vi.mock('../db.js', () => ({
  getDB: vi.fn(() => Promise.resolve({})),
  closeDB: vi.fn(() => Promise.resolve()),
}));

// Mock @t3x-dev/storage to avoid real DB calls during import
vi.mock('@t3x-dev/storage', () => ({
  findProjects: vi.fn(),
  findProjectById: vi.fn(),
  findDraftById: vi.fn(),
  listDraftsByProject: vi.fn(),
  findAgentDraftById: vi.fn(),
  findAgentDraftsByProject: vi.fn(),
  findBranchesByProject: vi.fn(),
  findConversationById: vi.fn(),
  findConversationsByProject: vi.fn(),
  findLeafById: vi.fn(),
  findLeavesByProject: vi.fn(),
  findLeavesByCommit: vi.fn(),
  findPinById: vi.fn(),
  findPinsByProject: vi.fn(),
  findTurnsByConversation: vi.fn(),
  getVerifiedTransitionCommitGraph: vi.fn(),
  listCommitHistory: vi.fn(),
  insertProject: vi.fn(),
  insertBranch: vi.fn(),
  insertConversation: vi.fn(),
  insertTurn: vi.fn(),
  insertDraft: vi.fn(),
  updateDraft: vi.fn(),
  commitDraft: vi.fn(),
  createCommit: vi.fn(),
  createLeaf: vi.fn(),
  createPin: vi.fn(),
  deletePin: vi.fn(),
  updateLeaf: vi.fn(),
  updateLeafOutput: vi.fn(),
}));

// Stub Core operations the compatibility tools could invoke.
vi.mock('@t3x-dev/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@t3x-dev/core')>()),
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
  diffCommits: vi.fn(),
  GateRunner: vi.fn(),
  createDefaultProviderRegistry: vi.fn(() => ({
    tryWithFallback: vi.fn(),
  })),
  extractAndApply: vi.fn(),
  DEFAULT_STYLE: {},
  normalizeRuntimeProviderId: vi.fn((providerId: string | null | undefined) =>
    providerId === 'claude' ? 'anthropic' : providerId
  ),
  isGenerationRuntimeProviderId: vi.fn((providerId: string) =>
    ['openai', 'anthropic', 'gemini'].includes(providerId)
  ),
  runtimeProviderIdForPublic: vi.fn((providerId: string | null | undefined) =>
    providerId === 'claude' ? 'anthropic' : providerId
  ),
  collectLessonsFromAssertions: vi.fn(() => []),
  generateLeafOutput: vi.fn(),
}));

import { createMcpServer, type McpServerOptions, type McpToolset } from '../server.js';

type CallToolHandler = (request: {
  method: 'tools/call';
  jsonrpc: '2.0';
  id: number;
  params: { name: string; arguments?: Record<string, unknown> };
}) => Promise<{ content: Array<{ text: string }>; isError?: boolean }>;

function getCallToolHandler(toolsets: McpToolset[]) {
  const { server } = createMcpServer({ toolsets });
  const handler = (
    server as unknown as { _requestHandlers: Map<string, CallToolHandler> }
  )._requestHandlers.get('tools/call');

  expect(handler).toBeDefined();
  return handler as CallToolHandler;
}

describe('createMcpServer', () => {
  it('returns a server instance and tools array', () => {
    const { server, tools } = createMcpServer({ toolsets: ['core'] });

    expect(server).toBeDefined();
    expect(tools).toBeDefined();
    expect(Array.isArray(tools)).toBe(true);
  });

  it('core toolset provides exactly 7 tools', () => {
    const { tools } = createMcpServer({ toolsets: ['core'] });

    expect(tools).toHaveLength(7);
  });

  it('core toolset includes the correct tool names', () => {
    const { tools } = createMcpServer({ toolsets: ['core'] });
    const names = tools.map((t) => t.name);

    expect(names).toContain('t3x_query');
    expect(names).toContain('t3x_resolve_repository');
    expect(names).toContain('t3x_committed_state');
    expect(names).toContain('t3x_commit');
    expect(names).toContain('t3x_edit');
    expect(names).toContain('t3x_extract');
    expect(names).not.toContain('t3x_generate');
  });

  it('core toolset does not include advanced tools', () => {
    const { tools } = createMcpServer({ toolsets: ['core'] });
    const names = tools.map((t) => t.name);

    expect(names).not.toContain('t3x_diff');
    expect(names).not.toContain('t3x_merge');
    expect(names).not.toContain('t3x_admin');
  });

  it('tells an app to propose only when it can write a Draft and prepare its Review', () => {
    vi.stubEnv('T3X_MCP_BACKEND', 'api');
    const inspect = (capabilities: McpServerOptions['capabilities']) => {
      const { server, tools } = createMcpServer({ capabilities });
      return {
        tool: tools.some(({ name }) => name === 't3x_propose_change'),
        told: String(Reflect.get(server, '_instructions')).includes('t3x_propose_change'),
      };
    };
    expect(inspect(['workspace:write', 'transitions:prepare'])).toEqual({ tool: true, told: true });
    for (const partial of [['workspace:write'], ['transitions:prepare'], ['read-only']] as const)
      expect(inspect([...partial])).toEqual({ tool: false, told: false });
    vi.unstubAllEnvs();
  });

  it('core + advanced toolsets provide exactly 9 tools', () => {
    const { tools } = createMcpServer({ toolsets: ['core', 'advanced'] });

    expect(tools).toHaveLength(9);
  });

  it('core + advanced toolsets include all tool names', () => {
    const { tools } = createMcpServer({ toolsets: ['core', 'advanced'] });
    const names = tools.map((t) => t.name);

    expect(names).toContain('t3x_query');
    expect(names).toContain('t3x_commit');
    expect(names).toContain('t3x_edit');
    expect(names).toContain('t3x_extract');
    expect(names).not.toContain('t3x_generate');
    expect(names).toContain('t3x_diff');
    expect(names).not.toContain('t3x_merge');
    expect(names).toContain('t3x_admin');
    expect(names).not.toContain('t3x_create_leaf');
  });

  it('advanced-only toolset provides exactly 2 tools', () => {
    const { tools } = createMcpServer({ toolsets: ['advanced'] });

    expect(tools).toHaveLength(2);
    const names = tools.map((t) => t.name);
    expect(names).toContain('t3x_diff');
    expect(names).not.toContain('t3x_merge');
    expect(names).toContain('t3x_admin');
  });

  it('transition-only toolset provides exactly eight opt-in lifecycle tools', () => {
    const { tools } = createMcpServer({ toolsets: ['transition'] });

    expect(tools.map((tool) => tool.name)).toEqual([
      'propose_transition',
      'inspect_transition',
      'verify_transition',
      'attach_statement',
      'decide_transition',
      'commit_transition',
      't3x_draft_review',
      't3x_commit_result',
    ]);
  });

  it('keeps opt-in Transition tools out of core and advanced', () => {
    const { tools } = createMcpServer({ toolsets: ['core', 'advanced'] });
    const names = tools.map((tool) => tool.name);

    expect(tools).toHaveLength(9);
    expect(names).not.toContain('propose_transition');
    expect(names).not.toContain('inspect_transition');
    expect(names).not.toContain('verify_transition');
    expect(names).not.toContain('attach_statement');
    expect(names).not.toContain('decide_transition');
    expect(names).not.toContain('commit_transition');
    expect(names).not.toContain('t3x_draft_review');
  });

  it('composes all toolsets without duplicate registrations', () => {
    const { tools } = createMcpServer({ toolsets: ['core', 'advanced', 'transition'] });

    expect(tools).toHaveLength(17);
    expect(new Set(tools.map((tool) => tool.name)).size).toBe(17);
  });

  it('duplicate toolsets do not produce duplicate tools', () => {
    const { tools } = createMcpServer({ toolsets: ['core', 'core', 'advanced'] });

    expect(tools).toHaveLength(9);
    const names = tools.map((t) => t.name);
    const uniqueNames = new Set(names);
    expect(uniqueNames.size).toBe(9);
  });

  it('every tool has a name, description, and inputSchema', () => {
    const { tools } = createMcpServer({ toolsets: ['core', 'advanced'] });

    for (const tool of tools) {
      expect(tool.name).toBeTruthy();
      expect(tool.description).toBeTruthy();
      expect(tool.inputSchema).toBeDefined();
      expect(tool.inputSchema.type).toBe('object');
    }
  });

  it('empty toolsets array produces zero tools', () => {
    const { tools } = createMcpServer({ toolsets: [] });

    expect(tools).toHaveLength(0);
  });

  it('routes tool calls through the server call handler', async () => {
    const callTool = getCallToolHandler(['core', 'advanced']);

    const result = await callTool({
      method: 'tools/call',
      jsonrpc: '2.0',
      id: 1,
      params: {
        name: 't3x_diff',
        arguments: { source: 'sha256:aaa', target: 'sha256:bbb' },
      },
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('"base" is required');
  });

  it('returns unknown tool errors from the server call handler', async () => {
    const callTool = getCallToolHandler(['core']);

    await expect(
      callTool({
        method: 'tools/call',
        jsonrpc: '2.0',
        id: 3,
        params: {
          name: 't3x_create_leaf',
          arguments: { commit_hash: 'sha256:commit1' },
        },
      })
    ).rejects.toMatchObject({ code: -32602, message: expect.stringContaining('Unknown tool') });
  });

  it('formats nested database errors instead of returning an empty message', async () => {
    const { getDB } = await import('../db.js');
    const getDBMock = getDB as ReturnType<typeof vi.fn>;
    getDBMock.mockRejectedValueOnce(
      new AggregateError([new Error('connect EPERM 127.0.0.1:5445')], '')
    );

    const callTool = getCallToolHandler(['core']);
    const result = await callTool({
      method: 'tools/call',
      jsonrpc: '2.0',
      id: 4,
      params: {
        name: 't3x_query',
        arguments: {
          target: 'projects',
        },
      },
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('connect EPERM 127.0.0.1:5445');
    expect(result.content[0].text).not.toBe('Error: ');
    expect(result.content[0].text).not.toBe('Error: undefined');
  });
});
