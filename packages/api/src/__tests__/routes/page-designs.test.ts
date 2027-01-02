import { createYOpsState } from '@t3x-dev/core';
import { type AnyDB, ensureMainBranch, insertProject } from '@t3x-dev/storage';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { commitRepositoryYOpsState } from '../../lib/repository-state-transition';
import {
  localDevelopmentRequestPrincipal,
  type RequestPrincipal,
} from '../../lib/request-principal';
import type { AppEnv } from '../../types';
import { setupTestDB, testData } from '../setup';

let mockDB: AnyDB;
vi.mock('@t3x-dev/application', async (load) => {
  const real = await load<typeof import('@t3x-dev/application')>();
  return { ...real, checkPage: vi.fn(real.checkPage) };
});
vi.mock('../../lib/db', () => ({ getDB: vi.fn(() => Promise.resolve(mockDB)) }));

import * as application from '@t3x-dev/application';
import { pageDesignRoutes } from '../../routes/page-designs.openapi';
import { shareRoutes } from '../../routes/share.openapi';

const person = localDevelopmentRequestPrincipal();
const agent: RequestPrincipal = {
  ...person,
  subject: { kind: 'agent', principal_id: 'app' },
  actor: { kind: 'agent', id: 'agent:app' },
};
let principal = person;
const app = new Hono<AppEnv>();
app.use('*', async (c, next) => {
  c.set('requestPrincipal', principal);
  await next();
});
app.route('/', pageDesignRoutes);
app.route('/', shareRoutes);

let cleanup: () => Promise<void>;
let projectId: string;
let first: string;
let second: string;

async function send(method: string, path: string, body?: unknown) {
  const response = await app.request(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json() };
}
const base = () => `/v1/projects/${projectId}/page-designs`;
const read = async (commit = first) => (await send('GET', `${base()}?commit=${commit}`)).body.data;
/** The page as a reader sees it, before pointing at anything. */
const plain = (html: string) =>
  html
    .replace(/<span class="t3x-note".*?<\/span><\/span><\/span>/g, '')
    .replace(/<span class="t3x-fact"[^>]*>/g, '');
const propose = (source: string, commit = first) =>
  send('PUT', `${base()}/proposed`, { source, commit });

beforeAll(async () => {
  const setup = await setupTestDB();
  mockDB = setup.db;
  cleanup = setup.cleanup;
  const project = await insertProject(mockDB, testData.project({ name: 'Drawn' }));
  projectId = project.projectId;
  await ensureMainBranch(mockDB, projectId);
  const commit = async (expectedHead: string | null, value: Record<string, string | number>) =>
    (
      await commitRepositoryYOpsState({
        db: mockDB,
        projectId,
        refName: 'main',
        expectedHead,
        target: createYOpsState(value),
        actor: { kind: 'human', id: 'human:mia' },
        intent: 'Change',
      })
    ).commitDigest;
  first = await commit(null, { price: 19, place: 'Studio' });
  second = await commit(first, { price: 24 });
});
afterAll(async () => cleanup?.());

it('refuses a design that breaks a rule and names every problem', async () => {
  const script = await propose('<p>{{price}}</p><script>x</script><p>Only 19 left</p>');
  expect(script.status).toBe(400);
  expect(script.body.error.details.problems).toHaveLength(2);
  const missing = await propose('<p>{{cost}}</p>');
  expect(missing.body.error.message).toMatch(
    /^This version has no field "cost"\.\nFields this design does not use: .+/
  );
  expect(await read()).toEqual({ approved: null, proposed: null });
});

it('lets an app propose and only a person approve the exact design', async () => {
  principal = agent;
  const proposed = await propose('<h1>{{price}}</h1>');
  expect(proposed).toMatchObject({ status: 200, body: { data: { not_shown: ['place'] } } });
  const { digest } = proposed.body.data;
  expect((await send('POST', `${base()}/approve`, { digest })).status).toBe(403);
  expect((await send('DELETE', `${base()}/proposed?digest=${digest}`)).status).toBe(403);

  principal = person;
  const waiting = await read();
  expect(waiting).toMatchObject({ approved: null, proposed: { digest, created_by: 'agent:app' } });
  expect(plain(waiting.proposed.page)).toContain('<h1>19</h1>');
  expect(waiting.proposed.check).toEqual({
    total: 1,
    matched: 1,
    different: [],
    links: expect.anything(),
  });
  expect(waiting.proposed.page).toContain('Committed by a person');
  expect(waiting.proposed.page).not.toContain('See the change');
  await propose('<h2>{{price}}</h2>');
  expect((await send('POST', `${base()}/approve`, { digest })).status).toBe(409);
  const newer = (await read()).proposed.digest;
  expect((await send('POST', `${base()}/approve`, { digest: newer })).status).toBe(200);
  expect(await read()).toMatchObject({ approved: { digest: newer }, proposed: null });
});

it('fills the approved design for each version and behind its public link', async () => {
  expect(plain((await read(second)).approved.page)).toContain('<h2>24</h2>');
  const link = await send('POST', '/v1/share', { entity_type: 'commit', entity_id: first });
  const open = async () =>
    plain((await send('GET', `/v1/share/${link.body.data.token}`)).body.data.page);
  expect(await open()).toContain('<h2>19</h2>');

  // A page that reads back differently is not handed out. Readers get the simple page.
  const wrong = { place: ['price'], shown: '20', approved: '19' };
  vi.mocked(application.checkPage).mockReturnValue({ total: 1, matched: 0, different: [wrong] });
  expect((await read()).approved).toMatchObject({
    page: null,
    checked_page: null,
    check: { matched: 0, different: [wrong] },
  });
  expect(await open()).toContain('<dt dir="auto">Price</dt>');
  vi.mocked(application.checkPage).mockReset();

  // A design that waits is never public.
  await propose('<h3>{{price}}</h3>');
  expect(await open()).toContain('<h2>19</h2>');
  const { approved } = await read();
  expect((await send('DELETE', `${base()}/approved?digest=${approved.digest}`)).status).toBe(200);
  expect(await open()).toContain('<dt dir="auto">Price</dt>');
});
