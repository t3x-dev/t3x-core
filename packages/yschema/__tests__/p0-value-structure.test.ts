import { describe, expect, it } from 'vitest';
import { generatePromptContract, normalizeYSchemaObject, parseYSchema, validateTree } from '../src';

const POD = `
yschema: "0.1"
name: kubernetes-pod
strict: true
nodes:
  spec:
    required: true
    required_slots: [containers]
    slots:
      containers:
        type: array
        min_length: 1
        item_key: name
        items:
          type: object
          required_properties: [name, image]
          properties:
            name: { type: string }
            image: { type: string, min_length: 1 }
            imagePullPolicy: { enum: [Always, IfNotPresent, Never] }
            ports:
              type: array
              items:
                type: object
                required_properties: [containerPort]
                properties:
                  containerPort: { type: integer, minimum: 1, maximum: 65535 }
                  protocol: { enum: [TCP, UDP, SCTP] }
`;
const COMPOSE = `
yschema: "0.1"
name: compose
strict: true
nodes:
  services:
    repeated: true
    slots:
      image: { type: string }
      ports:
        type: array
        items: { type: string, pattern: '^([0-9]{1,5}:)?[0-9]{1,5}(/(tcp|udp))?$' }
`;
const pod = parseYSchema(POD);
const compose = parseYSchema(COMPOSE);
const codes = (result: ReturnType<typeof validateTree>) =>
  [...result.errors, ...result.gaps].map(({ code, path }) => [code, path]);
const container = (value: Record<string, unknown> = {}) => ({
  name: 'web',
  image: 'nginx:1.29',
  imagePullPolicy: 'Always',
  ports: [{ containerPort: 80, protocol: 'TCP' }],
  ...value,
});
const check = (...containers: unknown[]) =>
  validateTree({ schema: pod, tree: { spec: { containers } } as never });

describe('list items and object properties', () => {
  it('accepts valid Kubernetes containers and Compose ports', () => {
    expect(check(container(), container({ name: 'sidecar' }))).toEqual({
      valid: true,
      ready: true,
      errors: [],
      gaps: [],
      fixes: [],
    });
    expect(
      validateTree({
        schema: compose,
        tree: { services: { web: { image: 'nginx', ports: ['8080:80', '53:53/udp'] } } },
      }).ready
    ).toBe(true);
  });

  it('locates a malformed Compose port', () => {
    const tree = { services: { web: { image: 'nginx', ports: ['8080:80', '80:eighty'] } } };
    expect(codes(validateTree({ schema: compose, tree }))).toEqual([
      ['INVALID_PATTERN', 'services/web/ports/1'],
    ]);
  });

  it.each([
    [
      'wrong nested type',
      container({ ports: [{ containerPort: '80' }] }),
      'INVALID_TYPE',
      'ports/0/containerPort',
    ],
    [
      'out of range',
      container({ ports: [{ containerPort: 70000 }] }),
      'INVALID_RANGE',
      'ports/0/containerPort',
    ],
    [
      'disallowed value',
      container({ imagePullPolicy: 'Sometimes' }),
      'INVALID_ENUM',
      'imagePullPolicy',
    ],
    [
      'misspelled property',
      container({ imagePulPolicy: 'Always' }),
      'UNEXPECTED_SLOT',
      'imagePulPolicy',
    ],
    ['missing required property', { name: 'web' }, 'REQUIRED_SLOT_MISSING', 'image'],
  ])('reports %s at its exact place', (_label, value, code, path) => {
    const result = check(value);
    expect(codes(result)).toEqual([[code, `spec/containers/0/${path}`]]);
    expect(result.ready).toBe(false);
  });

  it('rejects an item of the wrong shape', () => {
    expect(codes(check(container(), 'nginx'))).toEqual([['INVALID_TYPE', 'spec/containers/1']]);
  });

  it('requires a unique item key', () => {
    expect(codes(check(container(), container({ image: 'redis' })))).toEqual([
      ['INVALID_REPEATED_ITEM_KEY', 'spec/containers/1/name'],
    ]);
    const schema = structuredClone(pod);
    schema.nodes.spec!.slots!.containers!.items!.requiredProperties = [];
    const tree = { spec: { containers: [{ image: 'nginx' }] } };
    expect(codes(validateTree({ schema, tree }))).toEqual([
      ['REQUIRED_SLOT_MISSING', 'spec/containers/0/name'],
    ]);
  });

  it('leaves lists and objects without a declared shape unchecked, as before', () => {
    const schema = normalizeYSchemaObject({
      yschema: '0.1',
      name: 'open',
      strict: true,
      nodes: { a: { slots: { list: { type: 'array' }, map: { type: 'object' } } } },
    });
    const tree = { a: { list: ['x', 1, { y: 2 }], map: { anything: true } } };
    expect(validateTree({ schema, tree }).ready).toBe(true);
  });

  it('gives the AI contract the same item shape', () => {
    const slot = generatePromptContract(pod).nodes[0]!.slots[0]!;
    expect(slot).toMatchObject({
      itemKey: 'name',
      items: { requiredProperties: ['name', 'image'] },
    });
  });

  it.each([
    [{ type: 'string', items: { type: 'string' } }, 'items requires type array'],
    [{ type: 'array', properties: {} }, 'properties requires type object'],
    [{ type: 'array', items: { type: 'object' }, itemKey: 'name' }, 'itemKey must name a property'],
    [{ type: 'object', properties: {}, requiredProperties: ['x'] }, 'undeclared property "x"'],
    [
      { type: 'array', items: { type: 'string', provenanceRequired: true } },
      'only supported on a slot',
    ],
    [
      {
        type: 'array',
        itemKey: 'id',
        items: { type: 'object', properties: { id: { type: 'object' } } },
      },
      'must be a string or integer',
    ],
  ])('rejects an inconsistent definition %#', (slot, message) => {
    expect(() =>
      normalizeYSchemaObject({ yschema: '0.1', name: 'x', nodes: { a: { slots: { s: slot } } } })
    ).toThrow(message);
  });
});

describe('flexible schemas', () => {
  it('accept undeclared fields at every level and name each one', () => {
    const schema = { ...pod, strict: false };
    const tree = {
      extra: 1,
      spec: { containers: [container({ imagePulPolicy: 'x' })], note: 'y' },
    };
    const result = validateTree({ schema, tree: tree as never });
    expect(result.ready).toBe(true);
    expect(result.warnings?.map(({ code, path }) => [code, path])).toEqual([
      ['UNDECLARED_FIELD', 'extra'],
      ['UNDECLARED_FIELD', 'spec/containers/0/imagePulPolicy'],
      ['UNDECLARED_FIELD', 'spec/note'],
    ]);
  });
});
