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
  [false, 'false'],
])('reads %j as a whole value', (value, text) => {
  expect(plain(value, 'markdown')).toContain(text);
  expect(plain(value, 'html')).toContain(text);
});

it('gives every topic the same plain page, with values exactly as they are', () => {
  const page = plain(
    {
      settings: {
        title: 'API settings',
        open_questions: ['Who runs it?'],
        server: { port: 27017, timeoutMs: 30000, 'log-level': 'info', tls: true },
        jobs: [{ at: '02:00', name: 'Backup' }],
        story: 'One line.\n\nAnother line.',
      },
    },
    'html',
    'api-settings'
  );
  expect(page).toContain('<h1 dir="auto">API settings</h1>');
  expect(page).toContain('<h2 id="s1" dir="auto">Server</h2>');
  expect(page).not.toContain('<nav>');
  for (const name of ['Open questions', 'Port', 'timeoutMs', 'log-level']) {
    expect(page).toContain(`<dt dir="auto">${name}</dt>`);
  }
  for (const value of ['27017', '30000', 'true', 'One line.\n\nAnother line.']) {
    expect(page).toContain(`>${value}<`);
  }
  expect(page.indexOf('Backup')).toBeLessThan(page.indexOf('02:00'));
  expect(plain({ title: null, people: 5 }, 'html', 'Trip')).toContain('<h1 dir="auto">Trip</h1>');
});

it('compares entries of one shape in a table, and lists others one by one', () => {
  const day = (title: string, cost: number) => ({ title, cost, with: ['Mia'] });
  const page = plain({ trip: { days: { one: day('Temples', 40), two: day('River', 9) } } }, 'html');
  expect(page.match(/<th scope="row" dir="auto">(One|Two)<\/th>/g)).toHaveLength(2);
  expect(page.indexOf('>Title</th>')).toBeLessThan(page.indexOf('>Cost</th>'));
  for (const value of ['Temples', '40', 'River', '9']) expect(page).toContain(`>${value}<`);

  const list = [day('Temples', 40), day('River', 9)];
  expect(plain({ list }, 'html')).toContain('<table>');
  for (const other of [{ title: 'Alone' }, { ...day('Long', 1), title: 'x'.repeat(61) }])
    expect(plain({ list: [...list, other] }, 'html')).not.toContain('<table>');
});

it('opens web addresses only, and never as markup', () => {
  const page = plain(
    {
      a: 'See https://example.com/a?b=1&c=2.',
      b: 'javascript:alert(1)',
      c: 'https://x.test/"onmouseover="alert(1)',
    },
    'html'
  );
  expect(page).toContain(
    'See <a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">https://example.com/a?b=1&amp;c=2</a>.'
  );
  expect(page.match(/<a /g)).toHaveLength(2);
  expect(page).not.toContain('"onmouseover');
});

it('starts a page of four parts or more with links to them', () => {
  const part = { note: 'x' };
  const page = plain({ who: part, where: part, when: part, why: part }, 'html');
  for (const [, id] of page.matchAll(/<a href="#(s\d)"/g)) expect(page).toContain(`<h2 id="${id}"`);
  expect(page.match(/<a href="#s\d"/g)).toHaveLength(4);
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
  expect(page.match(/>1<\/span>/g)).toHaveLength(2);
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

it.each(['markdown', 'html'])('writes %s in the order it is given, and else by name', (format) => {
  const state = createRepositorySemanticState({
    trees: [{ key: 'story', slots: { opening: 'Dawn', ending: 'Dusk' }, children: [] }],
    relations: [],
  });
  const commit: CommitV2 = {
    schema: 't3x/commit/v2',
    parents: [],
    decision: { kind: 'statement', schema: 't3x/statement/v1', digest: `sha256:${'a'.repeat(64)}` },
    result: describeProtocolObject(state),
  };
  const commitDigest = describeProtocolObject(commit).digest;
  const openingFirst = (document: unknown) => {
    const copy = structuredClone(document) as {
      content: { trees: { slots: Record<string, unknown> }[] };
    };
    const { opening, ending } = copy.content.trees[0]!.slots;
    copy.content.trees[0]!.slots = { opening, ending };
    return copy;
  };
  const write = (arrange?: typeof openingFirst) =>
    exportCommittedState({ commit, commitDigest, state, format, arrange });
  const byName = write();
  const asWritten = write(openingFirst);
  expect(byName.content.indexOf('Dusk')).toBeLessThan(byName.content.indexOf('Dawn'));
  expect(asWritten.content.indexOf('Dawn')).toBeLessThan(asWritten.content.indexOf('Dusk'));
  expect(asWritten.sourceState).toEqual(byName.sourceState);
});
