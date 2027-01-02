import { describe, expect, it } from 'vitest';
import { chooseMerge } from '../merge-choices';
import { mergeParagraphs } from '../merge-text';
import type { SemanticContent } from '../types';

const text = (...paragraphs: string[]) => paragraphs.join('\n\n');
const base = text('One.', 'Two.', 'Three.', 'Four.');

describe('mergeParagraphs', () => {
  it('joins edits of different paragraphs, also next to each other', () => {
    expect(
      mergeParagraphs(base, text('ONE.', 'Two.', 'Three.', 'Four.'), text('One.', 'TWO.', 'Three.'))
    ).toBe(text('ONE.', 'TWO.', 'Three.'));
  });

  it('joins a new, a removed and a rewritten paragraph that do not touch', () => {
    expect(
      mergeParagraphs(
        base,
        text('Zero.', 'One.', 'Two.', 'Three.', 'Four.'),
        text('One.', 'Two.', 'Four.')
      )
    ).toBe(text('Zero.', 'One.', 'Two.', 'Four.'));
  });

  it('takes the same edit once', () => {
    const both = text('One.', 'Two!', 'Three.', 'Four.');
    expect(mergeParagraphs(base, both, both + '\n')).toBe(both + '\n');
  });

  it.each([
    [
      'the same paragraph',
      text('One.', 'A.', 'Three.', 'Four.'),
      text('One.', 'B.', 'Three.', 'Four.'),
    ],
    ['two new paragraphs in one place', base + '\n\nA.', base + '\n\nB.'],
    [
      'a removed paragraph next to a rewritten one',
      text('One.', 'Three.', 'Four.'),
      text('One.', 'Two.', 'THREE.', 'Four.'),
    ],
    [
      'two ways to write an empty line',
      base.replaceAll('\n\n', '\n\n\n'),
      text('ONE.', 'Two.', 'Three.', 'Four.'),
    ],
  ])('leaves %s to a person', (_, source, target) => {
    expect(mergeParagraphs(base, source, target)).toBeUndefined();
  });

  it('leaves a text with one paragraph to a person', () => {
    expect(mergeParagraphs('a b c', 'A b c', 'a b C')).toBeUndefined();
  });

  it('gives the same result from both sides, and never loses or repeats an edit', () => {
    let seed = 7;
    const random = (limit: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % limit;
    };
    let joined = 0;
    for (let run = 0; run < 2000; run++) {
      const words = Array.from({ length: 2 + random(6) }, () => 'p' + random(5));
      const edit = (side: string) =>
        words.flatMap(
          (word, index) =>
            [[word], [word], [word], [word], [`${side}${index}`], [], [word, `${side}+${index}`]][
              random(7)
            ]
        );
      const [source, target] = [edit('s'), edit('t')];
      if (!source.length || !target.length) continue;
      const result = mergeParagraphs(text(...words), text(...source), text(...target));
      expect(mergeParagraphs(text(...words), text(...target), text(...source))).toBe(result);
      if (result === undefined) continue;
      joined++;
      const added = (list: string[]) => list.filter((word) => /^[st]/.test(word)).sort();
      expect(added(result.split('\n\n'))).toEqual(added([...source, ...target]));
    }
    expect(joined).toBeGreaterThan(200);
  });
});

it('shows a joined text as a change of the branch, next to what the target says now', () => {
  const content = (body: string): SemanticContent => ({
    trees: [{ key: 'page', slots: { body }, children: [] }],
    relations: [],
  });
  const source = text('One.', 'Two.', 'Three.', 'FOUR.');
  const target = text('ONE.', 'Two.', 'Three.', 'Four.');
  const joined = text('ONE.', 'Two.', 'Three.', 'FOUR.');
  const merged = chooseMerge(content(base), content(source), content(target));
  expect(merged.unresolved).toEqual([]);
  expect(merged.changes).toMatchObject([
    { path: '/body', from: 'source', conflict: false, base: target, source: joined },
  ]);
  expect(merged.trees[0].slots.body).toBe(joined);
});
