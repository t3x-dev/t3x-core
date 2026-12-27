import { normalizeYSchemaObject } from '@t3x-dev/yschema';
import { describe, expect, it } from 'vitest';
import { compileExtractionDraft } from '../compiler';
import { type ExtractionSchema, isDeclaredPath, schemaPathGuidance } from '../schemaPaths';
import type { ExtractionDraft } from '../types';

const schema: ExtractionSchema = {
  rootKey: 'compose',
  definition: normalizeYSchemaObject({
    yschema: '0.1',
    name: 'compose',
    nodes: {
      apiVersion: { value: { type: 'string' } },
      services: { repeated: true, slots: { image: { type: 'string' } } },
      buildSpec: { children: { securityContext: { slots: { runAsUser: { type: 'integer' } } } } },
    },
  }),
};

const compile = (candidate: object, bound?: ExtractionSchema) =>
  compileExtractionDraft({
    draft: {
      schema: 't3x/extraction-draft',
      version: 1,
      mode: 'bootstrap',
      items: [
        {
          id: 'item_1',
          intent: 'add',
          candidate,
          evidence: [{ turn_tag: 'T1', quote: 'my-app runs nginx', role: 'primary' }],
          reasoning: { type: 'direct' },
          confidence: 0.9,
        },
      ],
    } as unknown as ExtractionDraft,
    ...(bound ? { schema: bound } : {}),
    sourceModel: 'test',
    extractedAt: '2026-01-01T00:00:00.000Z',
    turnHashByTag: { T1: `sha256:${'a'.repeat(64)}` },
  });
const definedPaths = (result: ReturnType<typeof compile>) =>
  result.ok ? result.ops.flatMap((op) => ('define' in op ? [op.define.path] : [])) : [];

describe('schema paths in source extraction', () => {
  it('recognises exact schema paths and item names only', () => {
    for (const path of [
      'compose/services/my-app',
      'services/api.v2/image',
      'compose/apiVersion',
      'buildSpec/securityContext/runAsUser',
    ])
      expect(isDeclaredPath(schema, path)).toBe(true);
    for (const path of ['compose', 'compose/my-app', 'services/my-app/ports', 'services/a b'])
      expect(isDeclaredPath(schema, path)).toBe(false);
  });

  it('creates a new item with the name the source uses', () => {
    const candidate = { path_hint: 'compose/services/my-app', values: { image: 'nginx' } };
    expect(definedPaths(compile(candidate, schema))).toContain('compose/services/my-app');
    // Free-form notes without a schema keep today's rewritten name.
    expect(definedPaths(compile(candidate))).toContain('compose/services/my_app');
  });

  it('keeps the name of a new item given as a child', () => {
    const candidate = {
      path_hint: 'compose/services',
      children: [{ key: 'api.v2', values: { image: 'nginx' } }],
    };
    expect(definedPaths(compile(candidate, schema))).toContain('compose/services/api.v2');
  });

  it('tells the model the exact names', () => {
    const text = schemaPathGuidance(schema);
    expect(text).toContain('- compose: field apiVersion');
    expect(text).toContain('- compose/services/<name>: fields image');
    expect(text).toContain('- compose/buildSpec/securityContext: fields runAsUser');
  });
});
