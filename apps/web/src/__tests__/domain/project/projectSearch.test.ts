import { expect, it } from 'vitest';
import {
  excerpt,
  ruleEntries,
  type SearchEntry,
  searchProject,
  stateEntries,
} from '@/domain/project/projectSearch';

const content = {
  schemaRoot: 'trip_plan',
  trees: [
    {
      key: 'trip_plan',
      slots: {},
      children: [
        {
          key: 'budget.yaml',
          slots: { hotel: 1280, café: 'Blue Bottle' },
          children: [],
        },
        {
          key: 'days',
          slots: {},
          children: [{ key: 'day-1.yaml', slots: { places: ['Gion'] }, children: [] }],
        },
      ],
    },
  ],
};
const entries = stateEntries(content, '/team/trip', 'main');
const names = (query: string, list: SearchEntry[] = entries) =>
  searchProject(list, query).flatMap((group) => group.entries.map(({ name }) => name));

it('names a value by the files and folders a person made, and links to it', () => {
  const [file] = searchProject(entries, 'budget.yaml');
  expect(file).toMatchObject({ kind: 'file', entries: [{ name: 'budget.yaml', place: '' }] });
  const hotel = entries.find(({ name }) => name === 'hotel');
  expect(hotel).toMatchObject({ kind: 'value', place: 'budget.yaml', value: '1280' });
  const url = new URL(hotel!.href, 'https://t3x.local');
  expect(url.pathname).toBe('/team/trip');
  expect(url.searchParams.get('view')).toBe('structure');
  expect(url.searchParams.get('field')).toContain('hotel');
  expect(entries.some(({ name }) => name === 'trip_plan')).toBe(false);
  expect(entries.find(({ value }) => value === 'Gion')).toMatchObject({
    name: 'Item 1',
    place: 'days › day-1.yaml › places',
  });
});

it('keeps the branch in the link', () => {
  const [entry] = stateEntries(content, '/team/trip', 'slow/days');
  expect(entry!.href).toMatch(/^\/team\/trip\/branches\/slow%2Fdays\?/);
});

it('finds by name, place and value, without case or accents, and needs every word', () => {
  expect(names('1280')).toEqual(['hotel']);
  expect(names('CAFE')).toEqual(['café']);
  expect(names('budget hotel')).toEqual(['hotel']);
  expect(names('gion hotel')).toEqual([]);
  expect(names('  ')).toEqual([]);
});

it('puts an exact name before a longer one, and a name before a place', () => {
  const entry = (name: string, place = ''): SearchEntry => ({
    id: `${place}/${name}`,
    kind: 'value',
    name,
    place,
    href: '/',
  });
  const list = [entry('cost', 'hotel'), entry('my hotel'), entry('hotels'), entry('hotel')];
  expect(names('hotel', list)).toEqual(['hotel', 'hotels', 'my hotel', 'cost']);
});

it('opens a rule in the structure of the schema', () => {
  const [entry] = ruleEntries(
    [
      {
        path: 'p',
        parentPath: null,
        location: [],
        owner: [],
        semanticPath: 'budget.yaml/hotel',
        depth: 1,
        kind: 'slot',
        name: 'hotel',
        definition: { type: 'number' },
        required: true,
        expandable: false,
      },
    ],
    '/team/trip',
    'main'
  );
  expect(entry).toMatchObject({ place: 'budget.yaml', value: 'Number' });
  expect(entry!.href).toBe(
    '/team/trip/branches/main/schemas?definitionField=budget.yaml%2Fhotel&schemaTab=structure'
  );
  expect(names('required', [entry!])).toEqual(['hotel']);
});

it('shows the part of a long text that was found', () => {
  const text = `${'word '.repeat(40)}the hotel near Gion`;
  expect(excerpt(text, 'gion')).toMatch(/^….*Gion$/);
  expect(excerpt(text, 'gion').length).toBeLessThan(40);
  expect(excerpt('Four nights near Gion', 'gion')).toBe('Four nights near Gion');
});
