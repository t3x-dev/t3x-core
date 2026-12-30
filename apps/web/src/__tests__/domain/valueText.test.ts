import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { itemTime, perDay } from '@/domain/format/formatters';
import {
  changeInPlace,
  changePlaces,
  changeValues,
  countFields,
  sectionName,
  valueText,
} from '@/domain/format/valueText';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 28, 12));
});
afterEach(() => {
  vi.useRealTimers();
});

it.each([
  ['A$4,700', 'A$4,700'],
  ['  ', 'Empty text'],
  [false, 'false'],
  [null, 'null'],
  [[], 'Empty list'],
  [['Dana', 'Lin'], 'Dana, Lin'],
  [[{ day: 1 }, { day: 2 }], '2 items'],
  [{}, 'Empty'],
  [{ title: 'Budget', total: 'A$4,700' }, 'A$4,700'],
  [{ total: 10, currency: 'AUD' }, 'Total: 10, Currency: AUD'],
  [{ hotel: { title: 'Ryokan' }, day_1: { body: 'Tea' } }, 'Ryokan, Day 1'],
  [{ key: 'budget', slots: { total: 10 }, children: [] }, '10'],
])('shows %j as one line', (value, text) => {
  expect(valueText(value, 'Budget')).toBe(text);
});

it('cuts a long value without splitting a character', () => {
  expect(Array.from(valueText('😀'.repeat(500)))).toHaveLength(160);
});

it('names a section by its own title and counts the values inside it', () => {
  expect(sectionName('day_2', { title: 'Tea ceremony' })).toBe('Tea ceremony');
  expect(sectionName('day_2', { body: 'Tea' })).toBe('Day 2');
  expect(countFields({ a: 1, b: ['x', 'y'], c: { d: null }, e: [{ f: 1, g: 2 }] })).toBe(5);
});

it('names a change by its places and shows only what is there now', () => {
  const change = (place: string, after?: unknown) => ({
    kind: after === undefined ? ('removed' as const) : ('edited' as const),
    crumbs: ['Trip', place, 'Total'],
    after,
  });
  const changes = [change('Budget', 'A$4,700'), change('Day 2', 'Tea'), change('Day 2')];
  expect(changePlaces(changes)).toBe('Budget and Day 2');
  expect(changePlaces([...changes, change('Day 3', 1)])).toBe('Budget, Day 2 and 1 more');
  expect(changeValues(changes)).toBe('A$4,700, Tea');
  expect(changeValues([change('Day 2')])).toBe('Removed');
  expect(changePlaces([])).toBe('No content changes');
});

it('names a change inside a file by its field, and shows both values of a short update', () => {
  const change = (crumbs: string[], before?: unknown, after?: unknown) => ({
    kind:
      before === undefined
        ? ('added' as const)
        : after === undefined
          ? ('removed' as const)
          : ('edited' as const),
    crumbs,
    before,
    after,
  });
  const read = (...changes: ReturnType<typeof change>[]) =>
    `${changePlaces(changes)}: ${changeValues(changes)}`;
  const flights = change(['Trip plan', 'budget.yaml', 'Flights'], 1900, 1850);
  expect(read(flights)).toBe('Flights: 1900 → 1850');
  expect(read(flights, change(['budget.yaml', 'Hotel'], 960, 900))).toBe(
    'Flights and Hotel: 1900 → 1850, 960 → 900'
  );
  expect(read(change(['budget.yaml', 'Insurance'], undefined, 150))).toBe('Insurance: 150');
  expect(read(change(['budget.yaml', 'Insurance'], 150))).toBe('Insurance: Removed');
  expect(read(change(['trip.yaml', 'Cities', 'Item 2'], 'Osaka', 'Nara'))).toBe(
    'Cities: Osaka → Nara'
  );
  // A section inside a file is a place that a person named, and so is a new file.
  expect(read(change(['bookings.yaml', 'Hotel', 'Status'], 'to_book', 'booked'))).toBe(
    'Hotel: to_book → booked'
  );
  expect(read(change(['Trip plan', 'notes.yaml'], undefined, { visa: 'No' }))).toBe(
    'notes.yaml: No'
  );
  // Of a long text, the row shows what it says now.
  const long = 'Meet at the hotel in the evening and walk to dinner together.';
  expect(read(change(['Day 2', 'Body'], long, 'Meet at the station.'))).toBe(
    'Day 2: Meet at the station.'
  );
  // Under the heading of its file, a value still says which field it is.
  expect(changeInPlace(flights)).toBe('Flights: 1900 → 1850');
  expect(changeInPlace(change(['Trip', 'Budget', 'Total'], 'A$5,000', 'A$4,700'))).toBe(
    'A$5,000 → A$4,700'
  );
});

it('names a whole added or removed item by itself, not by the group that holds it', () => {
  const section = { title: 'Rainy day plan', body: 'Go to the museum' };
  const added = (crumbs: string[], after: unknown) => ({ kind: 'added' as const, crumbs, after });
  const inside = added(['Sections', 'Rainy day'], section);
  expect(changePlaces([inside])).toBe('Rainy day plan');
  expect(changeValues([inside])).toBe('Go to the museum');
  // The first section also brings the group itself.
  const first = added(['Document', 'Sections'], { 'rainy-day': section });
  expect(changePlaces([first])).toBe('Rainy day plan');
  expect(changeValues([first])).toBe('Go to the museum');
  const stored = { key: 'rainy-day', slots: section, children: [] };
  expect(changePlaces([added(['Sections', 'Rainy day'], stored)])).toBe('Rainy day plan');
  expect(
    changePlaces([{ kind: 'removed', crumbs: ['Tasks', 'Van'], before: { due: 'Friday' } }])
  ).toBe('Van');
  // Stored one field at a time, the title is still said once.
  const fields = [
    added(['Sections', 'Rainy day plan', 'Body'], 'Go to the museum'),
    added(['Sections', 'Rainy day plan', 'Title'], 'Rainy day plan'),
  ];
  expect(changePlaces(fields)).toBe('Rainy day plan');
  expect(changeValues(fields)).toBe('Go to the museum');
  expect(changeValues(fields.slice(1))).toBe('Rainy day plan');
  // Several items in a new group keep the name of the group.
  expect(changePlaces([added(['Document', 'Tasks'], { a: {}, b: {} })])).toBe('Tasks');
});

it('shows a relative time for one day, then a date, and counts the last seven days', () => {
  const at = (...parts: [number, number, number, number?]) => new Date(...parts).toISOString();
  expect(itemTime(at(2026, 11, 28, 11))).toBe('1h ago');
  expect(itemTime(at(2026, 11, 20))).toBe('20 Dec');
  expect(itemTime(at(2025, 11, 20))).toBe('20 Dec 2025');
  expect(
    perDay([at(2026, 11, 28, 1), at(2026, 11, 28, 2), at(2026, 11, 22), at(2026, 11, 21), 'bad'])
  ).toEqual([1, 0, 0, 0, 0, 0, 2]);
});
