import { describe, expect, it } from 'vitest';
import {
  generatePromptContract,
  normalizeYSchemaObject,
  resolveSchemaMode,
  type SchemaMode,
  validateTree,
} from '../src';

const nodes = {
  service: {
    required: true,
    requiredSlots: ['image'],
    slots: { image: { type: 'string' }, replicas: { type: 'integer', minimum: 1 } },
  },
};
const schemaWith = (options: Record<string, unknown>, value: unknown = nodes) =>
  normalizeYSchemaObject({ yschema: '0.1', name: 'service', ...options, nodes: value });
const run = (schema: ReturnType<typeof schemaWith>, tree: unknown) => {
  const result = validateTree({ schema, tree: tree as never });
  const paths = (items: Array<{ path: string }> = []) => items.map(({ path }) => path);
  return {
    ready: result.ready,
    blocked: [...paths(result.errors), ...paths(result.gaps)],
    warnings: paths(result.warnings),
  };
};

describe('schema modes', () => {
  it.each<[SchemaMode, Record<string, ReturnType<typeof run>>]>([
    [
      'strict',
      {
        extra: { ready: false, blocked: ['service/imgae'], warnings: [] },
        wrong: { ready: false, blocked: ['service/replicas'], warnings: [] },
        missing: { ready: false, blocked: ['service/image'], warnings: [] },
      },
    ],
    [
      'guided',
      {
        extra: { ready: true, blocked: [], warnings: ['service/imgae'] },
        wrong: { ready: false, blocked: ['service/replicas'], warnings: [] },
        missing: { ready: false, blocked: ['service/image'], warnings: [] },
      },
    ],
    [
      'free',
      {
        extra: { ready: true, blocked: [], warnings: [] },
        wrong: { ready: true, blocked: [], warnings: ['service/replicas'] },
        missing: { ready: true, blocked: [], warnings: ['service/image'] },
      },
    ],
  ])('%s decides what an extra, wrong or missing field does', (mode, expected) => {
    const schema = schemaWith({ mode });
    expect({
      extra: run(schema, { service: { image: 'nginx', imgae: 'x' } }),
      wrong: run(schema, { service: { image: 'nginx', replicas: 0 } }),
      missing: run(schema, { service: {} }),
    }).toEqual(expected);
  });

  it('lets one part be looser or tighter than the rest, and restores the mode after it', () => {
    const schema = schemaWith(
      { mode: 'strict' },
      {
        notes: { mode: 'free', children: { log: { slots: { day: { type: 'integer' } } } } },
        labels: { mode: 'guided', slots: { team: { type: 'string' } } },
        ...nodes,
      }
    );
    expect(
      run(schema, {
        notes: { log: { day: 'Monday', mood: 'good' }, idea: 1 },
        labels: { team: 'core', region: 'au' },
        service: { image: 'nginx', extra: 1 },
      })
    ).toEqual({
      ready: false,
      blocked: ['service/extra'],
      warnings: ['notes/log/day', 'labels/region'],
    });
    const contract = generatePromptContract(schema).nodes;
    expect(contract.map(({ path, mode }) => [path, mode])).toEqual([
      ['notes', 'free'],
      ['notes/log', 'free'],
      ['labels', 'guided'],
      ['service', 'strict'],
    ]);
  });

  it('keeps older schemas and their normalized form unchanged', () => {
    expect(resolveSchemaMode(schemaWith({ strict: true }))).toBe('strict');
    expect(resolveSchemaMode(schemaWith({}))).toBe('guided');
    expect(schemaWith({})).not.toHaveProperty('mode');
    const schema = schemaWith({ mode: 'free' });
    expect(schema).toMatchObject({ mode: 'free', strict: false });
    expect(normalizeYSchemaObject(schema)).toEqual(schema);
  });

  it('rejects unknown and contradictory modes, and never hides a broken definition', () => {
    expect(() => schemaWith({ mode: 'relaxed' })).toThrow('must be "strict", "guided", or "free"');
    expect(() => schemaWith({ mode: 'free', strict: true })).toThrow('contradicts');
    const broken = { ...schemaWith({ mode: 'free' }), nodes: { a: { requiredSlots: ['x'] } } };
    expect(validateTree({ schema: broken, tree: {} }).valid).toBe(false);
  });
});
