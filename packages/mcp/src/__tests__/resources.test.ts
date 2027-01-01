import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mockApiClient = vi.hoisted(() => ({
  getCredentialContext: vi.fn(),
  getProject: vi.fn(),
  getCommit: vi.fn(),
  inspectTransition: vi.fn(),
  sourceThreads: { get: vi.fn() },
  workspaces: { get: vi.fn() },
}));
vi.mock('@t3x-dev/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@t3x-dev/api-client')>()),
  createClient: vi.fn(() => mockApiClient),
}));

import { createMcpServer } from '../server.js';

async function connectClientAndServer() {
  const { server } = createMcpServer({
    capabilities: ['read-only', 'workspace', 'sources', 'transitions'],
  });
  const client = new Client(
    { name: 't3x-mcp-test-client', version: '0.0.0' },
    { capabilities: {} }
  );
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  return { client, server };
}

afterEach(() => {
  vi.resetAllMocks();
});

describe('MCP resources', () => {
  it('advertises resources capability during initialization', async () => {
    const { client } = await connectClientAndServer();

    expect(client.getServerCapabilities()).toMatchObject({
      resources: {},
      tools: {},
    });

    await client.close();
  });

  it('lists the first batch of resource templates', async () => {
    const { client } = await connectClientAndServer();

    const result = await client.listResourceTemplates();

    expect(result.resourceTemplates).toEqual([
      expect.objectContaining({
        name: 'project',
        uriTemplate: 't3x://projects/{project_id}',
      }),
      expect.objectContaining({
        name: 'commit',
        uriTemplate: 't3x://projects/{project_id}/commits/{commit_digest}',
      }),
      expect.objectContaining({
        name: 'transition',
        uriTemplate: 't3x://projects/{project_id}/transitions/{transition_id}',
      }),
      expect.objectContaining({
        name: 'workspace',
        uriTemplate: 't3x://projects/{project_id}/workspaces/{workspace_id}',
      }),
      expect.objectContaining({
        name: 'source_thread',
        uriTemplate: 't3x://source-threads/{source_thread_id}',
      }),
      expect.objectContaining({
        name: 'conversation_compatibility',
        uriTemplate: 't3x://conversations/{conversation_id}',
      }),
    ]);

    await client.close();
  });

  it('uses the authenticated API boundary for resources in api backend mode', async () => {
    mockApiClient.sourceThreads.get.mockResolvedValueOnce({
      conversation_id: 'conv_api',
      project_id: 'proj_api',
      title: 'Authenticated source',
    });
    const { client } = await connectClientAndServer();

    const result = await client.readResource({ uri: 't3x://source-threads/conv_api' });

    expect(mockApiClient.sourceThreads.get).toHaveBeenCalledWith('conv_api');
    expect(JSON.parse(result.contents[0].text)).toEqual({
      kind: 'source_thread',
      conversation_id: 'conv_api',
      project_id: 'proj_api',
      title: 'Authenticated source',
    });

    await client.close();
  });

  it('reads a project-scoped Workspace resource through the authenticated API boundary', async () => {
    mockApiClient.workspaces.get.mockResolvedValueOnce({
      candidate_id: 'candidate_1',
      yops_draft_id: 'draft:1',
      workspace: { id: 'workspace_1', projectId: 'proj_1', revision: 5 },
    });
    const { client } = await connectClientAndServer();

    const result = await client.readResource({
      uri: 't3x://projects/proj_1/workspaces/workspace_1',
    });

    expect(mockApiClient.workspaces.get).toHaveBeenCalledWith('proj_1', 'workspace_1');
    expect(JSON.parse(result.contents[0].text)).toMatchObject({
      kind: 'workspace',
      candidate_id: 'candidate_1',
      workspace: { id: 'workspace_1', revision: 5 },
    });

    await client.close();
  });

  it('reads a project-scoped Transition resource through the authenticated API boundary', async () => {
    mockApiClient.inspectTransition.mockResolvedValueOnce({
      transition_id: 'trn_00000000000000000000000000000001',
      view: {
        transition_id: 'trn_00000000000000000000000000000001',
        project_id: 'proj_1',
        workspace_id: 'workspace_1',
        precondition: { ref_name: 'main' },
      },
    });
    const { client } = await connectClientAndServer();

    const result = await client.readResource({
      uri: 't3x://projects/proj_1/transitions/trn_00000000000000000000000000000001',
    });

    expect(mockApiClient.inspectTransition).toHaveBeenCalledWith(
      'proj_1',
      'trn_00000000000000000000000000000001'
    );
    expect(JSON.parse(result.contents[0].text)).toMatchObject({
      kind: 'transition',
      transition_id: 'trn_00000000000000000000000000000001',
      view: { project_id: 'proj_1', workspace_id: 'workspace_1' },
    });

    await client.close();
  });

  it('reads a project and a commit from a stable URI', async () => {
    mockApiClient.getProject.mockResolvedValue({ project_id: 'proj_1' });
    mockApiClient.getCommit.mockResolvedValue({ digest: 'sha256:a' });
    const { client } = await connectClientAndServer();
    const read = async (uri: string) =>
      JSON.parse(String(Reflect.get((await client.readResource({ uri })).contents[0], 'text')));

    expect(await read('t3x://projects/proj_1')).toEqual({ kind: 'project', project_id: 'proj_1' });
    expect(await read('t3x://projects/proj_1/commits/sha256:a')).toEqual({
      kind: 'commit',
      digest: 'sha256:a',
    });
    expect(mockApiClient.getCommit).toHaveBeenCalledWith('proj_1', 'sha256:a');

    await client.close();
  });
});
