import type { AddressInfo } from 'node:net';
import { serve } from '@hono/node-server';
import type { RequestPrincipal } from '@t3x-dev/application';
import type { AnyDB } from '@t3x-dev/storage';
import {
  createApiKey,
  createSession,
  createUser,
  insertConversation,
  insertProject,
} from '@t3x-dev/storage';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { createTestRateLimitStore, setupTestDB } from './setup';

let testDb: AnyDB;

vi.mock('../lib/db', () => ({
  getDB: vi.fn(() => Promise.resolve(testDb)),
  closeDB: vi.fn(() => Promise.resolve()),
}));

import { createApp } from '../app';
import { verifyBearerToken } from '../middleware/auth';
import { pinoLogger } from '../middleware/logger';

const ownerKeyValue = 't3xk_ws_owner_0123456789abcdef';
const otherKeyValue = 't3xk_ws_other_0123456789abcdef';
const agentKeyValue = 't3xk_ws_agent_0123456789abcdef';
const ownerSessionValue = 't3xs_ws_owner_0123456789abcdef';
const cloudShortToken = 'cloud-short-lived-token';

describe('authenticated WebSocket boundary smoke', () => {
  const originalAuthDisabled = process.env.AUTH_DISABLED;
  let cleanup: () => Promise<void>;
  let server: ReturnType<typeof serve>;
  let baseUrl: string;
  let ownerProjectId: string;
  let otherProjectId: string;
  let ownerConversationId: string;
  let ownerUserId: string;

  beforeAll(async () => {
    process.env.AUTH_DISABLED = 'false';
    const setup = await setupTestDB();
    testDb = setup.db;
    cleanup = setup.cleanup;

    const owner = await createUser(testDb, {
      email: 'ws-smoke-owner@example.test',
      name: 'WebSocket Smoke Owner',
    });
    ownerUserId = owner.id;
    const other = await createUser(testDb, {
      email: 'ws-smoke-other@example.test',
      name: 'WebSocket Smoke Other',
    });
    ownerProjectId = (
      await insertProject(testDb, { name: 'WebSocket owner project', ownerId: owner.id })
    ).projectId;
    otherProjectId = (
      await insertProject(testDb, { name: 'WebSocket other project', ownerId: other.id })
    ).projectId;
    ownerConversationId = (
      await insertConversation(testDb, {
        projectId: ownerProjectId,
        title: 'Owner private conversation',
        owner: { kind: 'human', id: owner.id },
      })
    ).conversationId;

    await createApiKey(testDb, {
      name: 'WebSocket owner key',
      userId: owner.id,
      keyValue: ownerKeyValue,
    });
    await createApiKey(testDb, {
      name: 'WebSocket other key',
      userId: other.id,
      keyValue: otherKeyValue,
    });
    await createApiKey(testDb, {
      name: 'WebSocket project agent key',
      projectId: ownerProjectId,
      principalKind: 'agent',
      keyValue: agentKeyValue,
    });
    await createSession(testDb, {
      rawToken: ownerSessionValue,
      userId: owner.id,
      authMethod: 'local_password',
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    });

    const { app, websocket } = createApp({
      skipLocalAuth: true,
      rateLimitStore: createTestRateLimitStore(),
      websocketTokenVerifier: async (db, token) => {
        if (token === cloudShortToken) {
          return {
            subject: { kind: 'human', principal_id: ownerUserId },
            actor: { kind: 'human', id: `user:${ownerUserId}` },
            delegator: null,
            workspaceOwner: { kind: 'human', principal_id: ownerUserId },
            userId: ownerUserId,
            accountId: null,
            sessionId: null,
            credential: { kind: 'deployment', id: null, projectId: null, namespaceId: null },
            scopes: [],
            ingress: 'websocket',
          } satisfies RequestPrincipal;
        }
        return verifyBearerToken(db, token);
      },
    });
    server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0, websocket });
    if (!server.listening) {
      await new Promise<void>((resolve) => server.once('listening', resolve));
    }
    const address = server.address() as AddressInfo | null;
    if (!address) throw new Error('WebSocket smoke server did not bind a TCP address');
    baseUrl = `ws://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    if (originalAuthDisabled === undefined) {
      delete process.env.AUTH_DISABLED;
    } else {
      process.env.AUTH_DISABLED = originalAuthDisabled;
    }
    await cleanup();
  });

  beforeEach(() => {
    process.env.AUTH_DISABLED = 'false';
  });

  function socketUrl(params: Record<string, string>) {
    return `${baseUrl}/ws?${new URLSearchParams(params).toString()}`;
  }

  function openAndReadWelcome(params: Record<string, string>, headers?: Record<string, string>) {
    return new Promise<{ socket: WebSocket; message: Record<string, unknown> }>(
      (resolve, reject) => {
        const socket = new WebSocket(socketUrl(params), { headers });
        const timeout = setTimeout(() => {
          socket.terminate();
          reject(new Error('Timed out waiting for WebSocket welcome envelope'));
        }, 5_000);

        socket.once('message', (data) => {
          clearTimeout(timeout);
          resolve({ socket, message: JSON.parse(data.toString()) as Record<string, unknown> });
        });
        socket.once('unexpected-response', (_request, response) => {
          clearTimeout(timeout);
          const status = response.statusCode ?? 0;
          response.resume();
          socket.terminate();
          reject(new Error(`Expected WebSocket upgrade, received HTTP ${status}`));
        });
        socket.once('error', (error) => {
          clearTimeout(timeout);
          reject(error);
        });
      }
    );
  }

  function handshakeStatus(params: Record<string, string>, headers?: Record<string, string>) {
    return new Promise<number>((resolve, reject) => {
      const socket = new WebSocket(socketUrl(params), { headers });
      let settled = false;
      const timeout = setTimeout(() => {
        socket.terminate();
        reject(new Error('Timed out waiting for rejected WebSocket handshake'));
      }, 5_000);

      socket.once('open', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        socket.close();
        reject(new Error('Expected WebSocket handshake to be rejected'));
      });
      socket.once('unexpected-response', (_request, response) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        const status = response.statusCode ?? 0;
        response.resume();
        socket.terminate();
        resolve(status);
      });
      socket.once('error', (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        reject(error);
      });
    });
  }

  function closeSocket(socket: WebSocket) {
    return new Promise<void>((resolve) => {
      socket.once('close', () => resolve());
      socket.close();
    });
  }

  it('performs a real upgrade and sends the scoped welcome envelope', async () => {
    const { socket, message } = await openAndReadWelcome({
      conversation_id: ownerConversationId,
      project_id: ownerProjectId,
      token: ownerKeyValue,
    });

    expect(message).toMatchObject({
      type: 'connected',
      conversationId: ownerConversationId,
      projectId: ownerProjectId,
    });
    await closeSocket(socket);
  });

  it('accepts a deployment-provided short-lived token verifier', async () => {
    const { socket, message } = await openAndReadWelcome({
      project_id: ownerProjectId,
      token: cloudShortToken,
    });

    expect(message).toMatchObject({ type: 'connected', projectId: ownerProjectId });
    await closeSocket(socket);
  });

  it('authenticates the same browser session at the WebSocket boundary', async () => {
    const { socket, message } = await openAndReadWelcome(
      { project_id: ownerProjectId },
      {
        Cookie: `t3x-session=${encodeURIComponent(ownerSessionValue)}`,
        Origin: 'http://127.0.0.1:3000',
        'X-Forwarded-Host': '127.0.0.1:3000',
        'X-Forwarded-Proto': 'http',
      }
    );

    expect(message).toMatchObject({ type: 'connected', projectId: ownerProjectId });
    await closeSocket(socket);
  });

  it('accepts the original same-origin host forwarded by the WebSocket proxy', async () => {
    const { socket } = await openAndReadWelcome(
      { project_id: ownerProjectId },
      {
        Cookie: `t3x-session=${encodeURIComponent(ownerSessionValue)}`,
        Origin: 'https://app.example.test',
        'X-Forwarded-Host': 'app.example.test',
        'X-Forwarded-Proto': 'https',
      }
    );
    await closeSocket(socket);
  });

  it('rejects browser Sessions in query strings and cross-site cookie handshakes', async () => {
    await expect(
      handshakeStatus({ project_id: ownerProjectId, token: ownerSessionValue })
    ).resolves.toBe(400);
    await expect(
      handshakeStatus(
        { project_id: ownerProjectId },
        {
          Cookie: `t3x-session=${encodeURIComponent(ownerSessionValue)}`,
          Origin: 'https://attacker.example',
        }
      )
    ).resolves.toBe(403);
    await expect(
      handshakeStatus(
        { project_id: ownerProjectId },
        {
          Cookie: `t3x-session=${encodeURIComponent(ownerSessionValue)}`,
          Origin: 'https://app.example.test:4443',
          'X-Forwarded-Host': 'app.example.test',
          'X-Forwarded-Proto': 'https',
        }
      )
    ).resolves.toBe(403);
  });

  it('rejects missing credentials and another user at the HTTP handshake boundary', async () => {
    const denial = vi.spyOn(pinoLogger, 'warn').mockImplementation(() => undefined);
    await expect(handshakeStatus({ project_id: ownerProjectId })).resolves.toBe(401);
    await expect(
      handshakeStatus({ project_id: ownerProjectId, token: otherKeyValue })
    ).resolves.toBe(403);
    expect(denial).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'authorization.denied',
        entrypoint: 'websocket',
        action: 'project:read',
        resource: { kind: 'project', id: ownerProjectId },
        reason: 'no_authority',
      }),
      'authorization denied'
    );
    denial.mockRestore();
  });

  it('enforces conversation ownership, pair integrity, and agent project scope', async () => {
    await expect(
      handshakeStatus({
        conversation_id: ownerConversationId,
        token: otherKeyValue,
      })
    ).resolves.toBe(403);
    await expect(
      handshakeStatus({
        conversation_id: ownerConversationId,
        project_id: otherProjectId,
        token: ownerKeyValue,
      })
    ).resolves.toBe(403);
    await expect(
      handshakeStatus({ project_id: otherProjectId, token: agentKeyValue })
    ).resolves.toBe(403);

    const { socket, message } = await openAndReadWelcome({
      project_id: ownerProjectId,
      token: agentKeyValue,
    });
    expect(message).toMatchObject({ type: 'connected', projectId: ownerProjectId });
    await closeSocket(socket);
  });

  it.each([
    'user_id',
    'actor',
    'owner',
    'delegator',
    'role',
    'namespace',
    'scopes',
    'principal',
  ])('rejects authenticated identity override query %s', async (field) => {
    await expect(
      handshakeStatus({ project_id: ownerProjectId, token: ownerKeyValue, [field]: 'spoofed' })
    ).resolves.toBe(400);
  });
});
