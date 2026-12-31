import { createRepositorySemanticState, createYOpsState } from '@t3x-dev/core';
import {
  type CommitV2,
  describeProtocolObject,
  type ProtocolValue,
  type State,
} from '@t3x-dev/transition';
import { expect, it } from 'vitest';
import { fillPageDesign, PageDesignError, readPageDesign } from '../repository/pageDesign';

function fill(
  source: string,
  value: ProtocolValue | State,
  title = 'Kyoto trip',
  notes?: Parameters<typeof fillPageDesign>[0]['notes']
) {
  const state =
    value && typeof value === 'object' && 'codec' in value
      ? (value as State)
      : createYOpsState(value as ProtocolValue);
  const commit: CommitV2 = {
    schema: 't3x/commit/v2',
    parents: [],
    decision: { kind: 'statement', schema: 't3x/statement/v1', digest: `sha256:${'a'.repeat(64)}` },
    result: describeProtocolObject(state),
  };
  const commitDigest = describeProtocolObject(commit).digest;
  const page = fillPageDesign({
    commit,
    commitDigest,
    state,
    title,
    notes,
    design: readPageDesign(source),
  });
  return { ...page, body: page.html.split('<body>\n')[1]!.split('\n<footer')[0]!, commitDigest };
}
function problems(source: string) {
  try {
    readPageDesign(source);
  } catch (error) {
    if (error instanceof PageDesignError) return error.problems.join('\n');
    throw error;
  }
  return '';
}

const trip = {
  people: 5,
  ready: false,
  notes: null,
  budget: { limit: 3900, 'in/out': 'A$' },
  days: ['Temples', 'Food market'],
  stays: [
    { hotel: 'Family room and a single', nights: 3 },
    { hotel: 'Ryokan', nights: 4 },
  ],
};

it('fills values, lists and the project name from the committed version', () => {
  const page = fill(
    `<!doctype html><html><head><title>Mine</title><style>h1{color:red}</style></head><body>
<h1 class="big">{{@project}}</h1><p>{{people}} people, {{budget/in~1out}}{{ budget/limit }}</p>
<ul><li data-each="stays">{{#}}. {{./hotel}} <b>{{./nights}}</b></li></ul>
<i data-each="days">{{.}};</i><p data-if="notes">Note: {{notes}}</p></body></html>`,
    trip
  );
  expect(page.body.trim()).toBe(`<h1 class="big">Kyoto trip</h1><p>5 people, A$3900</p>
<ul><li>1. Family room and a single <b>3</b></li><li>2. Ryokan <b>4</b></li></ul>
<i>Temples;</i><i>Food market;</i>`);
  expect(page.html).toContain('<title>Kyoto trip</title>');
  expect(page.html).toContain(`Approved version ${page.commitDigest.slice(7, 14)}`);
  expect(page).toMatchObject({ missing: [], notShown: ['ready'], copied: [] });
});

it('says what a version lacks and what the design leaves out', () => {
  const page = fill('<p>{{people}} {{venue}}</p><p data-each="stays">{{./hotel}}</p>', trip);
  expect(page.body).toContain('5 <span>not set</span>');
  expect(page.missing).toEqual(['venue']);
  expect(page.notShown).toEqual([
    'budget/in~1out',
    'budget/limit',
    'days/*',
    'notes',
    'ready',
    'stays/*/nights',
  ]);
  expect(fill('<p>{{days}}</p>', trip).body).toBe('<p>Temples, Food market</p>');
});

it('never reads a value as page code or as another place', () => {
  const page = fill('<p>{{a}}</p><p>{{b}}</p>', {
    a: '<script>alert(1)</script>\n</style>&amp;',
    b: '{{secret}}',
    secret: 'hidden',
  });
  expect(page.body).toBe(
    '<p>&lt;script&gt;alert(1)&lt;/script&gt;<br>&lt;/style&gt;&amp;amp;</p><p>{{secret}}</p>'
  );
  expect(fill('<p>{{constructor}} {{__proto__/x}}</p>', { a: 1 }).missing).toEqual([
    'constructor',
    '__proto__/x',
  ]);
  expect(fill('<p>{{a}}</p>', { a: 1 }, '</title><script>').html).not.toContain('<script');
});

it.each([
  ['a script', '<script>x</script>', '<script>'],
  ['a script in a drawing', '<svg><script>x</script></svg>', '<script>'],
  [
    'a page inside a drawing',
    '<svg><foreignObject><p>x</p></foreignObject></svg>',
    'foreignObject',
  ],
  ['a frame', '<iframe src="x"></iframe>', '<iframe>'],
  ['a form', '<form><input></form>', '<form>'],
  ['a picture', '<img src="https://a.test/x.png">', '<img>'],
  ['a style sheet', '<link rel="stylesheet" href="x">', '<link>'],
  ['math', '<math><mi>x</mi></math>', '<math>'],
  ['a hidden template', '<template><b>x</b></template>', '<template>'],
  ['an event', '<p onclick="x()">x</p>', '"onclick"'],
  ['a link', '<a href="https://a.test">x</a>', '<a>'],
  ['a drawing that links out', '<svg><use href="https://a.test#x"/></svg>', '<use>'],
  ['a drawing filled from outside', '<svg><rect fill="url(https://a.test)"/></svg>', 'url()'],
  ['a value in an attribute', '<p class="{{a}}">x</p>', '"class" attribute'],
  ['a typed number', '<p>Only 7 nights</p>', '"7"'],
  ['a typed number for screen readers', '<p aria-label="7 nights">x</p>', '"7"'],
  ['a number in other digits', '<p>٧ nights</p>', 'is typed'],
  ['an item outside a list', '<p>{{./name}}</p>', 'data-each'],
  ['an open place', '<p>{{name</p>', 'not closed'],
  ['an empty place', '<p>{{ }}</p>', 'does not name'],
])('refuses %s', (_name, source, message) => {
  expect(problems(`<p>{{ok}}</p>${source}`)).toContain(message);
});

it.each([
  ['p{background:url(https://a.test)}', 'url()'],
  ['p{background:URL( "https://a.test" )}', 'url()'],
  ['p{background:u\\72l(x)}', 'cannot hold'],
  ['p{background:image-set("x.png" 1x)}', 'url()'],
  ['@import "https://a.test";', 'other files'],
  ['p::after{content:"7 nights"}', 'words or numbers'],
  ['p::after{content:" font: 7 nights"}', 'words or numbers'],
  ['p{font-family:"/*"}p::after{content:"7*/"}', 'cannot hold'],
  ['p{font-family:"\n;content:"7"}', 'words or numbers'],
  ['li{list-style-type:"Free "}', 'words or numbers'],
  [':root{--x:"seven"}p::after{content:var(--x)}', 'words or numbers'],
  ['/* open', 'cannot hold'],
])('refuses the style %s', (css, message) => {
  const found = problems(`<style>${css}</style><p>{{ok}}</p>`);
  expect(found).toContain(message);
});

it('allows ordinary styles and drawings', () => {
  const page = fill(
    `<style>@media(min-width:40rem){main{display:grid;grid-template-areas:"top side"}}
[class="a1"]{font-family:"Playfair 2",serif}li::before{content:"→ "}/* 7 */
p::before{content:""}p{color:red}p::after{content:''}</style>
<svg viewBox="0 0 10 10"><defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient></defs><path d="M0 0L9 9" pathLength="1" fill="url(#g)"/></svg><p style="width:50%">{{a}}</p>`,
    { a: 1 }
  );
  expect(page.body).toContain('<linearGradient id="g"><stop offset="0" stop-color="#fff"></stop>');
  expect(page.body).toContain('pathLength="1"');
  expect(page.body).toContain('<p style="width:50%">1</p>');
});

it('reports a value typed as words, because it would stay behind', () => {
  expect(fill('<h1>Family room and  a single</h1><p>{{people}}</p>', trip).copied).toEqual([
    'Family room and a single',
  ]);
});

it('limits the size of the source and of the filled page', () => {
  expect(problems('')).toContain('no places');
  expect(problems('x'.repeat(200_001))).toContain('larger than');
  expect(problems('<b>'.repeat(200) + '{{a}}')).toContain('deep');
  const items = Array.from({ length: 200 }, (_, index) => index);
  const nested = '<div data-each="a"><div data-each="a"><div data-each="a">{{.}}</div></div></div>';
  expect(() => fill(nested, { a: items })).toThrow('too large');
});

it('keeps the full path of a field when another group is added', () => {
  const trees = ['trip', 'packing'].map((key) => ({ key, slots: { people: 5 }, children: [] }));
  const relations = [{ from: 'trip', type: 'needs', to: 'packing' }];
  for (const content of [
    { trees: trees.slice(0, 1), relations: [] },
    { trees, relations },
  ]) {
    const page = fill('<p>{{trip/people}}</p>', createRepositorySemanticState(content));
    expect(page.body).toBe('<p>5</p>');
  }
});

it('repeats over named entries in the order of a field, and writes readable numbers', () => {
  const page = fill(
    '<p data-each="steps" data-sort="order">{{#}} {{./title}} {{./cost | number}};</p>',
    {
      steps: {
        beta: { title: 'Beta', order: 2, cost: 195000 },
        launch: { title: 'Launch', order: 10, cost: 1234.5 },
        prototype: { title: 'Prototype', order: 1, cost: 20 },
      },
    }
  );
  expect(page.body).toBe('<p>1 Prototype 20;</p><p>2 Beta 195,000;</p><p>3 Launch 1,234.5;</p>');
  expect(page.text).toBe('1 Prototype 20; 2 Beta 195,000; 3 Launch 1,234.5;');
  expect(page.facts[0]).toEqual(['steps', 'prototype', 'title']);
  expect(page.notShown).toEqual([]);
});

it('writes the names of fields, so nobody has to make up a title', () => {
  const book = {
    novel: {
      title: 'The Salt Road',
      chapter_1: { text: 'Dawn' },
      chapter_2: { text: 'Noon' },
      stops: ['Quay'],
      notes: '',
    },
  };
  const page = fill(
    '<h1>{{novel/title}}</h1><p data-each="novel">{{. | name}}: {{./text}}</p><p data-each="novel/stops">{{. | name}} {{.}}</p><p data-if="novel/notes">{{novel/notes}}</p><b>{{novel/chapter_1 | name}}</b>',
    book
  );
  expect(page.body).toBe(
    '<h1>The Salt Road</h1><p>Chapter 1: Dawn</p><p>Chapter 2: Noon</p><p>1 Quay</p><b>Chapter 1</b>'
  );
  expect(page).toMatchObject({ missing: [], notShown: [] });
  const targets = { app_rating: 4.5, riders: 12000 };
  expect(fill('<p data-each="targets">{{. | name}}: {{. | number}}</p>', { targets }).body).toBe(
    '<p>App rating: 4.5</p><p>Riders: 12,000</p>'
  );
  // A name alone does not show the value.
  expect(fill('<h1>{{novel/title | name}}</h1>', book).notShown).toContain('novel/title');
  expect(fill('<h1>{{novel/title}} {{novel/end | name}}</h1>', book).missing).toEqual([
    'novel/end',
  ]);
});

it('draws a bar from two values and keeps it inside its box', () => {
  const bar = (part: ProtocolValue) =>
    fill('<i style="height:8px" data-bar="part of whole"></i>{{whole}}', { part, whole: 200 }).body;
  expect(bar(119)).toBe('<i style="height:8px;width:59.5%"></i>200');
  expect(bar(900)).toContain('width:100%');
  expect(bar('many')).toContain('width:0%');
  expect(problems('<i data-bar="part"></i>{{whole}}')).toContain('data-bar needs two fields');
  expect(problems('{{whole | money}}')).toContain('unknown format');
});

it('writes a note for a value, safely, and never inside a drawing', () => {
  const notes = new Map([
    [
      '["people"]',
      {
        lines: ['people', 'Approved by <Mia>'],
        quote: 'Make it <b>7</b>',
        links: [{ href: '/mia/trip/history?commit="x"', text: 'See the change' }],
      },
    ],
  ]);
  const page = fill(
    '<h1>{{people}}</h1><svg><g>{{people}}</g></svg>',
    { people: 7 },
    'Trip',
    notes
  );
  expect(page.body.match(/class="t3x-fact"/g)).toHaveLength(1);
  expect(page.body).toContain('Approved by &lt;Mia&gt;');
  expect(page.body).toContain('“Make it &lt;b&gt;7&lt;/b&gt;”');
  expect(page.body).toContain('commit=&quot;x&quot;"');
  expect(page.body).toContain('<svg><g>7</g></svg>');
  expect(page.html).not.toContain('<script');
  expect(fill('{{people}}', { people: 7 }).html).not.toContain('t3x-');
});

it('keeps the names of the notes for T3X', () => {
  for (const design of [
    '<style>.t3x-note{display:none}</style>{{people}}',
    '<p class="t3x-fact">{{people}}</p>',
    '<p id="t3x">{{people}}</p>',
  ])
    expect(problems(design)).toContain('kept for the notes');
});
