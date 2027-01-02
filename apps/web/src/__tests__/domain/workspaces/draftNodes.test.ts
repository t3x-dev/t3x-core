import { expect, it } from 'vitest';
import { valueEdits } from '@/domain/workspaces/draftFiles';
import { holdsFiles, indexDraft, isEditable } from '@/domain/workspaces/draftNodes';
import { readProjectFiles } from '@/domain/workspaces/projectFiles';
import { readValue, typedValue, valueAsText, withField } from '@/domain/workspaces/valueEditing';

it('finds a value by the address of its row, with or without the root', () => {
  const nodes = indexDraft(
    readProjectFiles({ files: { prices: { 'bread.v1.yaml': { days: ['Mon', 'Tue'] } } } }, '')
  );
  const node = nodes.get('prices/bread/v1/yaml/days/1');
  expect(node).toMatchObject({ keys: ['prices', 'bread.v1.yaml', 'days', '1'], value: 'Tue' });
  expect(node?.path).toMatch(/days\/\[1\]$/);
  expect(nodes.get('files/prices/bread/v1/yaml/days/1')).toBe(node);
});

it('gives no place when an address fits two', () => {
  const nodes = indexDraft(readProjectFiles({ files: { 'a.b': 1, a: { b: 2 } } }, ''));
  expect(nodes.get('a/b')).toBeNull();
});

it('edits one value or one file, never a folder of files or the whole project', () => {
  const file = { rye: 5 };
  expect(holdsFiles({ 'bread.yaml': file })).toBe(true);
  expect(isEditable({ depth: 1, key: 'prices' }, { 'bread.yaml': file })).toBe(false);
  expect(isEditable({ depth: 0, key: 'bread.yaml' }, file)).toBe(true);
  expect(isEditable({ depth: 0, key: 'project' }, file)).toBe(false);
  expect(isEditable({ depth: 1, key: 'rye' }, 5)).toBe(true);
});

it('changes one place and nothing around it', () => {
  const file = { open: true, days: ['Mon', 'Tue'] };
  const next = withField(file, ['days', '1'], 'Wed');
  expect(next).toEqual({ open: true, days: ['Mon', 'Wed'] });
  expect(valueEdits(['a.yaml'], file, next)).toEqual([
    { remove: '/a.yaml/days/[=Tue]' },
    { add: 'Wed', in: '/a.yaml/days' },
  ]);
});

it('keeps the kind of value that was there', () => {
  expect(typedValue(5.8, '6.10')).toBe(6.1);
  expect(typedValue(5.8, 'ask')).toBe('ask');
  expect(typedValue(1, '12345678901234567890')).toBe('12345678901234567890');
  expect(typedValue('5', '6')).toBe('6');
  expect(typedValue(true, 'false')).toBe(false);
  expect(typedValue(null, '')).toBeNull();
});

it('writes and reads a file as text', () => {
  const file = { date: '2027-04-10', rye: 5.8 };
  for (const name of ['a.yaml', 'a.json', 'group'])
    expect(readValue(name, file, valueAsText(name, file))).toEqual({ value: file });
  expect(readValue('a.yaml', file, 'rye: [5')).toHaveProperty('reason');
});
