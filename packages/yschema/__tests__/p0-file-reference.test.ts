import { describe, expect, it } from 'vitest';
import {
  formatFileReference,
  normalizeYSchemaObject,
  parseFileReference,
  type SchemaMode,
  validateTree,
} from '../src';

const sha256 = 'a1'.repeat(32);
const picture = formatFileReference({ sha256, name: 'BTC 日线 #1/a.png' });
const schema = (mode: SchemaMode) =>
  normalizeYSchemaObject({
    yschema: '0.1',
    name: 'daily-review',
    mode,
    nodes: {
      review: {
        slots: {
          plot: { type: 'string', format: 't3x-file' },
          plan: { type: 'string' },
          plots: { type: 'array', items: { type: 'string', format: 't3x-file' } },
          anything: {},
        },
      },
    },
  });
const check = (review: Record<string, unknown>, mode: SchemaMode = 'strict') =>
  validateTree({ schema: schema(mode), tree: { review } as never });

describe('file references', () => {
  it('writes any name on one line and reads it back', () => {
    expect(picture).not.toMatch(/\s/);
    expect(parseFileReference(picture)).toEqual({ sha256, name: 'BTC 日线 #1/a.png' });
  });

  it.each([
    'plot.png',
    't3x-file:9f2c/plot.png',
    `t3x-file:${sha256}`,
    `t3x-file:${sha256}/`,
    `t3x-file:${sha256}/a/b.png`,
    `t3x-file:${sha256}/%E0.png`,
    `see t3x-file:${sha256}/a.png`,
    5,
  ])('does not read %s as a file', (value) => {
    expect(parseFileReference(value)).toBeNull();
  });

  it('accepts a picture only where the Schema asks for one', () => {
    expect(check({ plot: picture, plan: 'Buy at support', plots: [picture] }).valid).toBe(true);
    expect(check({ anything: picture }).valid).toBe(true);
    for (const mode of ['strict', 'guided'] as const) {
      expect(check({ plot: 'hello' }, mode).errors).toMatchObject([
        { code: 'INVALID_PATTERN', message: expect.stringContaining('must be a picture') },
      ]);
      expect(check({ plan: picture }, mode).errors).toMatchObject([
        { code: 'INVALID_PATTERN', message: expect.stringContaining('must be text') },
      ]);
      expect(check({ plots: [picture, 'hello'] }, mode).valid).toBe(false);
    }
    const free = check({ plot: 'hello' }, 'free');
    expect(free.valid).toBe(true);
    expect(free.warnings).toHaveLength(1);
  });
});
