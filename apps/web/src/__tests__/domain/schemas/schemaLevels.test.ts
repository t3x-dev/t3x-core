import { expect, it } from 'vitest';
import { schemaFieldRows } from '@/domain/schemas/schemaFieldEditing';
import { levelAround, schemaLevels } from '@/domain/schemas/schemaRestrictions';

const definition = {
  nodes: {
    trip: {
      mode: 'strict',
      slots: { title: { type: 'string' } },
      children: { hotel: { slots: { name: { type: 'string' } } } },
    },
    ideas: { mode: 'free', slots: { note: { type: 'string' } } },
    food: { slots: { allergies: { type: 'array' } } },
  },
};
const rows = schemaFieldRows(definition);
const row = (path: string) => rows.find(({ semanticPath }) => semanticPath === path)!;

it('holds each place with its own level, or with the one around it', () => {
  const levels = schemaLevels(definition, rows);
  const level = (path: string) => levels.get(row(path).path);
  expect(level('trip/title')).toBe('strict');
  expect(level('trip/hotel/name')).toBe('strict');
  expect(level('ideas/note')).toBe('free');
  expect(level('food/allergies')).toBe('guided');
  expect(schemaLevels({ ...definition, strict: true }, rows).get(row('food').path)).toBe('strict');
});

it('names the place that a section follows', () => {
  expect(levelAround(rows, row('trip/hotel'))).toBe('trip');
  expect(levelAround(rows, row('trip'))).toBe('the whole schema');
  expect(levelAround(rows, row('food'))).toBe('the whole schema');
});
