import { expect, it } from 'vitest';
import {
  buildStateDirectory,
  buildStateFiles,
  findStateFiles,
  indexStateParents,
  indexWrittenStatePaths,
  type StateDirectoryEntry,
} from '@/domain/project/stateDirectory';
import { buildStoredStateRows } from '@/domain/project/stateFieldTable';

const rows = (value: Record<string, unknown>) =>
  buildStoredStateRows({
    trees: Object.entries(value).map(([key, item]) =>
      item !== null && typeof item === 'object' && !Array.isArray(item)
        ? { key, slots: item as Record<string, unknown>, children: [] }
        : { key, slots: { value: item }, children: [] }
    ),
    relations: [],
  } as never);
const outline = (entries: StateDirectoryEntry[]): unknown[] =>
  entries.map((entry) =>
    entry.kind === 'folder' ? [`${entry.name}/`, outline(entry.children)] : entry.name
  );

it('reads nested keys as folders and joins folders with a single child', () => {
  const directory = buildStateDirectory(
    rows({
      cluster: {
        prod: { 'checkout.yaml': { kind: 'Deployment' }, 'web.yml': { kind: 'Service' } },
      },
      services: { 'search.json': { image: 'a' }, old: { 'cart.yaml': { image: 'b' } } },
      notes: { owner: 'Dana' },
    })
  );
  expect(outline(directory)).toEqual([
    ['cluster/prod/', ['checkout.yaml', 'web.yml']],
    ['services/', ['search.json', ['old/', ['cart.yaml']]]],
    'notes',
  ]);
  expect(directory[0]?.fileCount).toBe(2);
  expect(findStateFiles(directory, 'OLD/c').map((file) => file.filePath)).toEqual([
    'services/old/cart.yaml',
  ]);
});

it('hides the name a schema keeps the document under, and never a folder of the person', () => {
  const stored = rows({
    weekly_meeting: { 'meeting.yaml': { when: 'Tuesday' }, weeks: { 'w01.yaml': { open: 1 } } },
  });
  const files = ['meeting.yaml', ['weeks/', ['w01.yaml']]];
  expect(outline(buildStateDirectory(stored, 'weekly_meeting'))).toEqual(files);
  expect(outline(buildStateDirectory(stored))).toEqual([['weekly_meeting/', files]]);
});

it('does not mistake file-like keys inside one document for files', () => {
  const directory = buildStateDirectory(
    rows({
      metadata: { name: 'app', labels: { tier: 'web' } },
      data: { 'app.yaml': 'text', mode: 'fast' },
    })
  );
  expect(outline(directory)).toEqual(['metadata', 'data']);
});

it('keeps the parent of a field inside a file whose name has a dot', () => {
  const stored = rows({ cluster: { 'checkout.yaml': { spec: { replicas: 2 } } } });
  const parents = indexStateParents(stored);
  const byKey = (key: string) => stored.find((row) => row.key === key)!;
  expect(parents.get(byKey('checkout.yaml').id)).toBe('cluster');
  expect(parents.get(byKey('spec').id)).toBe(byKey('checkout.yaml').path);
  expect(indexWrittenStatePaths(stored).get(byKey('replicas').id)).toBe(
    'cluster/checkout.yaml/spec/replicas'
  );
});

it('lists single values beside sections, so nothing committed is left out', () => {
  const only = { trip: { title: 'Kyoto', budget: { total: 'A$4,700' } } };
  expect(outline(buildStateDirectory(rows(only)))).toEqual(['title', 'budget']);
});

it('shows content without files as one YAML file', () => {
  const trip = rows({ trip: { title: 'Kyoto', budget: { total: 'A$4,700' } } });
  expect(outline(buildStateFiles(trip, 'Holidays'))).toEqual(['trip.yaml']);
  expect(outline(buildStateFiles(rows({ a: { x: 1 }, b: { y: 2 } }), 'Holidays'))).toEqual([
    'Holidays.yaml',
  ]);
  const files = rows({ app: { 'web.yaml': { port: 80 } } });
  expect(outline(buildStateFiles(files, 'Shop'))).toEqual([['app/', ['web.yaml']]]);
  expect(buildStateFiles([], 'Shop')).toEqual([]);
});
