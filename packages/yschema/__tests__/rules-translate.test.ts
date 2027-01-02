import { describe, expect, it } from 'vitest';
import {
  builtInYSchemaCores,
  builtInYSchemaModules,
  checkRules,
  normalizeYSchemaObject,
  readRuleSchema,
  translateYSchema,
  validateTree,
  type YSchema,
} from '../src/index';

type Mode = 'strict' | 'guided' | 'free';
const old = (mode: Mode, nodes: unknown): YSchema =>
  normalizeYSchemaObject({ yschema: '0.1', name: 'test', mode, nodes });

/** The same answer, place by place: what stops a commit, and what is only told. */
function compare(schema: YSchema, tree: unknown) {
  const before = validateTree({ schema, tree } as Parameters<typeof validateTree>[0]);
  const after = checkRules(translateYSchema(schema).schema, tree);
  const places = (list: { path: string }[]) => [...new Set(list.map(({ path }) => path))].sort();
  return {
    before: {
      stops: places([...before.errors, ...before.gaps]),
      tells: places(before.warnings ?? []),
    },
    after: { stops: places(after.errors), tells: places(after.warnings) },
  };
}

const nodes = {
  kind: { required: true, value: { const: 'trip' } },
  plan: {
    required: true,
    requiredSlots: ['title'],
    slots: {
      title: { type: 'string', minLength: 2, maxWords: 3 },
      size: { type: 'integer', minimum: 1, maximum: 9 },
      tags: { type: 'array', minLength: 1, maxLength: 2, items: { type: 'string' } },
      hotels: {
        type: 'array',
        itemKey: 'id',
        items: {
          type: 'object',
          requiredProperties: ['id'],
          properties: { id: { type: 'string' } },
        },
      },
    },
    children: { notes: { children: 'any' } },
  },
  days: {
    repeated: true,
    requiredSlots: ['date'],
    slots: { date: { type: 'string', format: 'date' } },
  },
};
const trees: [string, unknown][] = [
  [
    'a good tree',
    { kind: 'trip', plan: { title: 'Kyoto' }, days: { one: { date: '2027-04-10' } } },
  ],
  ['missing parts', {}],
  ['a missing field', { kind: 'trip', plan: {}, days: { one: {} } }],
  [
    'wrong values',
    { kind: 'x', plan: { title: 'a', size: 12, tags: [] }, days: { one: { date: 'x' } } },
  ],
  ['too much', { kind: 'trip', plan: { title: 'a b c d', size: 1.5, tags: ['a', 2, 'c'] } }],
  [
    'extra fields',
    { kind: 'trip', extra: 1, plan: { title: 'Kyoto', more: 1, notes: { any: 1 } } },
  ],
  [
    'repeated names',
    { kind: 'trip', plan: { title: 'Kyoto', hotels: [{ id: 'a' }, { id: 'a' }, {}] } },
  ],
  [
    'an odd name',
    { kind: 'trip', plan: { title: 'Kyoto' }, days: { '-x': { date: '2027-04-10' } } },
  ],
  ['the wrong kind of part', { kind: 'trip', plan: 'Kyoto', days: [] }],
  ['the wrong kind of entry', { kind: 'trip', plan: { title: 'Kyoto' }, days: { one: 1 } }],
];

describe('reading a schema of the old form', () => {
  for (const mode of ['strict', 'guided', 'free'] as const) {
    it.each(trees)(`gives the same answer in ${mode} for %s`, (_, tree) => {
      const { before, after } = compare(old(mode, nodes), tree);
      expect(after).toEqual(before);
    });
  }

  it('gives a schema that the new reader accepts, for every built-in schema', () => {
    const schemas = [
      ...builtInYSchemaCores.map(({ schema }) => schema),
      ...builtInYSchemaModules.map(({ canonicalName, contribution }) =>
        normalizeYSchemaObject({
          yschema: '0.1',
          name: canonicalName,
          nodes: contribution.nodes ?? {},
        })
      ),
    ];
    expect(schemas.length).toBeGreaterThan(10);
    for (const schema of schemas) {
      const { schema: next } = translateYSchema(schema);
      expect(readRuleSchema(next)).toEqual(next);
    }
  });

  it('moves the meaning into the semantic layer', () => {
    const { schema } = translateYSchema(
      old('strict', {
        trip: {
          description: 'One trip',
          slots: {
            goal: {
              type: 'string',
              description: 'The goal',
              contentGuidance: 'One sentence',
              gapQuestion: 'Why this trip?',
            },
          },
        },
      })
    );
    expect(schema.properties).toEqual({
      trip: {
        type: 'object',
        additionalProperties: false,
        semantic: { description: 'One trip' },
        properties: {
          goal: {
            type: 'string',
            semantic: {
              description: 'The goal',
              instructions: 'One sentence',
              ask: 'Why this trip?',
            },
          },
        },
      },
    });
  });

  it('says what has no form any more', () => {
    const { schema, left } = translateYSchema(
      normalizeYSchemaObject({
        yschema: '0.1',
        name: 'test',
        nodes: { a: { slots: { x: { type: 'string', provenanceRequired: true } } }, b: {} },
        relationTypes: { needs: { from: 'a', to: 'b' } },
        rules: [{ id: 'order', description: 'The end comes after the start.' }],
      })
    );
    expect(left).toEqual([
      'a/x asks for a source, which is not a rule any more.',
      'The link "needs" from a to b has no form in the new schema.',
    ]);
    expect(schema.semantic?.instructions).toBe('The end comes after the start.');
  });
});
