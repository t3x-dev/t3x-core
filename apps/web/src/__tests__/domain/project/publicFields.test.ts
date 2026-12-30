import { expect, it } from 'vitest';
import {
  fieldText,
  findPublicFields,
  publicDocument,
  publicFields,
} from '@/domain/project/publicFields';

it('keeps raw names, arrays, root scalars and exact JSON lines separate', () => {
  const text = '   title\n\n    indent\n  ';
  const content = {
    rootValues: {
      version: 0,
      'a.b': 'dot',
      'a → b': false,
      'a/b': null,
      '': [],
      '[0]': {},
      ['__proto__']: 'data',
    },
    trees: [{ key: 'a', slots: { b: text, items: [{ b: 'other' }, [0, 'end']] }, children: [] }],
  };
  const { value, leaves } = publicFields(content);
  const lines = JSON.stringify(value, null, 2).split('\n');
  expect(leaves.map((f) => f.path)).toEqual([
    'version',
    '"a.b"',
    '"a → b"',
    '"a/b"',
    '""',
    '"[0]"',
    '__proto__',
    'a / b',
    'a / items / [0] / b',
    'a / items / [1] / [0]',
    'a / items / [1] / [1]',
  ]);
  for (const leaf of leaves) expect(lines[leaf.line]).toContain(JSON.stringify(leaf.value));
  expect(fieldText(leaves[7].value)).toBe(text);
  expect(findPublicFields(leaves, 'a/items/[0]/b')).toEqual([leaves[8]]);
  expect(findPublicFields(leaves, 'A.ITEMS.[1].[1]')).toEqual([leaves[10]]);
  expect(findPublicFields(leaves, 'a.items[0].b')).toEqual([leaves[8]]);
  expect(findPublicFields(leaves, 'a.items[1][1]')).toEqual([leaves[10]]);
  expect(findPublicFields(leaves, 'indent')).toEqual([leaves[7]]);
});

it('falls back to public tree records when a slot and a node would overwrite each other', () => {
  const content = {
    rootValues: { name: 'scalar' },
    trees: ['first', 'second'].map((value) => ({ key: 'name', slots: { value }, children: [] })),
  };
  const { value, leaves } = publicFields(content);
  expect(value).toEqual(content);
  expect(findPublicFields(leaves, 'second')[0].path).toBe('trees / [1] / slots / value');
  expect(findPublicFields(leaves, 'scalar')[0].path).toBe('rootValues / name');
  expect(findPublicFields(leaves, 'first')[0].line).not.toBe(
    findPublicFields(leaves, 'second')[0].line
  );
});

it('only lays out a document when the complete public shape is understood', () => {
  const schema = { name: 't3x/document', version: 'v1', definition: {} };
  const root = {
    key: 'document',
    slots: {},
    children: [
      { key: 'overview', slots: { title: 'My notes', summary: 'Project' }, children: [] },
      {
        key: 'sections',
        slots: {},
        children: [{ key: 'notes', slots: { title: 'Before', body: 'All text' }, children: [] }],
      },
    ],
  };
  const { roots } = publicFields({ trees: [root] });
  expect(publicDocument(roots, schema)?.chapters[0].body.value).toBe('All text');
  expect(publicDocument(roots, null)).toBeNull();
  const extended = publicFields({ trees: [root], rootValues: { additional: 'Read me too' } });
  expect(publicDocument(extended.roots, schema)).toBeNull();
  expect(extended.leaves.map((f) => f.value)).toContain('Read me too');
});
