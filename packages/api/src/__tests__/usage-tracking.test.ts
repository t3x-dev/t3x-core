import {
  type AnyDB,
  createApiKey,
  createSession,
  createUser,
  insertProject,
} from '@t3x-dev/storage';
import type { Context } from 'hono';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import {
  createInferenceRuntime,
  executeMeteredInference,
  getInferenceRuntime,
  type InferenceRuntime,
  resolveInferenceActor,
} from '../lib/inference';

const runtime = vi.hoisted(() => ({ db: null as unknown as AnyDB }));
vi.mock('../lib/db', () => ({ getDB: async () => runtime.db, closeDB: async () => {} }));

import { requestPrincipalFromApiKey } from '../lib/request-principal';
import { recordInferenceUsage } from '../lib/usage-tracking';
import { createTestRateLimitStore, setupTestDB } from './setup';

const RANGE = `from=${new Date(Date.now() - 86_400_000).toISOString()}&to=${new Date(Date.now() + 86_400_000).toISOString()}`;

describe('Usage tracking', () => {
  let setup: Awaited<ReturnType<typeof setupTestDB>>;
  let userId: string;
  let projectId: string;
  let session: string;

  beforeAll(async () => {
    setup = await setupTestDB();
    runtime.db = setup.db;
    userId = (await createUser(setup.db, { name: 'Owner', email: 'usage@example.test' })).id;
    projectId = (await insertProject(setup.db, { name: 'Counted', ownerId: userId })).projectId;
    session = 't3xs_usage_tracking_test';
    await createSession(setup.db, {
      userId,
      rawToken: session,
      authMethod: 'local_password',
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    vi.stubEnv('AUTH_DISABLED', 'false');
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await setup?.cleanup();
  });
  beforeEach(async () => {
    await setup.sql`DELETE FROM token_usage`;
    await setup.sql`DELETE FROM connected_app_requests`;
  });

  const rows = () => setup.sql`SELECT * FROM token_usage ORDER BY created_at`;
  const context = (principal?: unknown) =>
    ({ get: (key: string) => (key === 'requestPrincipal' ? principal : undefined) }) as Context;
  const agent = () =>
    requestPrincipalFromApiKey(
      {
        id: 'ak_agent',
        user_id: null,
        project_id: projectId,
        principal_kind: 'agent',
        credential_kind: 'agent',
        delegator_user_id: userId,
        transition_scopes: [],
      } as never,
      'http'
    );
  const call = (
    inference: InferenceRuntime,
    scope: { projectId?: string } = { projectId },
    result: object = {}
  ) =>
    executeMeteredInference({
      runtime: inference,
      input: {
        runId: 'run',
        feature: 'workspace.assistant',
        requestedModel: 'gpt-4o-mini',
        scope: { actor: { kind: 'anonymous', id: null }, ...scope },
      },
      resolvedProvider: 'openai',
      resolvedModel: 'gpt-4o-mini',
      invoke: async () => ({
        value: 'done',
        usage: { inputTokens: 1000, outputTokens: 500 },
        ...result,
      }),
    });

  it('counts an agent call once, for the person who gave it access', async () => {
    await call(recordInferenceUsage(context(agent()), createInferenceRuntime()));
    expect(await rows()).toMatchObject([
      {
        user_id: userId,
        project_id: projectId,
        endpoint: 'workspace.assistant',
        model: 'gpt-4o-mini',
        input_tokens: 1000,
        output_tokens: 500,
        estimated_cost: '0.000450',
      },
    ]);
  });

  it('counts calls outside a project and prefers the cost the provider reports', async () => {
    const inference = recordInferenceUsage(context(), createInferenceRuntime());
    await call(inference, {}, { providerReportedCost: { amount: '0.0123', currency: 'usd' } });
    expect(await rows()).toMatchObject([
      { user_id: null, project_id: null, estimated_cost: '0.012300' },
    ]);
  });

  it('counts a stream when it ends', async () => {
    const inference = recordInferenceUsage(context(agent()), createInferenceRuntime());
    const now = new Date().toISOString();
    const stream = await inference.stream(
      {
        runId: 'run',
        feature: 'chat.stream',
        requestedModel: 'gpt-4o-mini',
        scope: { actor: { kind: 'anonymous', id: null }, projectId },
      },
      async (attempt) => ({
        chunks: (async function* () {
          yield 'a';
        })(),
        terminal: Promise.resolve({
          kind: 'receipt' as const,
          receipt: {
            contractVersion: 1 as const,
            generationId: attempt.generationId,
            runId: attempt.runId,
            requestedModel: attempt.requestedModel,
            resolvedModel: 'gpt-4o-mini',
            resolvedProvider: 'openai',
            usage: { inputTokens: 7, outputTokens: 3 },
            finishStatus: 'stop' as const,
            startedAt: now,
            completedAt: now,
          },
        }),
      })
    );
    await stream.terminal;
    expect(await rows()).toMatchObject([{ input_tokens: 7, output_tokens: 3 }]);
  });

  it('records nothing for a call that failed, and never fails a call it cannot record', async () => {
    const inference = recordInferenceUsage(context(), createInferenceRuntime());
    await expect(
      executeMeteredInference({
        runtime: inference,
        input: {
          runId: 'run',
          feature: 'f',
          requestedModel: 'm',
          scope: { actor: { kind: 'anonymous', id: null } },
        },
        resolvedProvider: 'openai',
        resolvedModel: 'm',
        invoke: async () => {
          throw new Error('down');
        },
      })
    ).rejects.toThrow('down');
    await expect(call(inference, { projectId: 'missing' })).resolves.toMatchObject({
      value: 'done',
    });
    expect(await rows()).toHaveLength(0);
  });

  describe('through the app', () => {
    const app = () => {
      const created = createApp({
        rateLimitStore: createTestRateLimitStore(),
        middleware: [
          async (c, next) => {
            if (c.req.path !== '/api/v1/test-ai') return next();
            const inference = getInferenceRuntime(c);
            expect(resolveInferenceActor(c).kind).toBe('user');
            await call(inference!);
            return c.json({ ok: true });
          },
        ],
      });
      return created.app;
    };
    const get = (path: string, token: string) =>
      app().request(path, { headers: { Authorization: `Bearer ${token}` } });

    it('installs the recorder for every request', async () => {
      expect((await get('/api/v1/test-ai', session)).status).toBe(200);
      const body = await (await get(`/api/v1/usage?${RANGE}`, session)).json();
      expect(body.data.total).toMatchObject({ requests: 1, input_tokens: 1000 });
      expect(body.data.by_project).toMatchObject([{ project_id: projectId, name: 'Counted' }]);
    });

    it('reports storage and connected apps, but not to a key limited to one repository', async () => {
      const key = async (name: string, project?: string) => {
        const keyValue = `t3xk_usage_${name}`;
        await createApiKey(setup.db, { name, keyValue, userId, projectId: project });
        return keyValue;
      };
      const wide = await key('wide');
      const narrow = await key('narrow', projectId);
      expect((await get(`/api/v1/usage/account?${RANGE}`, narrow)).status).toBe(403);
      expect((await get('/api/v1/auth/me/credential', wide)).status).toBe(200);
      expect((await get(`/api/v1/usage?${RANGE}`, wide)).status).toBe(200);

      await vi.waitFor(async () => {
        const response = await get(`/api/v1/usage/account?${RANGE}`, session);
        expect(response.status).toBe(200);
        const { data } = await response.json();
        expect(data.storage.repositories).toMatchObject([
          { project_id: projectId, name: 'Counted' },
        ]);
        expect(data.storage.total).toBe(data.storage.repositories[0].total);
        expect(data.checks).toEqual([]);
        // The credential check and the signed-in person's own page views are not app requests.
        expect(
          data.connected_apps.map((app: { name: string; requests: number }) => [
            app.name,
            app.requests,
          ])
        ).toEqual(
          expect.arrayContaining([
            ['wide', 1],
            ['narrow', 1],
          ])
        );
        expect(data.connected_apps).toHaveLength(2);
      });
    });

    it('rejects a date it cannot read', async () => {
      expect((await get('/api/v1/usage/account?from=x&to=y', session)).status).toBe(400);
    });
  });
});
