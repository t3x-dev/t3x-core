import { describe, expect, it } from 'vitest';
import type { YValue } from '../src/types';
import type { Step } from '../src/v2';
import { runSteps } from '../src/v2/apply';
import { copyTracked, type Node, type Tracked, track } from '../src/v2/node';
import { findPlace } from '../src/v2/place';

/**
 * Why these words and no others. A thing has five facts: if it exists, its value, its name, its
 * section and its order. A change may use a temporary name, but no temporary thing, because a
 * thing that is removed and added again is not the same thing any more.
 */
const WORDS = ['set', 'add', 'remove', 'rename', 'move'] as const;

/** What a version is, with the identity of each thing. Every new thing is written as "new". */
function picture(node: Node, old: Set<string>): string {
  const id = old.has(node.id) ? node.id : 'new';
  if (node.content instanceof Map)
    return `${id}{${[...node.content]
      .map(([name, child]) => `${name}:${picture(child, old)}`)
      .sort()
      .join()}}`;
  if (Array.isArray(node.content))
    return `${id}[${node.content.map((child) => picture(child, old)).join()}]`;
  return `${id}=${JSON.stringify(node.content)}`;
}

function size(node: Node): number {
  const inside =
    node.content instanceof Map
      ? [...node.content.values()]
      : Array.isArray(node.content)
        ? node.content
        : [];
  return inside.reduce((sum, child) => sum + size(child), 1);
}

function places(node: Node, place = ''): string[] {
  const inside: [string | number, Node][] =
    node.content instanceof Map
      ? [...node.content]
      : Array.isArray(node.content)
        ? [...node.content.entries()]
        : [];
  return [place, ...inside.flatMap(([step, child]) => places(child, `${place}/${step}`))];
}

/** Every document that can be reached, without more things than `limit` and without other names. */
function reach(
  start: YValue,
  words: readonly (typeof WORDS)[number][],
  { names, values, limit }: { names: string[]; values: YValue[]; limit: number },
  wanted?: string
) {
  const first = track(start, {}, 'old');
  const old = new Set(idsOf(first.root));
  const seen = new Set([picture(first.root, old)]);
  let round = 0;
  for (let open: Tracked[] = [first]; open.length && !(wanted && seen.has(wanted)); ) {
    const next: Tracked[] = [];
    for (const document of open) {
      const all = places(document.root);
      const steps: Step[] = [];
      for (const one of all) {
        if (words.includes('set')) for (const to of values) steps.push({ set: one, to });
        if (words.includes('remove')) steps.push({ remove: one });
        if (words.includes('rename')) for (const to of names) steps.push({ rename: one, to });
        if (words.includes('add'))
          for (const add of values) {
            steps.push({ add, in: one });
            for (const name of names) steps.push({ add, in: one, name });
            const list = one.slice(0, one.lastIndexOf('/'));
            steps.push({ add, in: list, before: one });
          }
        for (const two of all) {
          if (!words.includes('move')) continue;
          steps.push({ move: one, in: two }, { move: one, before: two }, { move: one, after: two });
          steps.push({ move: one, in: two.slice(0, two.lastIndexOf('/')), before: two });
          for (const name of names) steps.push({ move: one, in: two, name });
        }
      }
      for (const step of steps) {
        const copy = copyTracked(document, `new${round++} `);
        if (runSteps(copy, [step]) || size(copy.root) > limit) continue;
        const key = picture(copy.root, old);
        if (seen.has(key)) continue;
        seen.add(key);
        next.push(copy);
      }
    }
    open = next;
  }
  return seen;
}

function idsOf(node: Node): string[] {
  const inside =
    node.content instanceof Map
      ? [...node.content.values()]
      : Array.isArray(node.content)
        ? node.content
        : [];
  return [node.id, ...inside.flatMap(idsOf)];
}

function pictureAfter(before: YValue, step: Step) {
  const document = track(before, {}, 'old');
  const old = new Set(idsOf(document.root));
  expect(runSteps(document, [step])).toBeUndefined();
  return picture(document.root, old);
}

/** The two things are exchanged directly, without any word. */
function pictureTraded(before: YValue, left: string, right: string) {
  const { root } = track(before, {}, 'old');
  const old = new Set(idsOf(root));
  const spots = [left, right].map((place) => {
    const found = findPlace(root, place);
    if ('code' in found) throw new Error(found.message);
    return { node: found.nodes.at(-1)!, parent: found.nodes.at(-2)!, key: found.path.at(-1)! };
  });
  const [one, two] = spots as [(typeof spots)[0], (typeof spots)[0]];
  for (const [spot, { node }] of [
    [one, two],
    [two, one],
  ] as const) {
    if (spot.parent.content instanceof Map) spot.parent.content.set(String(spot.key), node);
    else (spot.parent.content as Node[])[Number(spot.key)] = node;
  }
  return picture(root, old);
}

describe('nothing can be removed', { timeout: 30_000 }, () => {
  const needs: Record<string, { before: YValue; step: Step }> = {
    set: { before: { a: 1 }, step: { set: '/a', to: 2 } },
    add: { before: {}, step: { add: 2, in: '', name: 'a' } },
    remove: { before: { a: 1 }, step: { remove: '/a' } },
    rename: { before: { a: {} }, step: { rename: '/a', to: 'b' } },
    move: { before: { a: {}, b: {} }, step: { move: '/a', in: '/b' } },
  };
  it.each(WORDS)('%s is needed', (word) => {
    const { before, step } = needs[word]!;
    const wanted = pictureAfter(before, step);
    const limit = size(track(before).root) + Number(word === 'add');
    const options = { names: ['a', 'b', 'x', 'temporary'], values: [1, 2], limit };
    const others = WORDS.filter((other) => other !== word);
    expect(reach(before, others, options).has(wanted)).toBe(false);
    expect(reach(before, WORDS, options).has(wanted)).toBe(true);
  });

  it.each([
    { before: { a: { a: 1, b: 2 }, b: { a: 3, b: 4 } }, left: '/a', right: '/b' },
    { before: { a: [1], b: {} }, left: '/a', right: '/b' },
    { before: { a: 1, b: [2] }, left: '/a', right: '/b' },
    { before: { a: 1, b: { a: 2 } }, left: '/a', right: '/b/a' },
    { before: [[1], 2, {}], left: '/0', right: '/2' },
    { before: { a: [{}], b: { a: {} } }, left: '/a/0', right: '/b/a' },
  ])('two things can trade places in $before', ({ before, left, right }) => {
    const wanted = pictureTraded(before as YValue, left, right);
    // Sets of the two values, or moves and one temporary name, do the same.
    const values = [1, 2];
    const limit = size(track(before as YValue).root);
    const words = ['set', 'rename', 'move'] as const;
    const options = { names: ['a', 'b', 'temporary'], values, limit };
    expect(reach(before as YValue, words, options, wanted).has(wanted)).toBe(true);
  });
});

describe('nothing is missing', { timeout: 30_000 }, () => {
  const arrange = (start: YValue, names: string[]) =>
    reach(start, ['rename', 'move'], { names, values: [], limit: 99 });

  /** Every tree of sections: each thing in the document or in another thing, under each name. */
  function everyTree(ids: string[], names: string[]) {
    const pictures = new Set<string>();
    const spots = ['root', ...ids].flatMap((parent) => names.map((name) => ({ parent, name })));
    const choose = (index: number, at: Map<string, (typeof spots)[number]>) => {
      if (index === ids.length) {
        for (const id of ids) {
          let up = id;
          for (let level = 0; up !== 'root'; level++) {
            if (level > ids.length) return;
            up = at.get(up)!.parent;
          }
        }
        const draw = (id: string, name: string): string =>
          `${name}{${ids
            .filter((child) => at.get(child)!.parent === id)
            .map((child) => `${at.get(child)!.name}:${draw(child, child)}`)
            .sort()
            .join()}}`;
        pictures.add(draw('root', 'old0'));
        return;
      }
      for (const spot of spots) {
        if ([...at.values()].some((one) => one.parent === spot.parent && one.name === spot.name))
          continue;
        choose(index + 1, new Map(at).set(ids[index]!, spot));
      }
    };
    choose(0, new Map());
    return pictures;
  }

  it('reaches every order of a list', () => {
    const orders = [...arrange([1, 2, 3, 4], [])].filter((one) => one.startsWith('old0['));
    expect(orders).toHaveLength(24);
  });

  it('reaches every arrangement of sections, also inside out', () => {
    for (const [start, ids, names] of [
      [{ a: {} }, ['old1'], ['a', 'b']],
      [{ a: { a: {} } }, ['old1', 'old2'], ['a']],
      [{ a: {}, b: {} }, ['old1', 'old2'], ['a', 'b']],
      [{ a: {}, b: { a: {} } }, ['old1', 'old2', 'old3'], ['a', 'b']],
    ] as [YValue, string[], string[]][]) {
      const all = everyTree(ids, names);
      const reached = arrange(start, [...names, 'temporary']);
      expect([...all].filter((one) => !reached.has(one))).toEqual([]);
      expect(all.size).toBeGreaterThan(1);
    }
  });
});
