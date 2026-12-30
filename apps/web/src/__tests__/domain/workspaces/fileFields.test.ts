import { expect, it } from 'vitest';
import { fileEdits, findFile } from '@/domain/workspaces/draftFiles';
import { fileFields, typedValue, withField } from '@/domain/workspaces/fileFields';

const file = { open: true, prices: { rye: 5.8 }, days: ['Mon', 'Tue'], none: [] };

it('lists every single value and puts a new one back in its place', () => {
  expect(fileFields(file).map(({ keys }) => keys.join('/'))).toEqual([
    'open',
    'prices/rye',
    'days/0',
    'days/1',
    'none',
  ]);
  const next = withField(file, ['days', '1'], 'Wed');
  expect(next).toEqual({ ...file, days: ['Mon', 'Wed'] });
  expect(Object.keys(next as object)).toEqual(Object.keys(file));
  expect(fileEdits(['a b', 'x.yaml'], file, next)).toHaveLength(1);
  expect(withField({ a: 1 }, ['b'], '')).toEqual({ a: 1, b: '' });
});

it('keeps the kind of value that was there', () => {
  expect(typedValue(5.8, '6.10')).toBe(6.1);
  expect(typedValue(5.8, 'ask')).toBe('ask');
  expect(typedValue(1, '12345678901234567890')).toBe('12345678901234567890');
  expect(typedValue('5', '6')).toBe('6');
  expect(typedValue(true, 'false')).toBe(false);
  expect(typedValue(null, '')).toBeNull();
});

it('finds a file by the path on the page, with or without the root', () => {
  const document = { app: { 'a.yaml': { x: 1 } } };
  expect(findFile(document, 'a.yaml', 'app')).toEqual(['app', 'a.yaml']);
  expect(findFile(document, 'app/a.yaml', 'app')).toEqual(['app', 'a.yaml']);
  expect(findFile(document, 'b.yaml', 'app')).toBeUndefined();
});
