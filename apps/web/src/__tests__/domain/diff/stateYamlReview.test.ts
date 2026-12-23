import type { SemanticContent } from '@t3x-dev/core';
import { describe, expect, it } from 'vitest';
import {
  alignStateYamlReview,
  buildStateYamlReview,
  stateYamlLinePaths,
} from '@/domain/diff/stateYamlReview';

const content = (slots: Record<string, unknown>) =>
  ({
    trees: [{ key: 'prd', slots, children: [] }],
    relations: [],
  }) as SemanticContent;

describe('State YAML review', () => {
  it('pads only the absent side and retains real line numbers after multiple insertions', () => {
    const rows = alignStateYamlReview(
      buildStateYamlReview(
        content({ b: 'stay', d: 'old', e: 'end' }),
        content({ a: 1, b: 'stay', c: 2, d: 'new', e: 'end' })
      )
    );
    const at = (key: string) => rows.find((row) => row.after?.path === 'prd/' + key);
    expect(at('a')?.before).toBeNull();
    expect(at('b')).toMatchObject({ before: { number: 2 }, after: { number: 3 } });
    expect(at('c')?.before).toBeNull();
    expect(at('d')).toMatchObject({ before: { number: 3 }, after: { number: 5 } });
    expect(at('e')).toMatchObject({ before: { number: 4 }, after: { number: 6 } });
  });

  it('does not pair unrelated fields, reorder either side or drop multiline content', () => {
    const lines = buildStateYamlReview(
      content({ obsolete: 'old', note: 'x\\ny\\nz' }),
      content({ added: 'new', note: 'x\\nz' })
    );
    const rows = alignStateYamlReview(lines);
    for (const { before, after } of rows) if (before && after) expect(before.path).toBe(after.path);
    for (const side of ['before', 'after'] as const) {
      expect(rows.flatMap((row) => (row[side] ? [row[side].text] : []))).toEqual(
        lines.filter((l) => l.kind !== (side === 'before' ? 'added' : 'removed')).map((l) => l.text)
      );
    }
  });

  it('maps repeated field names to their full path', () => {
    expect(stateYamlLinePaths('prd:\n  title: Root\n  summary:\n    title: Child')).toEqual([
      'prd',
      'prd/title',
      'prd/summary',
      'prd/summary/title',
    ]);
  });
  it('maps quoted keys, multiline values and sequence entries', () => {
    expect(
      stateYamlLinePaths(
        'prd:\n  "a: b": |\n    first\n    second\n  items:\n    - title: Entry\n      done: true'
      )
    ).toEqual([
      'prd',
      'prd/a: b',
      'prd/a: b',
      'prd/a: b',
      'prd/items',
      'prd/items/0/title',
      'prd/items/0/done',
    ]);
  });
  it('retains both the old and new value and unchanged context', () => {
    const lines = buildStateYamlReview(
      content({ title: 'Same', outcome: 'Old' }),
      content({ title: 'Same', outcome: 'New' })
    );
    expect(lines).toContainEqual({ text: '  title: Same', path: 'prd/title', kind: 'unchanged' });
    expect(lines).toContainEqual({ text: '  outcome: Old', path: 'prd/outcome', kind: 'removed' });
    expect(lines).toContainEqual({ text: '  outcome: New', path: 'prd/outcome', kind: 'added' });
  });
  it('retains paths of removed fields and added empty values', () => {
    const lines = buildStateYamlReview(
      content({ obsolete: { title: 'Gone' } }),
      content({ acceptance: [] })
    );
    expect(lines).toContainEqual({
      text: '    title: Gone',
      path: 'prd/obsolete/title',
      kind: 'removed',
    });
    expect(lines).toContainEqual({
      text: '  acceptance: []',
      path: 'prd/acceptance',
      kind: 'added',
    });
  });
  it('does not confuse an identical value moved into a different node', () => {
    const lines = buildStateYamlReview(
      content({ a: { title: 'Same' } }),
      content({ b: { title: 'Same' } })
    );
    expect(lines.filter((line) => line.text.includes('title:'))).toEqual([
      { text: '    title: Same', path: 'prd/a/title', kind: 'removed' },
      { text: '    title: Same', path: 'prd/b/title', kind: 'added' },
    ]);
  });
});
