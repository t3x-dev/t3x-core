import {
  checkRules,
  normalizeYSchemaObject,
  readRuleSchema,
  translateYSchema,
  validateTree,
} from '@t3x-dev/yschema';
import { describe, expect, it } from 'vitest';
import { schemaEcosystemStarters } from '../lib/schema-ecosystem-starters';

/** The tree with one value damaged or removed, for every value in it. */
function damaged(tree: unknown): unknown[] {
  const result: unknown[] = [];
  const walk = (at: unknown, put: (value: unknown) => unknown) => {
    if (at === null || typeof at !== 'object') return;
    for (const [key, value] of Object.entries(at)) {
      const set = (next: unknown) =>
        put(
          Array.isArray(at)
            ? at.map((item, index) => (String(index) === key ? next : item))
            : { ...at, [key]: next }
        );
      if (!Array.isArray(at)) {
        const { [key]: _, ...rest } = at as Record<string, unknown>;
        result.push(put(rest));
      }
      for (const next of ['', -7, '2027-02-31', true, [], {}, { odd: 1 }]) result.push(set(next));
      walk(value, set);
    }
  };
  walk(tree, (value) => value);
  return result;
}

const places = (list: { path: string }[] = []) => [...new Set(list.map(({ path }) => path))].sort();

describe('the templates in the new form of a schema', () => {
  it.each(
    schemaEcosystemStarters.map((starter) => [starter.canonicalName, starter] as const)
  )('%s gives every finding of the rules to the saved check', (name, { contribution, starter }) => {
    const schema = normalizeYSchemaObject({
      yschema: '0.1',
      name,
      nodes: contribution.nodes ?? {},
    });
    const { schema: next } = translateYSchema(schema);
    expect(readRuleSchema(next)).toEqual(next);
    for (const tree of [starter, ...damaged(starter)]) {
      const before = validateTree({ schema, tree } as Parameters<typeof validateTree>[0]);
      const after = checkRules(next, tree);
      expect({ tree, stops: places(after.errors), tells: places(after.warnings) }).toEqual({
        tree,
        stops: places([...before.errors, ...before.gaps]),
        tells: places(before.warnings),
      });
    }
  });
});
