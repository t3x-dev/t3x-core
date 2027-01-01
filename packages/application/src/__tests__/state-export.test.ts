import { createHash } from 'node:crypto';
import { createRepositorySemanticState, createYOpsState } from '@t3x-dev/core';
import { type CommitV2, describeProtocolObject, type ProtocolValue } from '@t3x-dev/transition';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import {
  exportCommittedState,
  placeInFile,
  StateExportDocumentError,
  StateExportFormatError,
  StateExportIntegrityError,
} from '../repository/exportState';

function fixture(value: ProtocolValue) {
  const state = createYOpsState(value);
  const commit: CommitV2 = {
    schema: 't3x/commit/v2',
    parents: [],
    decision: { kind: 'statement', schema: 't3x/statement/v1', digest: `sha256:${'a'.repeat(64)}` },
    result: describeProtocolObject(state),
  };
  return { state, commit, commitDigest: describeProtocolObject(commit).digest };
}

it.each([
  'json',
  'yaml',
])('round-trips full values and identifies deterministic %s bytes', (format) => {
  const input = fixture({
    z: ['yes', '001', '2026-09-05', null, true, 3.14],
    a: { name: '小狗 🐶', text: 'line 1\nline 2' },
  });
  const artifact = exportCommittedState({ ...input, format });
  expect(load(artifact.content)).toEqual(input.state.value);
  expect(artifact.byteDigest).toBe(
    `sha256:${createHash('sha256').update(artifact.content).digest('hex')}`
  );
  expect(artifact.byteLength).toBe(Buffer.byteLength(artifact.content));
  expect(exportCommittedState({ ...input, format })).toEqual(artifact);
  expect(artifact.scope).toBe('full-state-value');
});

it.each([
  null,
  'hello',
  3,
  false,
  [],
  { __proto__: null, empty: {} },
])('supports a generic JSON root %j', (value) => {
  const input = fixture(value);
  expect(load(exportCommittedState({ ...input, format: 'yaml' }).content)).toEqual(value);
});

it('rejects a wrong commit, changed State and caller State mismatch', () => {
  const input = fixture({ foo: 1 });
  expect(() =>
    exportCommittedState({ ...input, format: 'json', commitDigest: `sha256:${'b'.repeat(64)}` })
  ).toThrow(StateExportIntegrityError);
  expect(() =>
    exportCommittedState({ ...input, format: 'json', state: createYOpsState({ foo: 2 }) })
  ).toThrow(StateExportIntegrityError);
  expect(() =>
    exportCommittedState({
      ...input,
      format: 'json',
      expectedStateDigest: `sha256:${'b'.repeat(64)}`,
    })
  ).toThrow(StateExportIntegrityError);
});

it('does not pretend to support renderer formats', () => {
  expect(() => exportCommittedState({ ...fixture({}), format: 'pdf' })).toThrow(
    StateExportFormatError
  );
});

function semantic(trees: ProtocolValue[], relations: ProtocolValue[] = []) {
  return fixture({
    domain: 't3x.dev/semantic-content',
    version: 1,
    content: { trees, relations },
  });
}

describe('plain documents', () => {
  const manifest = {
    apiVersion: 'apps/v1',
    kind: 'Deployment',
    metadata: { name: 'web', labels: { 'app.kubernetes.io/name': 'web', tier: '001' } },
    spec: { replicas: 3, containers: [{ name: 'web', image: 'nginx:1.28', ports: ['22:22'] }] },
  };
  const root = {
    key: 'candidate',
    slots: { apiVersion: manifest.apiVersion, kind: manifest.kind },
    children: [
      { key: 'metadata', slots: manifest.metadata, children: [] },
      { key: 'spec', slots: manifest.spec, children: [] },
    ],
  };

  it.each(['json', 'yaml'])('writes %s fields without the storage layout', (format) => {
    const input = semantic([root]);
    const artifact = exportCommittedState({ ...input, format, scope: 'document' });
    expect(load(artifact.content)).toEqual(manifest);
    expect(artifact).toMatchObject({
      scope: 'document',
      sourceState: { digest: describeProtocolObject(input.state).digest },
    });
    expect(artifact.filename).toMatch(/^document-/);
  });

  it('keeps an ordinary value and several root names', () => {
    const plain = exportCommittedState({ ...fixture({ a: 1 }), format: 'json', scope: 'document' });
    expect(JSON.parse(plain.content)).toEqual({ a: 1 });
    const two = semantic([
      { key: 'one', slots: { a: 1 }, children: [] },
      { key: 'two', slots: { b: 2 }, children: [] },
    ]);
    expect(
      JSON.parse(exportCommittedState({ ...two, format: 'json', scope: 'document' }).content)
    ).toEqual({ one: { a: 1 }, two: { b: 2 } });
  });

  it.each([
    'json',
    'yaml',
  ])('keeps the written order in a %s document, but not in the full State', (format) => {
    const turned = (value: object) => Object.fromEntries(Object.entries(value).reverse());
    const names = (content: string) => Object.keys(load(content) as object);
    const plain = {
      ...fixture({ a: 1, z: 2 }),
      format,
      arrange: (v: unknown) => turned(v as object),
    };
    expect(names(exportCommittedState({ ...plain, scope: 'document' }).content)).toEqual([
      'z',
      'a',
    ]);
    expect(names(exportCommittedState(plain).content)).toEqual(['a', 'z']);
    // The order of a T3X document starts at its root, which the plain file leaves out.
    const tree = semantic([{ key: 'trip', slots: { end: 2, start: 1 }, children: [] }]);
    const arrange = (value: unknown) => {
      const { content, domain } = value as { domain: string; content: { trees: (typeof root)[] } };
      const trees = content.trees.map((item) => ({ ...item, slots: turned(item.slots) }));
      return { domain, content: { ...content, trees } };
    };
    const file = exportCommittedState({ ...tree, format, scope: 'document', arrange });
    expect(names(file.content)).toEqual(['start', 'end']);
  });

  it('refuses to drop relations or a field that shares a name', () => {
    const tree = (key: string) => ({ key, slots: {}, children: [] });
    const related = semantic(
      [{ ...root, children: [tree('a'), tree('b')] }],
      [{ from: 'candidate/a', to: 'candidate/b', type: 'depends_on' }]
    );
    const clash = semantic([{ key: 'candidate', slots: { spec: 1 }, children: [tree('spec')] }]);
    for (const input of [related, clash]) {
      expect(() => exportCommittedState({ ...input, format: 'yaml', scope: 'document' })).toThrow(
        StateExportDocumentError
      );
      expect(exportCommittedState({ ...input, format: 'yaml' }).scope).toBe('full-state-value');
    }
  });
});

it('knows where the plain file has a value, also when a single root gives it no name', () => {
  const tree = (key: string) => ({ key, slots: { staff: 21 }, children: [] });
  const state = (trees: ReturnType<typeof tree>[]) =>
    createRepositorySemanticState({ trees, relations: [] });
  const place = ['clinic', 'staff'];
  expect(placeInFile(state([tree('clinic')]), place)).toEqual(['staff']);
  expect(placeInFile(state([tree('clinic'), tree('shop')]), place)).toEqual(place);
  expect(placeInFile(fixture({ clinic: { staff: 21 } }).state, place)).toEqual(place);
});

it('writes the same fields and values to Markdown as to YAML', () => {
  const department = (key: string, staff: number) => ({
    key,
    slots: {
      staff,
      open: staff > 5,
      budget: 1234.5,
      phone: '0042',
      closed_since: null,
      note: '5 * 3 [beds] & _quiet_ <room>',
      steps: ['Greet', '2. Check the name', 'Hand over'],
    },
    children: [{ key: 'contacts', slots: { backup: 'Priya Nair' }, children: [] }],
  });
  const state = createRepositorySemanticState({
    trees: [
      {
        key: 'clinic',
        slots: { title: 'Handbook' },
        children: [department('reception', 4), department('pharmacy', 21)],
      },
    ],
    relations: [],
  });
  const commit = { ...fixture({}).commit, result: describeProtocolObject(state) };
  const file = (format: string) =>
    exportCommittedState({
      state,
      commit,
      commitDigest: describeProtocolObject(commit).digest,
      format,
      scope: 'document',
    }).content;

  // What a reader of the Markdown sees: the headings above a value, its name and its words.
  const plain = (text: string) => text.replace(/\\(.)/g, '$1');
  const read: string[] = [];
  const headings: string[] = [];
  let list = '';
  for (const line of file('markdown').split('\n---\n')[0]!.split('\n').slice(1)) {
    const heading = line.match(/^(#+) (.*)$/);
    const field = line.match(/^- \*\*(.*?):\*\*(?: (.*))?$/);
    const item = line.match(/^ {2}- (.*)$/);
    if (heading) headings.splice(heading[1]!.length - 2, 9, plain(heading[2]!));
    else if (field && field[2] === undefined) list = plain(field[1]!);
    else if (field) read.push([...headings, plain(field[1]!), plain(field[2]!)].join(' | '));
    else if (item) read.push([...headings, list, plain(item[1]!)].join(' | '));
    else expect(line).toBe('');
  }

  const written = (value: unknown, names: string[]): string[] => {
    if (Array.isArray(value)) return value.flatMap((item) => written(item, names));
    if (value !== null && typeof value === 'object')
      return Object.entries(value).flatMap(([name, item]) => written(item, [...names, name]));
    return [[...names, value === null ? '_not set_' : String(value)].join(' | ')];
  };
  const yaml = written(load(file('yaml')), []);
  expect(yaml).toHaveLength(21);
  expect(read.sort()).toEqual(yaml.sort());
});
