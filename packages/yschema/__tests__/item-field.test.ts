import { expect, it } from 'vitest';
import { itemFieldAt, normalizeYSchemaObject } from '../src/index';

it('finds the field that names the items of a list, at any depth', () => {
  const list = (itemKey: string, more = {}) => ({
    type: 'array',
    itemKey,
    items: {
      type: 'object',
      properties: { [itemKey]: { type: 'string' }, ...more },
      requiredProperties: [itemKey],
    },
  });
  const schema = normalizeYSchemaObject({
    yschema: '0.1',
    name: 'Trip',
    nodes: {
      plan: {
        slots: { days: list('date', { stops: list('name') }), notes: { type: 'array' } },
      },
      towns: { repeated: true, slots: { hotels: list('id') } },
      food: { children: { dishes: { value: list('dish') } } },
      free: { children: 'any' },
    },
  });
  const at = (path: string) => itemFieldAt(schema, path.split('/'));
  expect(at('plan/days')).toBe('date');
  expect(at('plan/days/0/stops')).toBe('name');
  expect(at('towns/kyoto/hotels')).toBe('id');
  expect(at('food/dishes')).toBe('dish');
  for (const path of [
    'plan',
    'plan/notes',
    'plan/days/0/date',
    'towns/kyoto',
    'free/list',
    'other',
  ])
    expect(at(path)).toBeUndefined();
});
