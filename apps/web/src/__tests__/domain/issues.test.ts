import { expect, it } from 'vitest';
import {
  aboutText,
  lastingPlace,
  newIssueHref,
  numberedWords,
  placeName,
} from '@/domain/project/issues';
import { repositoryLocation } from '@/domain/project/repositoryLocation';

it('names a value by its file and the place in it', () => {
  expect(placeName('trip_plan/bookings.yaml/hotel')).toBe('bookings.yaml › Hotel');
  expect(placeName('product/launch_date')).toBe('Product › Launch date');
  const about = { path: 'product/price', branch: 'main', commit: 'c' };
  expect(aboutText({ about: { ...about, value: 24 } })).toBe('Product › Price, 24');
  expect(aboutText({ about })).toBe('Product › Price');
  expect(aboutText({ about: null })).toBe('Whole project');
});

it('keeps an issue about an item of a list with the list', () => {
  const content = {
    trees: [{ key: 'trip.yaml', slots: { people: ['Mia', 'Tom'], end: '1' }, children: [] }],
    relations: [],
  };
  expect(lastingPlace(content, 'trip.yaml/people/0')).toBe('trip.yaml/people');
  expect(lastingPlace(content, 'trip.yaml/end')).toBe('trip.yaml/end');
});

it('links only the numbers that point at an issue or a pull request', () => {
  const numbers = (text: string) => numberedWords(text).flatMap(({ number }) => number ?? []);
  expect(numbers('Fixes #5, see (#12).')).toEqual(['5', '12']);
  expect(numbers('a#5 /#6 ##7 #0 #8x')).toEqual([]);
  expect(
    numberedWords('Fixes #5.')
      .map(({ text }) => text)
      .join('')
  ).toBe('Fixes #5.');
});

it('keeps the place of a new issue when the address is cleaned', () => {
  const href = newIssueHref('/a/b', { path: 'x/y z', branch: 'plan' });
  const [path, query] = href.split('?');
  expect(repositoryLocation('/a/b', path!.slice(4), query!)).toBe(href);
  expect(repositoryLocation('/a/b', '/issues/5', '')).toBe('/a/b/issues/5');
});
