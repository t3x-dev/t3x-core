import type { AnyDB } from '@t3x-dev/storage';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { createTestRateLimitStore, setupTestDB } from './setup';

let mockDB: AnyDB;

vi.mock('../lib/db', () => ({
  getDB: vi.fn(() => Promise.resolve(mockDB)),
  closeDB: vi.fn(() => Promise.resolve()),
}));

describe('errors that no route answers', () => {
  const { app } = createApp({
    skipBuiltinAuth: true,
    rateLimitStore: createTestRateLimitStore(),
    routes: (api) => {
      api.get('/v1/test-database-failure', async (c) => {
        await mockDB.execute('SELECT secret_column FROM a_table_that_is_missing');
        return c.json({});
      });
    },
  });
  let cleanup: () => Promise<void>;

  beforeAll(async () => {
    const setup = await setupTestDB();
    mockDB = setup.db;
    cleanup = setup.cleanup;
  });
  afterAll(async () => cleanup());

  it('keeps database text in the log and gives the caller a reference', async () => {
    const response = await app.request('/api/v1/test-database-failure', {
      headers: { 'X-Request-Id': 'find-me' },
    });
    expect(response.status).toBe(500);
    const { error } = await response.json();
    expect(error.code).toBe('INTERNAL_ERROR');
    expect(error.message).toContain('find-me');
    expect(error.message).not.toMatch(/select|table/i);
  });

  it('answers broken JSON and text that cannot be stored as a bad request', async () => {
    const broken = await app.request('/api/v1/projects', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"name":',
    });
    expect(broken.status).toBe(400);
    expect((await broken.json()).error.code).toBe('INVALID_JSON');

    const zeroByte = await app.request('/api/v1/projects/%00');
    expect(zeroByte.status).toBe(400);
    expect((await zeroByte.json()).error.code).toBe('INVALID_REQUEST');
  });

  it('names the field when a request does not match', async () => {
    const response = await app.request('/api/v1/projects?limit=many');
    expect(response.status).toBe(400);
    const { error } = await response.json();
    expect(error).toMatchObject({ code: 'INVALID_REQUEST' });
    expect(error.message).toContain('limit');
  });
});
