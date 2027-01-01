import type { DraftDocument } from '@t3x-dev/application';
import { resolveNativeYOpsPath } from '@t3x-dev/core';
import { describe, expect, it } from 'vitest';
import {
  documentChanges,
  outlineDocument,
  RESULT_CHARS,
  readPart,
  searchDocument,
} from '../lib/workspace-assistant/document-parts';

const node = (key: string, slots: object, children: unknown[] = []) => ({ key, slots, children });
const paragraph = (n: number) => `Paragraph ${n}. ${'The service keeps every record. '.repeat(12)}`;
const handbook = {
  domain: 't3x.dev/semantic-content',
  version: 1,
  content: {
    trees: [
      node('handbook', { title: 'Operations handbook' }, [
        node(
          'chapters',
          {},
          Array.from({ length: 120 }, (_, n) =>
            node(`chapter-${n}`, {
              title: `Chapter ${n}`,
              body: n === 87 ? `${paragraph(n)}Refunds close after 45 days.` : paragraph(n),
            })
          )
        ),
      ]),
    ],
    relations: [],
  },
} as unknown as DraftDocument;
type Shown = { path: string; value?: unknown; characters?: number };

describe('parts of a large document', () => {
  it('outlines every part within its budget, with paths that read back the same part', () => {
    const outline = outlineDocument(handbook, '', 12_000) as Shown[];
    expect(JSON.stringify(outline).length).toBeLessThanOrEqual(12_100);
    expect(outline.length).toBeGreaterThan(4);
    for (const { path, value, characters } of outline) {
      const part = resolveNativeYOpsPath(handbook, path);
      if (value === undefined) expect(JSON.stringify(part)).toHaveLength(characters!);
      else expect(part).toEqual(value);
    }
  });

  it('reaches every item of a list that does not fit in one outline', () => {
    const list = 'content/trees/[key=handbook]/children/[key=chapters]/children';
    const paths: string[] = [];
    let from: number | undefined = 0;
    while (from !== undefined) {
      const page = readPart(handbook, list, from, 4_000) as {
        outline: Shown[];
        nextFrom?: number;
      };
      expect(JSON.stringify(page).length).toBeLessThan(5_000);
      paths.push(...page.outline.map(({ path }) => path));
      from = page.nextFrom;
    }
    expect(paths).toEqual(Array.from({ length: 120 }, (_, n) => `${list}/[key=chapter-${n}]`));
  });

  it('reads a long text stretch by stretch without losing a character', () => {
    const text = '合同"条款"\n'.repeat(6_000);
    let read = '';
    let from: number | undefined = 0;
    while (from !== undefined) {
      const part = readPart({ text }, 'text', from) as { text: string; nextFrom?: number };
      expect(JSON.stringify(part).length).toBeLessThan(RESULT_CHARS);
      read += part.text;
      from = part.nextFrom;
    }
    expect(read).toBe(text);
  });

  it('finds the one place that holds the words, whatever the size of the document', () => {
    const { matches, total } = searchDocument(handbook, 'refunds CLOSE');
    expect(total).toBe(1);
    expect(matches[0]!.text).toContain('Refunds close after 45 days.');
    expect(resolveNativeYOpsPath(handbook, matches[0]!.path)).toContain('Refunds close');
    const all = searchDocument(handbook, 'every record');
    expect(all).toMatchObject({ total: 120, nextFrom: 20 });
    expect(searchDocument(handbook, 'every record', 20).matches[0]).not.toEqual(all.matches[0]);
  });

  it('gives exact paths for names that need quoting and for repeated keys', () => {
    const document = {
      'db/prod': 'x'.repeat(300),
      '[odd]': 'y'.repeat(300),
      'say "hi"/\\': 'z'.repeat(300),
      items: [
        { key: 'same', text: 'a'.repeat(300) },
        { key: 'same', text: 'b'.repeat(300) },
        { key: 'x]y', text: 'c'.repeat(300) },
      ],
    };
    const shown = outlineDocument(document, '') as Shown[];
    const firsts = shown.flatMap(({ path, characters }) =>
      characters ? [String(resolveNativeYOpsPath(document, path))[0]] : []
    );
    expect(firsts).toEqual(['x', 'y', 'z', 'a', 'b', 'c']);
  });

  it('says that a path holds nothing instead of returning an empty result', () => {
    expect(readPart(handbook, 'content/nothing')).toEqual({
      path: 'content/nothing',
      missing: true,
    });
  });
});

describe('what differs between two versions', () => {
  const list = (...items: Array<[string, string]>) => ({
    children: items.map(([key, note]) => ({ key, slots: { note } })),
  });
  it('matches items by key, so a new first item does not read as a change of every other', () => {
    expect(
      documentChanges(list(['a', 'x'], ['b', 'y']), list(['c', 'z'], ['a', 'x'], ['b', 'w']))
    ).toEqual({
      changes: [
        { path: 'children/[key=c]', after: { key: 'c', slots: { note: 'z' } } },
        { path: 'children/[key=b]/slots/note', before: 'y', after: 'w' },
      ],
      total: 2,
    });
  });
  it('opens a long new part, shows a removed one and reads on', () => {
    const items = Array.from({ length: 300 }, (_, n): [string, string] => [
      `k${n}`,
      'x'.repeat(90),
    ]);
    const first = documentChanges({}, list(...items));
    expect(first.total).toBe(300);
    expect(first.changes[0]!.path).toBe('children/[key=k0]');
    const seen = [...first.changes];
    for (let from = first.nextFrom; from; ) {
      const page = documentChanges({}, list(...items), from);
      seen.push(...page.changes);
      from = page.nextFrom;
    }
    expect(new Set(seen.map(({ path }) => path)).size).toBe(300);
    expect(documentChanges({ a: 1, b: [] }, { b: {} }).changes).toEqual([
      { path: 'b', before: [], after: {} },
      { path: 'a', before: 1 },
    ]);
    expect(documentChanges(list(...items), list(...items)).total).toBe(0);
  });
});
