import { describe, expect, it } from 'vitest';
import {
  generatePromptContract,
  isItemKey,
  isSchemaKey,
  normalizeYSchemaObject,
  validateTree,
  type YSchema,
} from '../src';

const container = {
  type: 'object',
  requiredProperties: ['name', 'image'],
  properties: {
    name: { type: 'string' },
    image: { type: 'string' },
    imagePullPolicy: { type: 'string', enum: ['Always', 'IfNotPresent', 'Never'] },
    ports: {
      type: 'array',
      items: {
        type: 'object',
        requiredProperties: ['containerPort'],
        properties: { containerPort: { type: 'integer', minimum: 1, maximum: 65535 } },
      },
    },
  },
};
const deploymentSchema = normalizeYSchemaObject({
  yschema: '0.1',
  name: 'k8s/deployment',
  mode: 'strict',
  nodes: {
    apiVersion: { required: true, value: { const: 'apps/v1' } },
    kind: { required: true, value: { const: 'Deployment' } },
    metadata: { mode: 'free' },
    spec: {
      required: true,
      requiredSlots: ['selector', 'template'],
      slots: {
        replicas: { type: 'integer', minimum: 0 },
        revisionHistoryLimit: { type: 'integer' },
        selector: { type: 'object' },
        template: {
          type: 'object',
          properties: {
            metadata: { type: 'object' },
            spec: {
              type: 'object',
              requiredProperties: ['containers'],
              properties: { containers: { type: 'array', itemKey: 'name', items: container } },
            },
          },
        },
      },
    },
  },
});
const deployment = (containers: unknown[]) => ({
  apiVersion: 'apps/v1',
  kind: 'Deployment',
  metadata: { name: 'my-app', labels: { 'app.kubernetes.io/name': 'my-app' } },
  spec: {
    replicas: 3,
    revisionHistoryLimit: 2,
    selector: { matchLabels: { 'app.kubernetes.io/name': 'my-app' } },
    template: {
      metadata: { labels: { 'app.kubernetes.io/name': 'my-app' } },
      spec: { containers },
    },
  },
});
const composeSchema = normalizeYSchemaObject({
  yschema: '0.1',
  name: 'docker/compose',
  mode: 'strict',
  nodes: {
    services: {
      required: true,
      repeated: true,
      requiredSlots: ['image'],
      slots: {
        image: { type: 'string' },
        ports: { type: 'array', items: { type: 'string', pattern: '^[0-9]+:[0-9]+$' } },
        depends_on: { type: 'array', items: { type: 'string' } },
        environment: { type: 'object' },
      },
    },
    volumes: { mode: 'free' },
  },
});
const problems = (schema: YSchema, tree: unknown) => {
  const { errors, gaps } = validateTree({ schema, tree: tree as never });
  return [...errors, ...gaps].map(({ code, path }) => `${code} ${path}`);
};

describe('names from real files', () => {
  it('accepts a Kubernetes Deployment and names the exact broken field', () => {
    const web = { name: 'web', image: 'nginx:1.27', ports: [{ containerPort: 80 }] };
    expect(problems(deploymentSchema, deployment([web]))).toEqual([]);
    expect(
      problems(deploymentSchema, deployment([{ ...web, imagePullPolicy: 'Sometimes' }]))
    ).toEqual(['INVALID_ENUM spec/template/spec/containers/0/imagePullPolicy']);
    const { apiVersion: _, ...rest } = deployment([web]);
    expect(problems(deploymentSchema, { ...rest, apiversion: 'apps/v1' })).toEqual([
      'UNEXPECTED_NODE apiversion',
      'REQUIRED_SLOT_MISSING apiVersion',
    ]);
  });

  it('accepts Compose services with hyphens and still checks them', () => {
    const file = {
      services: {
        'my-app': { image: 'app', ports: ['80:80'], depends_on: ['my-db'] },
        'my-db': { image: 'postgres:17', environment: { POSTGRES_DB: 'app' } },
      },
      volumes: { 'db-data': {} },
    };
    expect(problems(composeSchema, file)).toEqual([]);
    file.services['my-app'].ports = ['80:http'];
    expect(problems(composeSchema, file)).toEqual(['INVALID_PATTERN services/my-app/ports/0']);
  });

  it('checks the value of a top-level field', () => {
    const file = deployment([{ name: 'web', image: 'nginx:1.27' }]);
    expect(problems(deploymentSchema, { ...file, kind: 'StatefulSet' })).toEqual([
      'INVALID_CONST kind',
    ]);
    expect(problems(deploymentSchema, { ...file, kind: { name: 'Deployment' } })).toEqual([
      'INVALID_CONST kind',
    ]);
    const kind = generatePromptContract(deploymentSchema).nodes.find(({ path }) => path === 'kind');
    expect(kind?.value).toMatchObject({ path: 'kind', key: 'kind', const: 'Deployment' });
    const define = (node: object) => () =>
      normalizeYSchemaObject({ yschema: '0.1', name: 'x', nodes: { a: node } });
    expect(define({ value: { type: 'string' }, slots: {} })).toThrow('cannot combine value');
    expect(define({ value: { type: 'string' }, repeated: true })).toThrow('cannot combine value');
  });

  it('lets a free part of the file hold any top-level value', () => {
    const schema = normalizeYSchemaObject({
      yschema: '0.1',
      name: 'x',
      nodes: { kind: { mode: 'free', value: { const: 'Deployment' } } },
    });
    const result = validateTree({ schema, tree: { kind: 'Job' } });
    expect([result.ready, result.warnings?.[0]?.path]).toEqual([true, 'kind']);
  });

  it('accepts item names with dots or a leading number, and relations to them', () => {
    const tree = {
      services: { 'api.v2': { image: 'a' }, '2048-game': { image: 'b' }, 'my-app': { image: 'c' } },
    };
    expect(problems(composeSchema, tree)).toEqual([]);
    const schema = normalizeYSchemaObject({
      ...composeSchema,
      relationTypes: { uses: { from: 'services/*', to: 'services/*' } },
    });
    const relations = [{ type: 'uses', from: 'services/2048-game', to: 'services/api.v2' }];
    expect(validateTree({ schema, tree, relations }).errors).toEqual([]);
    for (const name of ['.a', '-a', 'a/b', 'a b', '__proto__', ''])
      expect(isItemKey(name)).toBe(false);
  });

  it('keeps names free of path syntax', () => {
    const files = ['compose.yaml', 'compose.prod.yaml', 'not-now.yml', 'package.json'];
    for (const name of ['title', 'depends_on', 'apiVersion', 'my-app', 'A1', ...files])
      expect(isSchemaKey(name)).toBe(true);
    for (const name of [
      '',
      '-a',
      '1a',
      '_a',
      'a.b',
      '.yaml',
      'a..yaml',
      'a.yaml.b',
      'a/b',
      'a b',
      '[a]',
      '__proto__',
      'a\n',
      1,
    ])
      expect(isSchemaKey(name)).toBe(false);
  });

  it('resolves these names in rules and relation endpoints, not in relation types', () => {
    const schema = (relationType: string) =>
      normalizeYSchemaObject({
        ...composeSchema,
        relationTypes: { [relationType]: { from: 'services/*', to: 'services/*' } },
      });
    const result = validateTree({
      schema: schema('uses'),
      tree: { services: { 'my-app': { image: 'a' }, 'my-db': { image: 'b' } } },
      relations: [{ type: 'uses', from: 'services/my-app', to: 'services/my-db' }],
    });
    expect(result.errors).toEqual([]);
    expect(() => schema('usesService')).toThrow('must match');
  });
});
