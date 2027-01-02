import { afterEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ getCredentialContext: vi.fn(), listProjects: vi.fn() }));
vi.mock('@t3x-dev/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@t3x-dev/api-client')>()),
  createClient: vi.fn(() => api),
}));

import { parseMcpCapabilities } from '../business-capabilities.js';
import { createMcpServer, type McpServerOptions } from '../server.js';

type CallToolHandler = (request: {
  method: 'tools/call';
  jsonrpc: '2.0';
  id: number;
  params: { name: string; arguments?: Record<string, unknown> };
}) => Promise<{ content: Array<{ text: string }>; isError?: boolean }>;

function call(
  capabilities: McpServerOptions['capabilities'],
  name: string,
  args: Record<string, unknown> = {}
) {
  const { server } = createMcpServer({ capabilities });
  const handlers = (server as unknown as { _requestHandlers: Map<string, CallToolHandler> })
    ._requestHandlers;
  const handler = handlers.get('tools/call') as CallToolHandler;
  return handler({
    method: 'tools/call',
    jsonrpc: '2.0',
    id: 1,
    params: { name, arguments: args },
  });
}

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});

describe('createMcpServer', () => {
  it('offers each tool once, with a description and an input schema', () => {
    const { tools } = createMcpServer({
      capabilities: parseMcpCapabilities(
        'read-only,workspace,workspace:write,sources,sources:write,schemas,transitions,transitions:prepare,transitions:verify,decision:accept,commit'
      ),
    });
    const names = tools.map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual(expect.arrayContaining(['t3x_query', 't3x_read', 't3x_issue']));
    for (const tool of tools) {
      expect(tool.description).toBeTruthy();
      expect(tool.inputSchema.type).toBe('object');
    }
  });

  it('tells an app to propose only when it can write a Draft and prepare its Review', () => {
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
  });

  it('shows one way to make a change, and still answers the single steps', async () => {
    const steps = 'read-only,transitions,transitions:prepare,decision:accept,commit';
    const shown = (value: string) =>
      createMcpServer({ capabilities: parseMcpCapabilities(value) }).tools;
    const names = (value: string) => shown(value).map(({ name }) => name);
    const whole = `${steps},workspace:write`;
    expect(names(whole)).toContain('t3x_propose_change');
    for (const step of [
      'propose_transition',
      't3x_draft_review',
      'commit_transition',
      't3x_diff',
    ]) {
      expect(names(whole)).not.toContain(step);
      // Without the one way, the steps are all there is.
      expect(names(steps)).toContain(step);
    }
    const edit = shown(whole).find(({ name }) => name === 't3x_edit');
    expect(edit?.inputSchema.properties.mode).toMatchObject({
      enum: expect.not.arrayContaining(['draft', 'proposal']),
    });
    await expect(
      call(parseMcpCapabilities(whole), 't3x_draft_review', { action: 'read' })
    ).resolves.toBeTruthy();
  });

  it('refuses a tool or an action that is not enabled', async () => {
    await expect(call(['read-only'], 't3x_commit')).rejects.toMatchObject({
      code: -32602,
      message: expect.stringContaining('Unknown tool'),
    });
    const action = await call(['read-only'], 't3x_query', { target: 'workspaces' });
    expect(action.isError).toBe(true);
    expect(action.content[0].text).toContain('ACTION_UNAVAILABLE');
  });

  it('checks a key before each call, and lets the API decide when there is none', async () => {
    vi.stubEnv('T3X_CONFIG_PATH', '/dev/null');
    vi.stubEnv('T3X_API_KEY', '');
    api.listProjects.mockResolvedValue({ projects: [] });
    expect((await call(['read-only'], 't3x_query', { target: 'projects' })).isError).toBe(
      undefined
    );
    expect(api.getCredentialContext).not.toHaveBeenCalled();

    vi.stubEnv('T3X_API_KEY', 'fixture');
    await call(['read-only'], 't3x_query', { target: 'projects' });
    expect(api.getCredentialContext).toHaveBeenCalledOnce();
  });

  it('does not show the words of an unexpected error', async () => {
    api.listProjects.mockRejectedValue(new Error('connect EPERM 127.0.0.1:5445'));
    const result = await call(['read-only'], 't3x_query', { target: 'projects' });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('INTERNAL_ERROR');
    expect(result.content[0].text).not.toContain('5445');
  });
});
