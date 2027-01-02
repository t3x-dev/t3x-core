import { describe, expect, it } from 'vitest';
import { YOpSchema } from '../src/schema';

describe('YOpSchema', () => {
  it('validates a correct define op', () => {
    const result = YOpSchema.safeParse({ define: { path: 'foo' } });
    expect(result.success).toBe(true);
  });

  it('rejects an op with missing required field', () => {
    // rename requires both path and to
    const result = YOpSchema.safeParse({ rename: { path: 'foo' } });
    expect(result.success).toBe(false);
  });

  it('rejects an unknown op name', () => {
    const result = YOpSchema.safeParse({ unknown_op: { path: 'foo' } });
    expect(result.success).toBe(false);
  });

  it('rejects extra fields inside op params (strict mode)', () => {
    const result = YOpSchema.safeParse({ define: { path: 'foo', extra: 'bar' } });
    expect(result.success).toBe(false);
  });

  it('accepts an op with valid LLM source', () => {
    const result = YOpSchema.safeParse({
      set: { path: 'budget', value: '5000 yuan' },
      source: {
        type: 'llm',
        model: 'claude-sonnet-4-20250514',
        at: '2026-04-15T10:00:00Z',
        turn_ref: { turn_hash: 'sha256:abc', quote: '五千块' },
      },
    });
    expect(result.success).toBe(true);
    if (!result.success) {
      throw new Error('Expected schema parse to succeed');
    }
    expect(result.data.source?.turn_ref?.quote).toBe('五千块');
  });

  it('accepts an op with valid human source', () => {
    const result = YOpSchema.safeParse({
      define: { path: 'trip' },
      source: { type: 'human', author: 'user@example.com' },
    });
    expect(result.success).toBe(true);
  });

  it.each([
    ['2026-04-15T10:00:00Z', '2026-04-15T10:00:00Z'],
    [new Date('2026-04-15T10:00:00Z'), '2026-04-15T10:00:00.000Z'],
    [undefined, undefined],
  ])('preserves LLM source timestamp normalization for %s', (at, expected) => {
    const result = YOpSchema.parse({
      define: { path: 'trip' },
      source: { type: 'llm', at, turn_ref: { turn_hash: 'sha256:abc', quote: 'trip' } },
    });
    expect(result.source).toMatchObject({ type: 'llm', at: expected });
  });

  it.each([null, 42, {}])('rejects an invalid LLM source timestamp %s', (at) => {
    expect(
      YOpSchema.safeParse({
        define: { path: 'trip' },
        source: { type: 'llm', at, turn_ref: { turn_hash: 'sha256:abc', quote: 'trip' } },
      }).success
    ).toBe(false);
  });

  it('accepts a human source with the optional surface field', () => {
    for (const surface of ['tree', 'script', 'inline'] as const) {
      const result = YOpSchema.safeParse({
        define: { path: 'trip' },
        source: { type: 'human', author: 'alice', surface },
      });
      expect(result.success).toBe(true);
    }
  });

  it('rejects an unknown surface value', () => {
    const result = YOpSchema.safeParse({
      define: { path: 'trip' },
      source: { type: 'human', author: 'alice', surface: 'haxxor' },
    });
    expect(result.success).toBe(false);
  });

  it('accepts an op without source (optional)', () => {
    const result = YOpSchema.safeParse({ define: { path: 'trip' } });
    expect(result.success).toBe(true);
    if (!result.success) {
      throw new Error('Expected schema parse to succeed');
    }
    expect(result.data.source).toBeUndefined();
  });

  it('rejects an op with invalid source shape', () => {
    const result = YOpSchema.safeParse({
      set: { path: 'x', value: 1 },
      source: { type: 'llm' },
    });
    expect(result.success).toBe(false);
  });

  it('rejects unknown fields other than source (strict still enforced)', () => {
    const result = YOpSchema.safeParse({
      define: { path: 'foo' },
      source: { type: 'human', author: 'me' },
      bogus: 'should fail',
    });
    expect(result.success).toBe(false);
  });
});

describe('YOpSchema for every operation', () => {
  it('accepts all 18 operations', () => {
    const ops = [
      { define: { path: 'a' } },
      { drop: { path: 'a' } },
      { rename: { path: 'a', to: 'b' } },
      { set: { path: 'a', value: 'hello' } },
      { unset: { path: 'a' } },
      { populate: { path: 'a', values: { x: 1, y: 'two' } } },
      { append: { path: 'a', value: 42 } },
      { move: { from: 'a', to: 'b' } },
      { clone: { from: 'a', to: 'b' } },
      { nest: { path: 'a', keys: ['x', 'y'], under: 'nested' } },
      { split: { path: 'a', into: { groupA: ['x'], groupB: ['y'] } } },
      { fold: { path: 'a' } },
      { merge: { path: 'a', keys: ['x', 'y'], into: 'merged' } },
      { sort: { path: 'a' } },
      { unique: { path: 'a' } },
      { pick: { path: 'a', keys: ['x'] } },
      { omit: { path: 'a', keys: ['y'] } },
      { assert: { path: 'a', exists: true } },
    ];
    for (const op of ops) expect(YOpSchema.safeParse(op).success).toBe(true);
  });

  it('refuses a missing field and an unknown operation', () => {
    expect(YOpSchema.safeParse({ set: { path: 'bar' } }).success).toBe(false);
    expect(YOpSchema.safeParse({ bogus: { path: 'x' } }).success).toBe(false);
  });

  it('validates assert with different condition fields', () => {
    const ops = [
      { assert: { path: 'a', equals: 'hello' } },
      { assert: { path: 'b', type: 'mapping' as const } },
      { assert: { path: 'c', exists: false } },
    ];
    for (const op of ops) expect(YOpSchema.safeParse(op).success).toBe(true);
  });

  it('validates sort with optional fields', () => {
    const ops = [
      { sort: { path: 'items' } },
      { sort: { path: 'items', by: 'name' } },
      { sort: { path: 'items', by: 'name', order: 'desc' as const } },
    ];
    for (const op of ops) expect(YOpSchema.safeParse(op).success).toBe(true);
  });
});
