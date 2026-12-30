import { createRepositorySemanticState, createYOpsState } from '@t3x-dev/core';
import {
  type CommitV2,
  describeProtocolObject,
  type ProtocolValue,
  type State,
} from '@t3x-dev/transition';
import { expect, it } from 'vitest';
import { exportCommittedState, StateExportFormatError } from '../repository/exportState';

function render(state: State, format: string, title = 'Kyoto trip') {
  const commit: CommitV2 = {
    schema: 't3x/commit/v2',
    parents: [],
    decision: { kind: 'statement', schema: 't3x/statement/v1', digest: `sha256:${'a'.repeat(64)}` },
    result: describeProtocolObject(state),
  };
  const commitDigest = describeProtocolObject(commit).digest;
  return exportCommittedState({ commit, commitDigest, state, format, title });
}
const plain = (value: ProtocolValue, format: string, title?: string) =>
  render(createYOpsState(value), format, title).content;

const trip = {
  people: 5,
  days: ['Temples', 'Food'],
  stays: [{ hotel: 'Family room', nights: 3 }],
  budget: { limit: 3900, currency: 'A$' },
  notes: null,
};

it('writes Markdown a person can read, with the version it came from', () => {
  const file = render(createYOpsState(trip), 'markdown');
  expect(file.content).toBe(`# Kyoto trip

- **days:**
  - Temples
  - Food
- **notes:** _not set_
- **people:** 5
- **stays:**
  - **hotel:** Family room, **nights:** 3

## budget

- **currency:** A$
- **limit:** 3900

---

Approved version ${file.sourceCommit.digest.slice(7, 14)}
`);
  expect(file).toMatchObject({
    format: 'markdown',
    scope: 'document',
    mimeType: 'text/markdown',
    serialization: 't3x.markdown-document/v1',
  });
  expect(file.filename).toMatch(/^document-[0-9a-f]{12}\.md$/);
  expect(render(createYOpsState(trip), 'markdown')).toEqual(file);
});

it('keeps text that looks like Markdown as text', () => {
  const content = plain(
    { snake_case: '# not a title\n1. *star* [x](javascript:alert(1)) <b>\n\n_quiet_ keep_this' },
    'markdown'
  );
  expect(content).toContain(
    '- **snake_case:** \\# not a title\\\n  1\\. \\*star\\* \\[x\\](javascript:alert(1)) \\<b>\n\n  \\_quiet\\_ keep_this'
  );
});

it('writes a page with no script or outside request, and escapes every name and value', () => {
  const attack = '</style><script>alert(1)</script><img src=x onerror="alert(1)">';
  const content = plain(
    { [attack]: attack, list: [attack], group: { [attack]: 1 } },
    'html',
    attack
  );
  expect(content).not.toMatch(/<script|<img|<\/style><|src=x onerror="/);
  expect(content.match(/<\/style>/g)).toHaveLength(1);
  expect(content).toContain("default-src 'none'; style-src 'unsafe-inline'");
  expect(content).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
});

it('shows relations and two entries with one name, which a plain YAML file cannot hold', () => {
  const state = createRepositorySemanticState({
    trees: [
      { key: 'hotel', slots: { name: 'Sakura' }, children: [] },
      { key: 'dinner', slots: { seats: 5 }, children: [{ key: 'seats', slots: {}, children: [] }] },
    ],
    relations: [{ from: 'dinner', to: 'hotel', type: 'near' }],
  });
  const markdown = render(state, 'markdown').content;
  expect(markdown).toContain('## hotel\n\n- **name:** Sakura');
  expect(markdown).toContain('- **seats:** 5\n\n### seats\n\n_empty_');
  expect(markdown).toContain('## Relations\n\n- dinner → near → hotel');
  const page = render(state, 'html').content;
  expect(page).toContain('<li>dinner → near → hotel</li>');
});

it.each([
  [{}, 'No fields in this version.'],
  ['hello', 'hello'],
  [['a', 'b'], 'a'],
  [false, 'false', '>No<'],
])('reads %j as a whole value', (value, text, onPage = text) => {
  expect(plain(value, 'markdown')).toContain(text);
  expect(plain(value, 'html')).toContain(onPage);
});

it('gives every page one look that follows the shape of the values', () => {
  const page = plain(
    {
      plan: {
        title: 'Harbour ferry app',
        tagline: 'Know before you go',
        budget: { total: 195000, build: 119000 },
        open_questions: ['Who answers riders on weekends?', 'Which routes come first?'],
        steps: {
          beta: { title: 'Beta', sequence: 2, date: '22 March' },
          alpha: { title: 'Prototype', sequence: 1, date: '1 February' },
        },
        prices: { house: { price: 18 }, dark: { price: 21 } },
      },
    },
    'html',
    'Ferry-app-launch'
  );
  expect(plain({ title: null, people: 5 }, 'html', 'Trip')).toContain('<h1 dir="auto">Trip</h1>');
  const words = page.replace(/<style>.*<\/style>/s, '').replace(/<[^>]+>/g, '|');
  expect(page).toContain('<h1 dir="auto">Harbour ferry app</h1>');
  expect(words).toContain('Ferry app launch · Plan');
  expect(words).toContain('Know before you go');
  expect(words).toContain('Open questions');
  expect(page).toContain('class="facts large"');
  expect(page).toContain('class="cards"');
  expect(words.indexOf('Prototype')).toBeLessThan(words.indexOf('Beta'));
  // The space between thousands is drawn, so the text of the page is the exact number.
  expect(page.replace(/<\/?b>/g, '')).toContain('<span class="n">195000</span>');
});

it('keeps every value of the version on the page', () => {
  const value = {
    order: 3,
    title: '',
    name: 'Two names',
    empty: { list: [], group: {} },
    items: [{ name: 'One', order: 'first' }, { name: 'Two', order: 'second' }, 'loose'],
    same: [
      { order: 1, a: 'x1' },
      { order: 1, a: 'x2' },
    ],
    long: 'A sentence that is much longer than any short fact could ever be on the page.',
  };
  const page = plain(value, 'html');
  for (const text of [
    'Two names',
    'empty list',
    'One',
    'first',
    'Two',
    'second',
    'loose',
    'x1',
    'x2',
    value.long,
  ]) {
    expect(page).toContain(`>${text}<`);
  }
  expect(page.match(/<span class="n">1<\/span>/g)).toHaveLength(2);
});

it('never passes a readable file off as the full State', () => {
  const state = createYOpsState(trip);
  const file = render(state, 'markdown');
  expect(file.scope).toBe('document');
  const commit = {
    schema: 't3x/commit/v2' as const,
    parents: [],
    decision: {
      kind: 'statement' as const,
      schema: 't3x/statement/v1' as const,
      digest: `sha256:${'a'.repeat(64)}` as const,
    },
    result: describeProtocolObject(state),
  };
  expect(() =>
    exportCommittedState({
      commit,
      commitDigest: describeProtocolObject(commit).digest,
      state,
      format: 'markdown',
      scope: 'full-state-value',
    })
  ).toThrow(StateExportFormatError);
});
