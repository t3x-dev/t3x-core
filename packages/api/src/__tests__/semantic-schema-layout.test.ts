import { applyNativeYOps } from '@t3x-dev/core';
import { validateTree, type YSchema } from '@t3x-dev/yschema';
import { describe, expect, it } from 'vitest';
import {
  semanticLayoutIssues,
  semanticSchemaLayout,
  workspaceSemanticSchemaLayout,
} from '../lib/semantic-schema-layout';

const productBrief = {
  yschema: '0.1',
  name: 't3x/product-brief',
  nodes: {
    product: {
      required: true,
      slots: {
        title: { type: 'string', minLength: 1 },
        problem: { type: 'string', minLength: 1 },
      },
      requiredSlots: ['title', 'problem'],
    },
    requirements: {
      required: true,
      repeated: true,
      slots: {
        title: { type: 'string', minLength: 1 },
        acceptance: { type: 'string', minLength: 1 },
        priority: { type: 'string', enum: ['must', 'should', 'could'] },
      },
      requiredSlots: ['title', 'acceptance'],
    },
  },
} satisfies YSchema;

type Tree = { key: string; slots: Record<string, unknown>; children: Tree[] };
const plain = (tree: Tree): Record<string, unknown> => ({
  ...tree.slots,
  ...Object.fromEntries(tree.children.map((child) => [child.key, plain(child)])),
});

describe('semanticSchemaLayout', () => {
  it('tells an AI the limits, the warnings, the meaning and the rules between fields', () => {
    const layout = semanticSchemaLayout(
      {
        yschema: '0.1',
        name: 't3x/trip',
        nodes: {
          trip: {
            synonyms: ['journey'],
            warn: { requiredSlots: ['goal'] },
            slots: {
              start: { type: 'string', format: 'date' },
              end: { type: 'string', format: 'date' },
              goal: {
                type: 'string',
                maxWords: 12,
                warn: { maxWords: 6 },
                synonyms: ['aim'],
                gapQuestion: 'Why do you go?',
              },
            },
          },
        },
        rules: [
          { id: 'order', kind: 'condition', at: 'trip', check: 'after', fields: ['end', 'start'] },
        ],
      },
      'candidate'
    );
    expect(layout.nodes[0]).toMatchObject({
      meaning: { synonyms: ['journey'] },
      slots: [
        { key: 'start', limits: { format: 'date' } },
        { key: 'end' },
        {
          key: 'goal',
          required: false,
          limits: { maxWords: 12 },
          warn: { maxWords: 6, required: true },
          meaning: { synonyms: ['aim'], gapQuestion: 'Why do you go?' },
        },
      ],
    });
    expect(layout.conditions).toEqual([expect.objectContaining({ check: 'after' })]);
  });

  it('places schema nodes under the bound root and repeated items under their collection', () => {
    const layout = semanticSchemaLayout(productBrief, 'candidate');

    expect(layout.rootPath).toBe('content/trees/[key=candidate]');
    expect(layout.nodes).toEqual([
      expect.objectContaining({
        node: 'product',
        path: 'content/trees/[key=candidate]/children/[key=product]',
        repeated: false,
        slotsPath: 'content/trees/[key=candidate]/children/[key=product]/slots',
        slots: [
          { key: 'title', required: true, type: 'string', limits: { minLength: 1 } },
          { key: 'problem', required: true, type: 'string', limits: { minLength: 1 } },
        ],
      }),
      expect.objectContaining({
        node: 'requirements',
        path: 'content/trees/[key=candidate]/children/[key=requirements]',
        repeated: true,
        itemPath:
          'content/trees/[key=candidate]/children/[key=requirements]/children/[key=<item_key>]',
        slotsPath:
          'content/trees/[key=candidate]/children/[key=requirements]/children/[key=<item_key>]/slots',
      }),
    ]);
    expect(layout.nodes[1]?.slots).toContainEqual({
      key: 'priority',
      required: false,
      type: 'string',
      enum: ['must', 'should', 'could'],
    });
  });

  it('nests declared child nodes and marks open children', () => {
    const layout = semanticSchemaLayout(
      {
        yschema: '0.1',
        name: 'nested',
        nodes: {
          summary: { children: { details: { slots: { body: { type: 'string' } } } } },
          notes: { children: 'any' },
        },
      },
      'doc'
    );

    expect(layout.nodes.map(({ node, path }) => [node, path])).toEqual([
      ['summary', 'content/trees/[key=doc]/children/[key=summary]'],
      ['summary/details', 'content/trees/[key=doc]/children/[key=summary]/children/[key=details]'],
      ['notes', 'content/trees/[key=doc]/children/[key=notes]'],
    ]);
    expect(layout.nodes[2]?.openChildren).toBe(true);
  });

  it('uses the Workspace binding root key, matching Review', () => {
    const workspace = {
      schemaBindings: [{ rootKey: 'candidate', schemaName: 't3x/product-brief' }],
    };
    expect(workspaceSemanticSchemaLayout(workspace, productBrief).rootKey).toBe('candidate');
    expect(workspaceSemanticSchemaLayout({ schemaBindings: [] }, productBrief).rootKey).toBe(
      'candidate'
    );
  });

  it('produces paths whose materialized result satisfies the YSchema', () => {
    const layout = semanticSchemaLayout(productBrief, 'candidate');
    const [product, requirements] = layout.nodes;
    const itemsPath = requirements!.itemPath!.replace('/[key=<item_key>]', '');
    const operations: Parameters<typeof applyNativeYOps>[1] = [
      { set: { path: 'domain', value: 't3x.dev/semantic-content' } },
      { set: { path: 'version', value: 1 } },
      { set: { path: 'content', value: { trees: [], relations: [] } } },
      { append: { path: 'content/trees', value: { key: 'candidate', slots: {}, children: [] } } },
      {
        append: {
          path: `${layout.rootPath}/children`,
          value: { key: 'product', slots: { title: 'Minutes', problem: 'Slow' }, children: [] },
        },
      },
      {
        append: {
          path: `${layout.rootPath}/children`,
          value: { key: 'requirements', slots: {}, children: [] },
        },
      },
      {
        append: {
          path: itemsPath,
          value: {
            key: 'share',
            slots: { title: 'Share', acceptance: 'Recipients can read', priority: 'could' },
            children: [],
          },
        },
      },
      { set: { path: `${product!.slotsPath}/title`, value: 'Meeting minutes' } },
    ];

    const applied = applyNativeYOps({}, operations);
    expect(applied.ok).toBe(true);
    const content = (applied.doc as { content: { trees: Tree[] } }).content;
    expect(content.trees.map((tree) => tree.key)).toEqual(['candidate']);
    const result = validateTree({ schema: productBrief, tree: plain(content.trees[0]!) as never });
    expect(result.errors).toEqual([]);
    expect(result.gaps).toEqual([]);
  });
});

describe('schema mode for generated content', () => {
  const schema = {
    yschema: '0.1',
    name: 'service',
    nodes: {
      service: {
        slots: {
          ports: { type: 'array', items: { type: 'integer' } },
        },
      },
    },
  } satisfies YSchema;
  const document = (slots: Record<string, unknown>) => ({
    domain: 't3x.dev/semantic-content',
    version: 1,
    content: {
      trees: [
        {
          key: 'candidate',
          slots: {},
          children: [{ key: 'service', slots, children: [] }],
        },
      ],
      relations: [],
    },
  });
  const codes = (candidate: YSchema, slots: Record<string, unknown>) =>
    semanticLayoutIssues(document(slots), candidate, 'candidate').map(({ code }) => code);

  it('follows a stated mode and stays strict for a schema without one', () => {
    expect(codes(schema, { extra: 'x' })).toEqual(['UNEXPECTED_SLOT']);
    expect(codes({ ...schema, mode: 'strict' }, { extra: 'x' })).toEqual(['UNEXPECTED_SLOT']);
    expect(codes({ ...schema, mode: 'guided' }, { extra: 'x' })).toEqual([]);
    expect(codes({ ...schema, mode: 'guided' }, { ports: ['http'] })).toEqual(['INVALID_TYPE']);
    expect(codes({ ...schema, mode: 'free' }, { ports: ['http'] })).toEqual([]);
  });

  it('tells the AI the mode and the shape of list items', () => {
    const [node] = semanticSchemaLayout({ ...schema, mode: 'guided' }, 'candidate').nodes;
    expect(node).toMatchObject({
      mode: 'guided',
      slots: [{ key: 'ports', items: { type: 'integer' } }],
    });
  });

  it('places top-level single values in the root tree and checks them there', () => {
    const file: YSchema = {
      ...schema,
      mode: 'strict',
      nodes: { ...schema.nodes, kind: { required: true, value: { const: 'Deployment' } } },
    };
    const layout = semanticSchemaLayout(file, 'candidate');
    expect(layout.slotsPath).toBe('content/trees/[key=candidate]/slots');
    expect(layout.slots).toEqual([{ key: 'kind', required: true, const: 'Deployment' }]);
    expect(layout.nodes.map(({ node }) => node)).toEqual(['service']);
    const withKind = (kind: string) => {
      const value = document({});
      Object.assign(value.content.trees[0]!.slots, { kind });
      return semanticLayoutIssues(value, file, 'candidate').map(({ code }) => code);
    };
    expect(withKind('Deployment')).toEqual([]);
    expect(withKind('Job')).toEqual(['INVALID_CONST']);
  });
});
