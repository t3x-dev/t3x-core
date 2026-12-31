import { PAGE_DESIGN_PROMPT } from '@t3x-dev/api-client';
import { createYOpsState } from '@t3x-dev/core';
import { type AnyDB, ensureMainBranch, insertProject, listPageDesigns } from '@t3x-dev/storage';
import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import {
  GenerationModelError,
  type GenerationModelInvocation,
  type GenerationProviderResolution,
} from '../../lib/model-runtime-contract';
import { commitRepositoryYOpsState } from '../../lib/repository-state-transition';
import { localDevelopmentRequestPrincipal } from '../../lib/request-principal';
import type { AppEnv } from '../../types';
import { setupTestDB, testData } from '../setup';

let mockDB: AnyDB;
vi.mock('../../lib/db', () => ({ getDB: vi.fn(() => Promise.resolve(mockDB)) }));

import { pageDesignRoutes } from '../../routes/page-designs.openapi';

const person = localDevelopmentRequestPrincipal();
let principal = person;
const generate = vi.fn<(call: GenerationModelInvocation) => Promise<string>>();
const model: GenerationProviderResolution = {
  ok: true,
  model: {
    specificationVersion: 't3x.language-model/v1',
    provider: 'stand-in',
    modelId: 'stand-in',
    capabilities: ['text'],
    async generate(call) {
      return {
        output: [{ type: 'text', text: await generate(call) }],
        evidence: {
          provider: 'stand-in',
          model: 'stand-in',
          usage: { inputTokens: 1, outputTokens: 1 },
          finishReason: 'stop',
        },
      };
    },
  },
};
const resolve = vi.fn(async (): Promise<GenerationProviderResolution> => model);
const app = new Hono<AppEnv>();
app.use('*', async (c, next) => {
  c.set('requestPrincipal', principal);
  c.set('generationProviderRuntime' as never, { contractVersion: 1, resolve } as never);
  await next();
});
app.route('/', pageDesignRoutes);

let cleanup: () => Promise<void>;
let projectId: string;
let commit: string;

beforeAll(async () => {
  const setup = await setupTestDB();
  mockDB = setup.db;
  cleanup = setup.cleanup;
  projectId = (await insertProject(mockDB, testData.project({ name: 'Ferry' }))).projectId;
  await ensureMainBranch(mockDB, projectId);
  const target = createYOpsState({
    price: 19,
    story: `Once ${'x'.repeat(900)}`,
    stops: Array.from({ length: 30 }, (_, index) => `Wharf ${index}`),
  });
  const made = await commitRepositoryYOpsState({
    db: mockDB,
    projectId,
    refName: 'main',
    expectedHead: null,
    target,
    actor: { kind: 'human', id: 'human:mia' },
    intent: 'Change',
  });
  commit = made.commitDigest;
});
afterAll(async () => cleanup?.());
beforeEach(() => {
  generate.mockReset();
  principal = person;
});

const design = async (wishes?: string, model?: string) => {
  const response = await app.request(`/v1/projects/${projectId}/page-designs/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ commit, wishes, model }),
  });
  return { status: response.status, body: await response.json() };
};
const page = (body: string) => `<!doctype html><html><body>${body}</body></html>`;

it('proposes the design of the AI, which waits for a person', async () => {
  generate.mockResolvedValue(`Here it is:\n\`\`\`html\n${page('<h1>{{price}}</h1>')}\n\`\`\``);
  const { status, body } = await design('calm, with a timeline', 'chosen');
  expect(status).toBe(200);
  expect(await listPageDesigns(mockDB, projectId)).toMatchObject([
    { status: 'proposed', digest: body.data.digest, source: page('<h1>{{price}}</h1>') },
  ]);
  expect(resolve).toHaveBeenLastCalledWith(
    expect.objectContaining({ feature: 'project.page-design', requestedModel: 'chosen' })
  );
  const { feature, request } = generate.mock.calls[0]![0];
  expect(feature).toBe('project.page-design');
  expect(request.maxOutputTokens).toBe(16_000);
  // It sees what each value is like. A long text and a long list are cut.
  const sent = JSON.parse(String(request.messages[1]!.content));
  expect(sent).toMatchObject({ project: 'Ferry', wishes: 'calm, with a timeline' });
  expect(JSON.stringify(sent.values)).toContain('… (18 more)');
  expect(JSON.stringify(sent.values)).not.toContain('x'.repeat(301));
});

it('asks once more for fields that the page leaves out, and keeps the fuller page', async () => {
  const part = page('<h1>{{price}}</h1>');
  const full = page('<h1>{{price}}</h1><p>{{story}}</p><p>{{stops}}</p>');
  const saved = async () => (await listPageDesigns(mockDB, projectId))[0]!.source;
  generate.mockResolvedValueOnce(part).mockResolvedValueOnce(full);
  expect((await design()).status).toBe(200);
  // Without words from the person, T3X uses its own prompt.
  expect(JSON.parse(String(generate.mock.calls[0]![0].request.messages[1]!.content)).wishes).toBe(
    PAGE_DESIGN_PROMPT
  );
  expect(String(generate.mock.calls[1]![0].request.messages.at(-1)!.content)).toContain('story');
  expect(await saved()).toBe(full);

  for (const worse of [page('<h1>{{cost}}</h1>'), new Error('service failed')]) {
    generate.mockReset();
    generate.mockResolvedValueOnce(part);
    if (worse instanceof Error) generate.mockRejectedValueOnce(worse);
    else generate.mockResolvedValueOnce(worse);
    expect((await design()).status).toBe(200);
    expect(await saved()).toBe(part);
  }

  generate.mockReset();
  generate.mockResolvedValueOnce(full);
  expect((await design()).status).toBe(200);
  expect(generate).toHaveBeenCalledTimes(1);
});

it('gives the AI one more try after a broken rule, and then stops', async () => {
  generate.mockResolvedValueOnce(page('<h1>{{cost}}</h1>'));
  generate.mockResolvedValueOnce(page('<h2>{{price}}</h2>'));
  expect((await design()).status).toBe(200);
  expect(generate.mock.calls[1]![0]).toMatchObject({ attemptIndex: 1 });
  expect(String(generate.mock.calls[1]![0].request.messages.at(-1)!.content)).toContain(
    'This version has no field "cost".'
  );

  generate.mockClear();
  generate.mockResolvedValue(page('<h1>{{cost}}</h1>'));
  expect(await design()).toMatchObject({
    status: 502,
    body: { error: { message: 'The design did not finish.' } },
  });
  expect(generate).toHaveBeenCalledTimes(2);
  // The design from before still waits.
  expect(await listPageDesigns(mockDB, projectId)).toMatchObject([
    { source: page('<h2>{{price}}</h2>') },
  ]);
});

it('does not pay again for a file that was cut off or a service that failed', async () => {
  generate.mockResolvedValue('<!doctype html><html><body><h1>{{price}}');
  expect((await design()).status).toBe(502);
  generate.mockRejectedValue(new Error('secret detail'));
  const failed = await design();
  expect(failed.status).toBe(502);
  expect(JSON.stringify(failed.body)).not.toContain('secret');
  expect(generate).toHaveBeenCalledTimes(2);
});

it('makes one design at a time for a project', async () => {
  let finish = (_: string) => {};
  generate.mockReturnValue(
    new Promise((done) => {
      finish = done;
    })
  );
  const running = design();
  await vi.waitFor(() => expect(generate).toHaveBeenCalled());
  expect((await design()).status).toBe(409);
  finish(page('<h1>{{price}} {{story}} {{stops}}</h1>'));
  expect((await running).status).toBe(200);
  expect(generate).toHaveBeenCalledTimes(1);
});

it('passes on why a plan or a server without AI refuses, and only listens to people', async () => {
  const refusal = new GenerationModelError('managed_design_requires_pro', 'not_started');
  refusal.message = 'Designing a page is part of the Pro plan.';
  generate.mockRejectedValue(refusal);
  expect(await design()).toMatchObject({
    status: 429,
    body: { error: { message: refusal.message } },
  });

  resolve.mockResolvedValueOnce({ ok: false, code: 'unavailable', message: 'No AI is set up' });
  expect(await design()).toMatchObject({
    status: 400,
    body: { error: { code: 'GENERATION_NOT_CONFIGURED', message: 'No AI is set up' } },
  });

  generate.mockClear();
  principal = {
    ...person,
    subject: { kind: 'agent', principal_id: 'app' },
    actor: { kind: 'agent', id: 'agent:app' },
  };
  expect((await design()).status).toBe(403);
  expect(generate).not.toHaveBeenCalled();
});
