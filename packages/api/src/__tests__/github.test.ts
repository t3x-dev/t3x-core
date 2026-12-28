import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { GitHubChange } from '@t3x-dev/api-client';
import {
  type AnyDB,
  getGitHubToken,
  globalSettings,
  insertConversation,
  insertProject,
  insertTurn,
} from '@t3x-dev/storage';
import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { setupTestDB, testData } from './setup';

let mockDB: AnyDB;
vi.mock('../lib/db', () => ({
  getDB: vi.fn(() => Promise.resolve(mockDB)),
  closeDB: vi.fn(() => Promise.resolve()),
}));

import { localDevelopmentRequestPrincipal } from '../lib/request-principal';
import { createGitHubTools } from '../lib/workspace-assistant/github-tools';
import { blockFromResult } from '../lib/workspace-assistant/presentation';
import { projectAccessMiddleware } from '../middleware/project-access';
import { githubRoutes } from '../routes/github.openapi';

const TOKEN = 'test-token-for-the-fake-server';
type Handler = (args: Record<string, unknown>) => unknown;

/** A real MCP server on this machine. It records calls, so tests see what GitHub would. */
const github = {
  calls: [] as { tool: string; args: Record<string, unknown>; allowed?: string }[],
  handlers: {} as Record<string, Handler>,
};
const toolNames = [
  'get_me',
  'issue_write',
  'add_issue_comment',
  'get_file_contents',
  'create_branch',
  'push_files',
  'create_pull_request',
];
const text = (value: string) => ({ content: [{ type: 'text', text: value }] });
const refuse = (value: string) => ({ ...text(value), isError: true });
const file = (value: string) => ({
  content: [
    { type: 'text', text: 'successfully downloaded text file (SHA: abc)' },
    { type: 'resource', resource: { uri: 'repo://file', text: value } },
  ],
});

function startGitHub(): Promise<Server> {
  const server = createServer(async (request, response) => {
    if (request.headers.authorization !== `Bearer ${TOKEN}`) {
      response.writeHead(401).end('bad token');
      return;
    }
    if (request.method !== 'POST') {
      response.writeHead(405).end();
      return;
    }
    const mcp = new McpServer({ name: 'fake-github', version: '1.0.0' });
    for (const tool of toolNames)
      mcp.registerTool(tool, { inputSchema: z.looseObject({}) }, async (args) => {
        const allowed = request.headers['x-mcp-tools'];
        github.calls.push({ tool, args, allowed: String(allowed) });
        const answer = github.handlers[tool]?.(args) ?? refuse('unexpected call');
        if (answer === 'hang up') {
          request.socket.destroy();
          return text('');
        }
        return answer as never;
      });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await mcp.connect(transport);
    await transport.handleRequest(request, response);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

describe('GitHub from Workspace chat', () => {
  let cleanup: () => Promise<void>;
  let server: Server;
  let signedIn = true;
  const app = new Hono<{ Variables: { requestPrincipal: unknown } }>();
  app.use('*', async (c, next) => {
    const person = localDevelopmentRequestPrincipal();
    c.set(
      'requestPrincipal',
      signedIn ? person : { ...person, actor: { kind: 'agent', id: 'agent:test' } }
    );
    await next();
  });
  app.use('/v1/projects/:projectId/*', projectAccessMiddleware);
  app.route('/', githubRoutes);

  beforeAll(async () => {
    const setup = await setupTestDB();
    mockDB = setup.db;
    cleanup = setup.cleanup;
    server = await startGitHub();
    vi.stubEnv('T3X_GITHUB_MCP_URL', `http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
    vi.stubEnv('T3X_CREDENTIAL_ENCRYPTION_KEY', Buffer.alloc(32, 7).toString('base64'));
    vi.stubEnv('AUTH_DISABLED', 'true');
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    server.closeAllConnections();
    server.close();
    await cleanup();
  });
  beforeEach(async () => {
    signedIn = true;
    github.calls = [];
    github.handlers = { get_me: () => text(JSON.stringify({ login: 'octo' })) };
    await mockDB.delete(globalSettings);
  });

  const request = async (method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      ...(body
        ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
        : {}),
    });
    // biome-ignore lint/suspicious/noExplicitAny: compact API contract assertions
    return { status: response.status, body: (await response.json()) as any };
  };
  const connect = () => request('PUT', '/v1/auth/me/github', { token: TOKEN });

  async function saveCard(change: GitHubChange, role: 'assistant' | 'user' = 'assistant') {
    const project = await insertProject(mockDB, testData.project());
    const conversation = await insertConversation(mockDB, {
      projectId: project.projectId,
      title: 'Chat',
    });
    const turn = await insertTurn(mockDB, {
      projectId: project.projectId,
      conversationId: conversation.conversationId,
      role,
      content: 'Ready to send.',
      rings: {
        workspace_assistant: {
          richMessage: {
            version: 1,
            projectId: project.projectId,
            workspaceId: 'ws',
            workspaceRevision: 1,
            compositionRevision: 1,
            contentEpoch: 'epoch',
            baseDigest: 'base',
            refHead: null,
            block: { kind: 'github', change },
          },
        },
      },
    });
    return `/v1/projects/${project.projectId}/github-changes/${encodeURIComponent(turn.turnHash)}`;
  }

  // biome-ignore lint/suspicious/noExplicitAny: a tool turn needs only these parts
  const tools = (ownerId?: string): any =>
    createGitHubTools(
      mockDB,
      {
        capability: (name: string, description: string, schema: z.ZodType, execute: Handler) => ({
          definition: { name, description, input_schema: {} },
          execute: async (input: unknown) => execute(schema.parse(input) as never),
        }),
        prepared: { input: { richMessages: true } },
      } as never,
      { ownerId }
    );

  const issue: GitHubChange = {
    type: 'issue',
    owner: 'octo',
    repo: 'app',
    title: 'Timeout is too short',
    body: 'It fails on slow networks.',
  };
  const pull: GitHubChange = {
    type: 'pull_request',
    owner: 'octo',
    repo: 'app',
    title: 'Raise the timeout',
    body: '',
    base: 'main',
    head: 'timeout',
    files: [
      { type: 'replace', path: 'config.ts', find: 'timeout = 30', replace: 'timeout = 60' },
      { type: 'create', path: 'NOTES.md', content: 'Raised.' },
    ],
  };
  const repository = (args: Record<string, unknown>) =>
    args.path === 'config.ts'
      ? file('// $& first\nconst timeout = 30;\n')
      : refuse('failed to get file: 404 Not Found');

  describe('connection', () => {
    it('checks the token, stores it encrypted and never returns it', async () => {
      const saved = await connect();
      expect(saved).toMatchObject({ status: 200, body: { data: { login: 'octo' } } });
      const read = await request('GET', '/v1/auth/me/github');
      expect(read.body.data).toMatchObject({ connected: true, login: 'octo' });
      expect(JSON.stringify([saved, read])).not.toContain(TOKEN);
      expect(JSON.stringify(await mockDB.select().from(globalSettings))).not.toContain(TOKEN);
      expect(await getGitHubToken(mockDB, 'local')).toBe(TOKEN);

      await request('DELETE', '/v1/auth/me/github');
      expect(await getGitHubToken(mockDB, 'local')).toBeNull();
    });

    it('saves nothing when GitHub does not accept the token', async () => {
      const { status, body } = await request('PUT', '/v1/auth/me/github', { token: 'wrong' });
      expect(status).toBe(400);
      expect(body.error.message).toContain('did not accept');
      expect(await mockDB.select().from(globalSettings)).toEqual([]);
    });

    it('keeps working after the encryption key is rotated', async () => {
      await connect();
      const before = await mockDB.select().from(globalSettings);
      const previous = process.env.T3X_CREDENTIAL_ENCRYPTION_KEY as string;
      vi.stubEnv('T3X_CREDENTIAL_ENCRYPTION_KEY', Buffer.alloc(32, 8).toString('base64'));
      vi.stubEnv('T3X_CREDENTIAL_ENCRYPTION_PREVIOUS_KEYS', previous);
      try {
        expect(await getGitHubToken(mockDB, 'local')).toBe(TOKEN);
        expect(await mockDB.select().from(globalSettings)).not.toEqual(before);
        vi.stubEnv('T3X_CREDENTIAL_ENCRYPTION_PREVIOUS_KEYS', '');
        expect(await getGitHubToken(mockDB, 'local')).toBe(TOKEN);
      } finally {
        vi.stubEnv('T3X_CREDENTIAL_ENCRYPTION_KEY', previous);
        vi.stubEnv('T3X_CREDENTIAL_ENCRYPTION_PREVIOUS_KEYS', '');
      }
    });

    it('is not available to agents', async () => {
      await connect();
      signedIn = false;
      expect((await request('GET', '/v1/auth/me/github')).status).toBe(401);
      expect((await request('POST', await saveCard(issue))).status).toBe(401);
      expect(tools(undefined).prepareGitHubChange).toBeUndefined();
    });
  });

  describe('chat tools', () => {
    it('asks for a key only when a change needs one', async () => {
      const result = await tools('local').prepareGitHubChange.execute({
        message: 'Ready.',
        change: issue,
      });
      expect(result).toMatchObject({
        status: 'unavailable',
        message: expect.stringContaining('Settings'),
      });
    });

    it('prepares a card without writing, and checks file edits first', async () => {
      await connect();
      github.handlers.get_file_contents = repository;
      const prepare = (change: GitHubChange) =>
        tools('local').prepareGitHubChange.execute({ message: 'Ready.', change });
      const ready = await prepare(pull);
      expect(blockFromResult('prepareGitHubChange', 'op', ready)).toEqual({
        kind: 'github',
        change: pull,
      });
      expect(new Set(github.calls.map((call) => call.tool))).toEqual(
        new Set(['get_me', 'get_file_contents'])
      );
      const wrong = await prepare({
        ...pull,
        files: [{ type: 'replace', path: 'config.ts', find: 'absent', replace: 'x' }],
      });
      expect(wrong).toMatchObject({ status: 'unavailable' });
      expect(blockFromResult('prepareGitHubChange', 'op', wrong)).toBeUndefined();
    });
  });

  describe('sending a prepared change', () => {
    it('sends the saved card once, even when pressed twice at the same time', async () => {
      await connect();
      const path = await saveCard(issue);
      const url = 'https://github.com/octo/app/issues/9';
      github.handlers.issue_write = () => text(JSON.stringify({ id: '1', url }));
      expect((await request('GET', path)).body.data.state).toBe('ready');
      await Promise.all([
        request('POST', path, { title: 'Something else' }),
        request('POST', path),
      ]);
      expect((await request('POST', path)).body.data).toMatchObject({ state: 'done', url });
      expect(github.calls.filter((call) => call.tool === 'issue_write')).toEqual([
        expect.objectContaining({
          args: {
            method: 'create',
            owner: 'octo',
            repo: 'app',
            title: issue.title,
            body: issue.body,
          },
        }),
      ]);
    });

    it('edits files on a new branch and continues after the last confirmed step', async () => {
      await connect();
      const path = await saveCard(pull);
      github.handlers.get_file_contents = repository;
      github.handlers.create_branch = () => text('{}');
      github.handlers.push_files = () => text('{}');
      github.handlers.create_pull_request = () => refuse('Validation failed');
      expect((await request('POST', path)).body.data).toMatchObject({
        state: 'failed',
        message: expect.stringContaining('Validation failed'),
      });
      const url = 'https://github.com/octo/app/pull/3';
      github.handlers.create_pull_request = () => text(JSON.stringify({ url }));
      expect((await request('POST', path)).body.data).toMatchObject({ state: 'done', url });

      const calls = (tool: string) => github.calls.filter((call) => call.tool === tool);
      expect(calls('create_branch')).toHaveLength(1);
      expect(calls('push_files')).toHaveLength(1);
      expect(calls('push_files')[0].args).toMatchObject({
        branch: 'timeout',
        files: [
          { path: 'config.ts', content: '// $& first\nconst timeout = 60;\n' },
          { path: 'NOTES.md', content: 'Raised.' },
        ],
      });
    });

    it('writes nothing when a file changed after the card was prepared', async () => {
      await connect();
      const path = await saveCard(pull);
      github.handlers.get_file_contents = (args) =>
        args.path === 'config.ts' ? file('const timeout = 45;') : repository(args);
      expect((await request('POST', path)).body.data.state).toBe('failed');
      expect(github.calls.some((call) => call.tool === 'create_branch')).toBe(false);
    });

    it('never repeats a write that GitHub did not confirm', async () => {
      await connect();
      const path = await saveCard(issue);
      github.handlers.issue_write = () => 'hang up';
      expect((await request('POST', path)).body.data.state).toBe('unknown');
      expect((await request('POST', path)).body.data.state).toBe('unknown');
      expect(github.calls.filter((call) => call.tool === 'issue_write')).toHaveLength(1);
    });

    it('only runs a card saved by the assistant in this project', async () => {
      await connect();
      expect((await request('POST', await saveCard(issue, 'user'))).status).toBe(404);
      const path = await saveCard(issue);
      const other = await insertProject(mockDB, testData.project());
      const moved = path.replace(/projects\/[^/]+/, `projects/${other.projectId}`);
      expect((await request('POST', moved)).status).toBe(404);
      expect(github.calls.some((call) => call.tool === 'issue_write')).toBe(false);
    });
  });
});
