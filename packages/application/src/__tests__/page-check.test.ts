import { expect, it } from 'vitest';
import { writeFact } from '../repository/factNotes';
import { checkLinks, checkPage, valueAt } from '../repository/pageCheck';

const note = { lines: ['Budget › Total', 'Committed by Dana'], quote: 'Another 15 thousand' };
const document = {
  budget: { total: 195000, share: 1234.5 },
  days: ['Temples', 'Food market'],
  stay: { hotel: 'Ryokan', nights: 4000 },
  text: 'First line\r\nsecond & <last>',
  ready: false,
};
const page = (...values: string[]) =>
  `<!doctype html><body><h1>Plan</h1>${values.map((value, i) => `<p>${writeFact(value, note, i)}</p>`).join('')}</body>`;

it('reads each value back in every way a design may write it', () => {
  const places = [
    ['budget', 'total'],
    ['budget', 'total'],
    ['budget', 'share'],
    ['days'],
    ['days', '1'],
    ['stay'],
    ['text'],
    ['ready'],
  ];
  const html = page(
    '195000',
    '195,000',
    '1,234.5',
    'Temples, Food market',
    'Food market',
    'hotel: Ryokan, nights: 4,000',
    'First line<br>second &amp; &lt;last&gt;',
    'false'
  );
  expect(checkPage(html, document, places)).toEqual({ total: 8, matched: 8, different: [] });
});

it('names every value that says something else, is missing or was added', () => {
  const total = ['budget', 'total'];
  expect(checkPage(page('195,001'), document, [total])).toEqual({
    total: 1,
    matched: 0,
    different: [{ place: total, shown: '195,001', approved: '195000' }],
  });
  expect(checkPage(page('19,5000'), document, [total]).matched).toBe(0);
  expect(checkPage(page('195000'), document, [total, ['ready']]).different).toEqual([
    { place: ['ready'], shown: null, approved: 'false' },
  ]);
  expect(checkPage(page('195000', '7'), document, [total]).different).toEqual([
    { place: [], shown: '7', approved: null },
  ]);
  expect(checkPage(page('x'), document, [['gone']]).different[0]).toMatchObject({ approved: null });
});

it('follows every link and names the ones that lead to another value', () => {
  const line = (...place: string[]) =>
    `/mia/trip?line=${encodeURIComponent(JSON.stringify(place))}`;
  const fact = (value: string, href: string) =>
    writeFact(value, { lines: ['Field'], links: [{ href, text: 'See in YAML' }] }, 1);
  const behind = (href: string) =>
    valueAt(document, JSON.parse(new URL(href, 'https://t3x.local').searchParams.get('line')!));
  const total = ['budget', 'total'];
  const html = fact('195,000', line(...total)) + fact('195,000', line('budget', 'share'));
  expect(checkLinks(html, [total, total], behind)).toEqual({
    total: 2,
    matched: 1,
    different: [{ place: total, href: line('budget', 'share') }],
  });
  expect(checkLinks(fact('false', line('gone')), [['ready']], behind).matched).toBe(0);
});
