import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { normalizeYSchemaObject, validateTree, type YSchema } from '../src/index';
import { ruleDocs, shortYaml } from '../src/rule-docs';

/** What the two rules look at beside the values. */
const beside: Record<string, object> = {
  provenanceRequired: {
    provenanceByPath: { 'trip/price': [{ origin: 'user_evidence', quote: '4200 dollars' }] },
  },
  required_relation: { relations: [{ type: 'solves', from: 'solution', to: 'problem' }] },
};

describe('the guide to the rules', () => {
  it('gives each page its own name and address', () => {
    const docs = Object.values(ruleDocs);
    expect(new Set(docs.map(({ slug }) => slug)).size).toBe(docs.length);
    expect(new Set(docs.map(({ name }) => name)).size).toBe(docs.length);
  });

  it.each(Object.entries(ruleDocs))('%s: the examples are true', (key, { example }) => {
    const schema = { yschema: '0.1', name: 'example', ...example.schema } as YSchema;
    expect(() => normalizeYSchemaObject(schema)).not.toThrow();
    // What people read is the same schema.
    for (const width of [40, 76]) expect(load(shortYaml(schema, width))).toEqual(schema);
    const found = (tree: unknown, more = {}) => {
      const {
        errors,
        gaps,
        warnings = [],
      } = validateTree({
        schema,
        tree: tree as never,
        ...more,
      });
      return [...errors, ...gaps, ...warnings];
    };
    for (const tree of example.fits) expect(found(tree, beside[key])).toEqual([]);
    for (const tree of example.breaks) expect(found(tree)).not.toEqual([]);
  });
});
