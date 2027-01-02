/** One or more empty lines stand between two paragraphs. */
const GAP = /\r?\n(?:[ \t]*\r?\n)+/g;
/** Above this, comparing every pair of paragraphs takes too long, and a person decides. */
const MAX_PAIRS = 1_000_000;

/** `from` to `to` in the earlier text became `next`. */
interface Edit {
  from: number;
  to: number;
  next: string[];
}

function editsOf(before: string[], after: string[]): Edit[] {
  // The longest run of paragraphs that both texts share, counted from the end.
  const shared = Array.from({ length: before.length + 1 }, () =>
    new Array<number>(after.length + 1).fill(0)
  );
  for (let i = before.length - 1; i >= 0; i--)
    for (let j = after.length - 1; j >= 0; j--)
      shared[i][j] =
        before[i] === after[j]
          ? shared[i + 1][j + 1] + 1
          : Math.max(shared[i + 1][j], shared[i][j + 1]);
  const edits: Edit[] = [];
  let i = 0;
  let j = 0;
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      i++;
      j++;
      continue;
    }
    const last = edits.at(-1);
    const open = last?.to === i ? last : { from: i, to: i, next: [] };
    if (open !== last) edits.push(open);
    if (j < after.length && (i === before.length || shared[i][j + 1] >= shared[i + 1][j]))
      open.next.push(after[j++]);
    else open.to = ++i;
  }
  return edits;
}

const rewrites = ({ from, to, next }: Edit) => next.length === to - from;

/** Two edits stay apart when a paragraph is between them, or when both only rewrite their own. */
const apart = (first: Edit, second: Edit) =>
  first.to < second.from || (first.to === second.from && rewrites(first) && rewrites(second));

/**
 * Joins two edits of one text when they are in different paragraphs. Returns nothing when both
 * touch the same place, so that a person decides about the whole text.
 */
export function mergeParagraphs(base: string, source: string, target: string): string | undefined {
  const split = (text: string) => {
    const words = text.trimEnd();
    return {
      paragraphs: words.split(GAP),
      gaps: words.match(GAP) ?? [],
      end: text.slice(words.length),
    };
  };
  const [before, left, right] = [base, source, target].map(split);
  const [gap, ...others] = new Set([...before.gaps, ...left.gaps, ...right.gaps]);
  // Without one way to write an empty line, the result would change paragraphs nobody touched.
  if (gap === undefined || others.length) return undefined;
  const pairs =
    before.paragraphs.length * Math.max(left.paragraphs.length, right.paragraphs.length);
  if (pairs > MAX_PAIRS) return undefined;
  const end = left.end === before.end ? right.end : left.end;
  if (left.end !== before.end && right.end !== before.end && left.end !== right.end)
    return undefined;

  const ours = editsOf(before.paragraphs, left.paragraphs);
  const theirs = editsOf(before.paragraphs, right.paragraphs);
  const same = (a: Edit, b: Edit) => JSON.stringify(a) === JSON.stringify(b);
  for (const a of ours)
    for (const b of theirs) if (!same(a, b) && !apart(a, b) && !apart(b, a)) return undefined;
  const edits = [...ours, ...theirs.filter((edit) => !ours.some((other) => same(edit, other)))];
  const result = [...before.paragraphs];
  for (const { from, to, next } of edits.sort((a, b) => b.from - a.from))
    result.splice(from, to - from, ...next);
  return result.join(gap) + end;
}
