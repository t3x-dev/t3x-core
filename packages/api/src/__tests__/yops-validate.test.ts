import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { yopsValidateRoutes } from '../routes/yops-validate.openapi';

describe('POST /v1/yops/validate', () => {
  const app = new Hono();
  app.route('/', yopsValidateRoutes);

  it('returns preview for valid YOps', async () => {
    const res = await app.request(
      new Request('http://localhost/v1/yops/validate', {
        method: 'POST',
        body: JSON.stringify({
          trees: [{ key: 'trip', slots: { destination: 'Hangzhou' }, children: [], source: {} }],
          relations: [],
          yops: [{ set: { path: 'trip/destination', value: 'Tokyo' } }],
        }),
        headers: { 'Content-Type': 'application/json' },
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.ok).toBe(true);
    expect(body.data.applied).toBe(1);
    expect(body.data.preview).toBeDefined();
  });

  const validate = async (yops: unknown[]) => {
    const res = await app.request('/v1/yops/validate', {
      method: 'POST',
      body: JSON.stringify({
        trees: [
          {
            key: 'trip',
            slots: { city: 'Kyoto' },
            children: [{ key: 'day_1', slots: { plan: 'Gion' }, children: [] }],
          },
          { key: 'budget', slots: { total: 5 }, children: [] },
        ],
        relations: [{ from: 'trip/day_1', to: 'budget', type: 'depends_on' }],
        yops,
      }),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(res.status).toBe(200);
    return (await res.json()).data;
  };

  it('does the five words, also without the first slash', async () => {
    const data = await validate([
      { set: 'trip/city', to: 'Osaka' },
      { add: { plan: 'Rest' }, in: '/trip', name: 'day_2' },
      { rename: '/budget/total', to: 'sum' },
    ]);
    expect(data).toMatchObject({ ok: true, applied: 3 });
    expect(data.preview.trees).toEqual([
      {
        key: 'trip',
        slots: { city: 'Osaka' },
        children: [
          { key: 'day_1', slots: { plan: 'Gion' }, children: [] },
          { key: 'day_2', slots: { plan: 'Rest' }, children: [] },
        ],
      },
      { key: 'budget', slots: { sum: 5 }, children: [] },
    ]);
    expect(data.preview.relations).toHaveLength(1);
  });

  it('drops the relations of an entry that is removed', async () => {
    const data = await validate([{ remove: '/trip/day_1' }]);
    expect(data.preview.relations).toEqual([]);
  });

  it('says which step fails, and why', async () => {
    const data = await validate([{ set: '/trip/city', to: 'Osaka' }, { remove: '/trip/day_9' }]);
    expect(data).toMatchObject({
      ok: false,
      applied: 1,
      error: { op_index: 1, code: 'NOT_FOUND' },
    });
    expect((await validate([{ invent: { path: 'trip' } }])).error).toMatchObject({
      op_index: 0,
      code: 'INVALID_OP',
    });
  });

  it('returns error for invalid path', async () => {
    const res = await app.request(
      new Request('http://localhost/v1/yops/validate', {
        method: 'POST',
        body: JSON.stringify({
          trees: [{ key: 'trip', slots: {}, children: [], source: {} }],
          relations: [],
          yops: [{ set: { path: 'trip/nonexistent/deep', value: 'x' } }],
        }),
        headers: { 'Content-Type': 'application/json' },
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.ok).toBe(false);
    expect(body.data.error.code).toBeDefined();
    expect(body.data.error.op_index).toBe(0);
  });

  it('accepts a set op targeting a grandchild path that the engine can apply', async () => {
    // Regression: the previous inline doc reconstruction only walked
    // root + one child level, so a `set` op on a grandchild path was
    // reported PATH_NOT_FOUND even when the engine itself would have
    // applied it. After switching to treesToYValue this should pass.
    const res = await app.request(
      new Request('http://localhost/v1/yops/validate', {
        method: 'POST',
        body: JSON.stringify({
          trees: [
            {
              key: 'trip',
              slots: {},
              source: {},
              children: [
                {
                  key: 'day_1',
                  slots: {},
                  source: {},
                  children: [
                    {
                      key: 'morning',
                      slots: { activity: 'breakfast' },
                      children: [],
                      source: {},
                    },
                  ],
                },
              ],
            },
          ],
          relations: [],
          yops: [{ set: { path: 'trip/day_1/morning/activity', value: 'walk' } }],
        }),
        headers: { 'Content-Type': 'application/json' },
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.ok).toBe(true);
    expect(body.data.applied).toBe(1);
  });

  it('returns 400 for empty yops array', async () => {
    const res = await app.request(
      new Request('http://localhost/v1/yops/validate', {
        method: 'POST',
        body: JSON.stringify({
          trees: [{ key: 'trip', slots: {}, children: [], source: {} }],
          relations: [],
          yops: [],
        }),
        headers: { 'Content-Type': 'application/json' },
      })
    );
    expect(res.status).toBe(400);
  });
});
