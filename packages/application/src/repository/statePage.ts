import type { State } from '@t3x-dev/transition';
import {
  escapeHtml,
  isRecord,
  placeholder,
  readState,
  type Section,
  type Value,
  versionLine,
} from './readableState';

/**
 * The page every project has before anyone designs one. It never guesses what a project is about.
 * The shape of the values decides the look: short facts stand side by side, alike entries become
 * cards, entries with an order become steps, and long text reads as text.
 */
type Field = Section['fields'][number];

const HEADLINE = /^(title|name)$/i;
const LEAD = /^(tagline|subtitle|summary|description)$/i;
const ENTRY_NAME = /^(title|name|label)$/i;
const ORDER = /^(order|sequence|position|step|rank)$/i;
const DATE = /^(date|day|when|time)$/i;

/** "open_questions" reads as "Open questions", and "prd" as "PRD". */
function label(name: string) {
  const words = name
    .replace(/_+/g, ' ')
    .replace(/(\p{Ll})(\p{Lu})/gu, (_, end, start) => `${end} ${start.toLowerCase()}`)
    .trim();
  if (/^[b-df-hj-np-tv-xz]{2,4}$/.test(words)) return words.toUpperCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const text = (value: string) => `<span class="v" dir="auto">${escapeHtml(value)}</span>`;

/** Space between thousands is only drawn, so copying gives the exact number. */
function number(value: number) {
  const written = String(value);
  if (!/^-?\d{5,}(\.\d+)?$/.test(written)) return escapeHtml(written);
  return written.replace(/\d(?=(\d{3})+(\.|$))/g, (digit, _group, _end, at) =>
    written.includes('.') && at > written.indexOf('.') ? digit : `<b>${digit}</b>`
  );
}

function scalar(value: Exclude<Value, object> | null) {
  const empty = placeholder(value);
  if (empty) return `<span class="none">${empty}</span>`;
  if (typeof value === 'number') return `<span class="n">${number(value)}</span>`;
  if (typeof value === 'boolean') return `<span class="v">${value ? 'Yes' : 'No'}</span>`;
  return text(String(value));
}

const isShort = (value: Value, limit = 32) =>
  value === null ||
  (typeof value !== 'object' && String(value).length <= limit && !String(value).includes('\n'));

const toSection = (value: { [key: string]: Value }): Section => ({
  name: '',
  fields: Object.entries(value).filter((field): field is Field => !isRecord(field[1])),
  sections: Object.entries(value).flatMap(([name, item]) =>
    isRecord(item) ? [{ ...toSection(item), name }] : []
  ),
});

function list(value: Value[]): string {
  if (value.length > 1 && value.every(isRecord)) {
    return entries(value.map(toSection));
  }
  if (
    value.length > 1 &&
    value.every((item) => item !== '' && item !== null && isShort(item, 18))
  ) {
    return `<ul class="tags">${value.map((item) => `<li>${scalar(item as string)}</li>`).join('')}</ul>`;
  }
  return `<ul class="rows">${value.map((item) => `<li>${any(item)}</li>`).join('')}</ul>`;
}

function any(value: Value): string {
  if (value === null || typeof value !== 'object') return scalar(value);
  const empty = placeholder(value);
  if (empty) return `<span class="none">${empty}</span>`;
  return Array.isArray(value) ? list(value) : body(toSection(value), 4);
}

const pair = ([name, value]: Field) =>
  `<div><dt>${escapeHtml(label(name))}</dt><dd>${any(value)}</dd></div>`;

function fields(all: Field[]) {
  const facts = all.filter(([, value]) => isShort(value));
  const rest = all.filter(([, value]) => !isShort(value));
  // Large type is for facts that are short enough to be read at a glance.
  const figures = facts.filter(([, value]) => /\d/.test(String(value))).length;
  const large =
    facts.length > 1 &&
    figures * 2 >= facts.length &&
    facts.every(([, value]) => isShort(value, 14));
  return [
    facts.length
      ? `<dl class="facts${large ? ' large' : ''}">${facts.map(pair).join('')}</dl>`
      : '',
    rest.length ? `<dl class="texts">${rest.map(pair).join('')}</dl>` : '',
  ].join('');
}

const pick = (section: Section, name: RegExp) =>
  section.fields.find(
    ([key, value]) => name.test(key) && isShort(value, 90) && value !== '' && value !== null
  );

const isWords = ([key, value]: Field) =>
  typeof value === 'string' && value !== '' && isShort(value, 90) && !DATE.test(key);

function orderOf(section: Section) {
  const value = section.fields.find(([key]) => ORDER.test(key))?.[1];
  return Number.isInteger(value) ? (value as number) : null;
}

/** Entries of one kind, such as milestones, share at least one field. */
function areAlike(sections: Section[]) {
  const [first, ...others] = sections.map(({ fields }) => fields.map(([key]) => key));
  return others.length > 0 && first!.some((key) => others.every((keys) => keys.includes(key)));
}

function entries(sections: Section[]) {
  const orders = sections.map(orderOf);
  const ordered = orders.every((order) => order !== null) && new Set(orders).size === orders.length;
  const sorted = ordered
    ? [...sections].sort((one, other) => orderOf(one)! - orderOf(other)!)
    : sections;
  const cards = sorted.map((section) => {
    // Items of a list have no name of their own, so their first words stand in for one.
    const title =
      pick(section, ENTRY_NAME) ?? (section.name ? undefined : section.fields.find(isWords));
    const date = pick(section, DATE);
    const used = [title, date, ordered && section.fields.find(([key]) => ORDER.test(key))];
    const above = section.name || (title && !ENTRY_NAME.test(title[0]) ? title[0] : '');
    const kicker = title && above ? escapeHtml(label(above)) : '';
    const heading = title ? scalar(title[1] as string) : escapeHtml(label(section.name));
    const rest = { ...section, fields: section.fields.filter((field) => !used.includes(field)) };
    return `<li>${ordered ? `<span class="step">${orderOf(section)}</span>` : ''}<div>${
      kicker || date
        ? `<p class="kicker">${[kicker, date && scalar(date[1] as string)].filter(Boolean).join('<i></i>')}</p>`
        : ''
    }${heading ? `<h4>${heading}</h4>` : ''}${body(rest, 4)}</div></li>`;
  });
  return `<${ordered ? 'ol class="steps"' : 'ul class="cards"'}>${cards.join('')}</${ordered ? 'ol' : 'ul'}>`;
}

function body(section: Section, depth: number): string {
  const parts = [section.fields.length ? fields(section.fields) : ''];
  if (areAlike(section.sections)) parts.push(entries(section.sections));
  else
    for (const child of section.sections) {
      const level = Math.min(depth, 5);
      parts.push(
        `<section class="inner"><h${level}>${escapeHtml(label(child.name))}</h${level}>${body(child, depth + 1) || NOTHING}</section>`
      );
    }
  return parts.join('');
}

const NOTHING = '<p class="none">empty</p>';

function row(name: string, content: string) {
  return `<section class="row${name ? '' : ' wide'}">${name ? `<h2>${escapeHtml(name)}</h2>` : ''}<div>${content}</div></section>`;
}

/** The T3X blocks, drawn in the file itself so that the page asks nothing of the network. */
const ART = `<svg class="art" viewBox="-1.5 -1.5 17 17" fill="none" aria-hidden="true"><defs><radialGradient id="glow" gradientUnits="userSpaceOnUse" cx="8.5" cy="5.5" r="10"><stop stop-color="#ffab2e" stop-opacity=".55"/><stop offset=".35" stop-color="#ffab2e" stop-opacity=".16"/><stop offset="1" stop-color="#ffab2e" stop-opacity="0"/></radialGradient><linearGradient id="glass" x1="1" y1="0" x2="0" y2="1"><stop stop-color="#4a515b"/><stop offset=".55" stop-color="#191c21"/></linearGradient><linearGradient id="edge" x1="1" y1="0" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".9"/><stop offset=".3" stop-color="#fff" stop-opacity=".22"/><stop offset=".7" stop-color="#fff" stop-opacity=".05"/><stop offset="1" stop-color="#fff" stop-opacity=".28"/></linearGradient><linearGradient id="block" x1="1" y1="0" x2="0" y2="1"><stop stop-color="#ffd584"/><stop offset="1" stop-color="#f59a0b"/></linearGradient></defs><circle cx="8.5" cy="5.5" r="10" fill="url(#glow)"/>${[
  [0, 3, 6, 5],
  [0, 8, 6, 6],
  [6, 8, 5, 6],
]
  .map(
    ([x, y, width, height]) =>
      `<rect x="${x! + 0.09}" y="${y! + 0.09}" width="${width! - 0.18}" height="${height! - 0.18}" rx=".13" fill="url(#glass)" stroke="url(#edge)" stroke-width=".05"/>`
  )
  .join(
    ''
  )}<rect x="6.09" y="3.09" width="4.82" height="4.82" rx=".13" fill="url(#block)" stroke="#fff" stroke-opacity=".7" stroke-width=".05"/></svg>`;

const STYLES = `
:root{color-scheme:light dark;--text:#17181b;--quiet:#62656d;--line:#e6e7ea;--dot:#a9adb6;--page:#fff;--soft:#f6f7f8}
@media(prefers-color-scheme:dark){:root{--text:#f2f3f5;--quiet:#a3a7b0;--line:#2b2e34;--dot:#6b707a;--page:#121417;--soft:#1a1d21}}
*{box-sizing:border-box}
body{margin:0;background:var(--page);color:var(--text);font:17px/1.6 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;overflow-wrap:anywhere;-webkit-font-smoothing:antialiased}
h1,h2,h3,h4,h5,p,dl,dd,ul,ol{margin:0;padding:0}
ul,ol{list-style:none}
.in{max-width:68rem;margin:0 auto;padding:0 clamp(1.25rem,5vw,3rem)}
header{position:relative;overflow:hidden;background:radial-gradient(circle farthest-side at 82% 10%,#262b32,#0c0e10 150%);color:#fff}
header .in{position:relative;display:flex;flex-direction:column;justify-content:flex-end;min-height:clamp(20rem,56vw,31rem);padding-top:4rem;padding-bottom:clamp(2rem,5vw,3.5rem)}
.art{position:absolute;top:0;right:max(-3rem,calc(50vw - 40rem));height:100%;aspect-ratio:1;overflow:visible}
header .words{position:relative;max-width:44rem}
.eyebrow{margin-bottom:1rem;color:#c3c7cf;font-size:.9375rem;font-weight:500}
h1{font-size:clamp(2.25rem,7vw,4.25rem);font-weight:680;line-height:1.04;letter-spacing:-.035em;text-wrap:balance;text-shadow:0 1px 24px rgb(12 14 16/.6)}
.lead{max-width:36rem;margin-top:1.25rem;color:#d9dce2;font-size:clamp(1.0625rem,2.4vw,1.3125rem);line-height:1.5;text-wrap:pretty}
.stamp{display:flex;align-items:center;gap:.5rem;margin-top:2rem;color:#c3c7cf;font-size:.875rem}
.stamp::before{width:.5rem;height:.5rem;border-radius:2px;background:linear-gradient(225deg,#ffd584,#f59a0b);content:""}
main{padding-block:clamp(1rem,4vw,2.5rem) clamp(3rem,8vw,6rem)}
.row{display:grid;grid-template-columns:minmax(0,13rem) minmax(0,1fr);gap:1.5rem 3rem;padding:clamp(2rem,5vw,3.25rem) 0}
.row+.row{border-top:1px solid var(--line)}
.wide{grid-template-columns:minmax(0,1fr)}
h2{font-size:1.375rem;font-weight:650;line-height:1.25;letter-spacing:-.02em}
h3,h4,h5{font-size:1.0625rem;font-weight:620;line-height:1.35;letter-spacing:-.01em}
.row>div>*+*,.inner>*+*,li>div>*+*{margin-top:1.75rem}
.inner>h3+*,.inner>h4+*,.inner>h5+*{margin-top:.875rem}
dt{color:var(--quiet);font-size:.875rem;line-height:1.4}
dd{margin-top:.25rem}
.facts{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,9.5rem),1fr));gap:1.75rem 1.5rem}
.facts dd{font-weight:550}
.large dd{font-size:clamp(1.5rem,3.4vw,2rem);font-weight:620;line-height:1.2;letter-spacing:-.025em}
.large .none{font-size:1.0625rem;letter-spacing:0}
.n{font-variant-numeric:tabular-nums;white-space:nowrap}
.n b{margin-right:.2em;font-weight:inherit}
.texts{display:grid;gap:1.75rem}
.texts dd{max-width:42rem}
.v{white-space:pre-wrap}
.none{color:var(--quiet);font-weight:400}
.rows>li{padding:.75rem 0 .75rem 1.5rem;border-top:1px solid var(--line);position:relative}
.rows>li:first-child{border-top:0}
.row>div>.rows:first-child{margin-top:-.75rem}
.rows>li::before{position:absolute;top:1.375rem;left:0;width:.4375rem;height:.4375rem;border-radius:2px;background:var(--dot);content:""}
.tags{display:flex;flex-wrap:wrap;gap:.5rem;padding-top:.25rem}
.tags>li{padding:.25rem .75rem;border:1px solid var(--line);border-radius:8px;background:var(--soft);font-size:.9375rem}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,17rem),1fr));gap:1rem}
.cards>li{padding:1.25rem 1.375rem;border:1px solid var(--line);border-radius:14px;background:var(--soft)}
:is(.cards,.steps) li>div>*+*{margin-top:1rem}
:is(.cards,.steps) .kicker+h4{margin-top:.25rem}
:is(.cards,.steps) .facts{grid-template-columns:repeat(auto-fill,minmax(min(100%,8rem),1fr));gap:1rem 1.5rem}
:is(.cards,.steps) .large dd{font-size:1.25rem}
:is(.cards,.steps) .rows>li{padding-block:.5rem;font-size:1rem}
:is(.cards,.steps) .rows>li::before{top:1.0625rem}
.kicker{display:flex;flex-wrap:wrap;align-items:center;gap:0 .5rem;color:var(--quiet);font-size:.875rem;line-height:1.5}
.kicker i{width:3px;height:3px;border-radius:50%;background:currentColor}
.steps>li{display:grid;grid-template-columns:2.25rem minmax(0,1fr);gap:1.25rem;position:relative;padding-bottom:2rem}
.steps>li:last-child{padding-bottom:0}
.steps>li:not(:last-child)::before{position:absolute;top:2.5rem;bottom:.25rem;left:1.125rem;width:1px;background:var(--line);content:""}
.step{display:grid;place-items:center;width:2.25rem;height:2.25rem;border:1px solid var(--line);border-radius:10px;background:var(--soft);font-size:.9375rem;font-weight:620;font-variant-numeric:tabular-nums}
@media(max-width:46rem){.row{grid-template-columns:minmax(0,1fr)}.art{right:calc(28vw - 16rem)}header .in{min-height:22rem}}
@media(min-width:36rem) and (max-width:64rem){.lead{max-width:50vw}}
@media(max-width:36rem){.art{opacity:.55}}
@media print{body{font-size:11pt}header{background:none;color:inherit}header .in{min-height:0;padding-top:0}.art{display:none}h1{text-shadow:none}.eyebrow,.lead,.stamp{color:var(--quiet)}.cards>li,.steps>li{break-inside:avoid}}
`.trim();

/** One file with no script, no outside request and every value escaped. */
export function renderStatePage(state: State, title: string, commitDigest: string) {
  const { root, relations } = readState(state);
  const above = [label(/\s/.test(title) ? title : title.replace(/(?<=\p{L})-(?=\p{L})/gu, ' '))];
  let main = root;
  // A level that holds only one group says nothing by itself, so its name moves to the top.
  while (!main.fields.length && main.sections.length === 1) {
    main = main.sections[0]!;
    if (main.name) above.push(label(main.name));
  }
  const headline = pick(main, HEADLINE);
  const lead = main.fields.find(
    ([key, value]) => LEAD.test(key) && typeof value === 'string' && value && isShort(value, 280)
  );
  const own = main.fields.filter((field) => field !== headline && field !== lead);
  const heading = headline ? String(headline[1]) : above.shift()!;
  const eyebrow = above.filter((name) => name !== heading).join(' · ');

  const parts: string[] = [];
  const bare = own.length === 1 && own[0]![0] === '';
  const lists = own.filter(([, value]) => Array.isArray(value) && value.length);
  const plain = own.filter((field) => !lists.includes(field));
  const others = lists.length + main.sections.length > 0;
  const hasFacts = plain.some(([, value]) => !placeholder(value));
  const facts = plain.length
    ? row(others ? (hasFacts ? 'At a glance' : 'Still open') : '', fields(plain))
    : '';
  if (bare) parts.push(row('', any(own[0]![1])));
  else if (hasFacts) parts.push(facts);
  if (areAlike(main.sections)) parts.push(row('', entries(main.sections)));
  else {
    // Fields have no order of their own, so the part that explains the rest goes first.
    const first = main.sections.filter(({ name }) => LEAD.test(name));
    for (const child of new Set([...first, ...main.sections])) {
      parts.push(row(label(child.name), body(child, 3) || NOTHING));
    }
  }
  if (!bare) for (const [name, value] of lists) parts.push(row(label(name), any(value)));
  if (!bare && !hasFacts && facts) parts.push(facts);
  if (relations.length) {
    parts.push(
      row(
        'Relations',
        `<ul class="rows">${relations
          .map(({ from, type, to }) => `<li>${[from, type, to].map(escapeHtml).join(' → ')}</li>`)
          .join('')}</ul>`
      )
    );
  }
  if (!parts.length && !headline && !lead) {
    parts.push('<p class="none">No fields in this version.</p>');
  }
  return `<!doctype html>
<html lang="und">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${STYLES}</style>
</head>
<body>
<header>${ART}<div class="in"><div class="words">${
    eyebrow ? `<p class="eyebrow" dir="auto">${escapeHtml(eyebrow)}</p>` : ''
  }<h1 dir="auto">${escapeHtml(heading)}</h1>${
    lead ? `<p class="lead" dir="auto">${escapeHtml(String(lead[1]))}</p>` : ''
  }<p class="stamp">${versionLine(commitDigest)}</p></div></div></header>
<main class="in">
${parts.join('\n')}
</main>
</body>
</html>
`;
}
