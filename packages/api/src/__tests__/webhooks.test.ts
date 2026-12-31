import { createHmac } from 'node:crypto';
import { type AnyDB, createWebhook, findWebhookById, webhooks } from '@t3x-dev/storage';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const runtime = vi.hoisted(() => ({ db: null as unknown as AnyDB }));
const send = vi.hoisted(() => vi.fn());
vi.mock('../lib/db', () => ({ getDB: async () => runtime.db, closeDB: async () => {} }));
vi.mock('../lib/outgoing-request', async (original) => ({
  ...(await original<typeof import('../lib/outgoing-request')>()),
  fetchOutgoing: send,
  isBlockedUrl: async () => false,
}));

import { webhookDispatcher } from '../lib/webhook-dispatcher';
import { webhooksRoutes } from '../routes/webhooks.openapi';
import { setupTestDB } from './setup';

let setup: Awaited<ReturnType<typeof setupTestDB>>;
beforeAll(async () => {
  vi.stubEnv('AUTH_DISABLED', 'true');
  setup = await setupTestDB();
  runtime.db = setup.db;
});
beforeEach(() => {
  send.mockReset().mockResolvedValue(new Response('ok'));
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await setup?.cleanup();
});

const url = 'https://hooks.example.test/in';
async function call(path: string, method = 'GET', body?: unknown) {
  const response = await webhooksRoutes.request(`/v1/webhooks${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, ...(await response.json()) };
}

/** What a receiver does, by the rules of standardwebhooks.com. */
function check(secret: string) {
  const [, { headers, body }] = send.mock.lastCall as [
    string,
    { headers: Record<string, string>; body: string },
  ];
  const key = Buffer.from(secret.replace('whsec_', ''), 'base64');
  const signed = `${headers['webhook-id']}.${headers['webhook-timestamp']}.${body}`;
  expect(headers['webhook-signature']).toBe(
    `v1,${createHmac('sha256', key).update(signed).digest('base64')}`
  );
  expect(Math.abs(Date.now() / 1000 - Number(headers['webhook-timestamp']))).toBeLessThan(60);
  return { id: headers['webhook-id'], message: JSON.parse(body) };
}

it('makes a secret, shows it once, stores it encrypted and signs every message', async () => {
  const { status, data } = await call('', 'POST', { url, events: ['merge.completed'] });
  expect(status).toBe(201);
  expect(data.secret).toMatch(/^whsec_[A-Za-z0-9+/]{43}=$/);
  const [row] = await setup.db
    .select()
    .from(webhooks)
    .where(eq(webhooks.webhookId, data.webhook_id));
  expect(row.secret).toMatch(/^t3xenc:/);
  const read = await call(`/${data.webhook_id}`);
  expect(read.data).toMatchObject({ signed: true });
  expect(read.data).not.toHaveProperty('secret');

  webhookDispatcher.dispatch('merge.completed', { branch: 'main' });
  await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
  const first = check(data.secret);
  expect(first.message).toMatchObject({ type: 'merge.completed', data: { branch: 'main' } });

  expect((await call(`/${data.webhook_id}/test`, 'POST')).data).toEqual({ status: 200, ok: true });
  expect(check(data.secret).id).not.toBe(first.id);

  const renewed = (await call(`/${data.webhook_id}/secret`, 'POST')).data.secret;
  expect(renewed).not.toBe(data.secret);
  await call(`/${data.webhook_id}/test`, 'POST');
  check(renewed);
});

it('refuses an address without https and a secret chosen by the caller', async () => {
  const events = ['merge.completed'];
  expect((await call('', 'POST', { url: 'http://a.example.test', events })).status).toBe(400);
  expect((await call('', 'POST', { url, events, secret: 'short' })).status).toBe(400);
  const { webhook_id } = await createWebhook(setup.db, { url, events });
  const changed = await call(`/${webhook_id}`, 'PATCH', { url: 'http://a.example.test' });
  expect(changed.status).toBe(400);
  expect((await findWebhookById(setup.db, webhook_id))?.url).toBe(url);
});

it('sends nothing for an older webhook without a secret or https, and says why', async () => {
  const older = await createWebhook(setup.db, { url, events: ['merge.completed'] });
  const row = eq(webhooks.webhookId, older.webhook_id);
  await setup.db.update(webhooks).set({ secret: null }).where(row);
  const unsigned = await call(`/${older.webhook_id}/test`, 'POST');
  expect(unsigned).toMatchObject({
    status: 400,
    error: { message: expect.stringContaining('no secret') },
  });
  await call(`/${older.webhook_id}/secret`, 'POST');
  await setup.db.update(webhooks).set({ url: 'http://a.example.test' }).where(row);
  const open = await call(`/${older.webhook_id}/test`, 'POST');
  expect(open).toMatchObject({ status: 400, error: { message: expect.stringContaining('https') } });
  expect(send).not.toHaveBeenCalled();
});

it('signs with a secret from before, and then stores it encrypted', async () => {
  const { webhook_id } = await createWebhook(setup.db, { url, events: ['merge.completed'] });
  const row = eq(webhooks.webhookId, webhook_id);
  const plain = `whsec_${Buffer.alloc(32, 7).toString('base64')}`;
  await setup.db.update(webhooks).set({ secret: plain }).where(row);
  await call(`/${webhook_id}/test`, 'POST');
  check(plain);
  expect((await setup.db.select().from(webhooks).where(row))[0].secret).toMatch(/^t3xenc:/);
});

it('keeps the address of the other tool out of its answer', async () => {
  const { webhook_id } = await createWebhook(setup.db, { url, events: ['*'] });
  send.mockRejectedValue(new Error(`connect failed ${url}`));
  const failed = await call(`/${webhook_id}/test`, 'POST');
  expect(failed.status).toBe(500);
  expect(JSON.stringify(failed)).not.toContain(url);
});
