/** Six colours for each cover. The third is the ground between the blocks. */
const PALETTES = [
  ['#e8452c', '#f6b8a6', '#2a1a1f', '#f7e6d8', '#b3202a', '#f28c5b'],
  ['#0f5fd7', '#8fc0ff', '#0a1f44', '#dcebff', '#ffcf4a', '#2f86ff'],
  ['#0c6b4f', '#9fdcb6', '#0a2b22', '#e6f4dc', '#f3c64b', '#2f9b70'],
  ['#f4b41a', '#fff0c2', '#3b2a0a', '#f07f2e', '#fbd86b', '#a65a12'],
  ['#5b3fd6', '#c9bcff', '#1c1440', '#f1ecff', '#ff8fb2', '#8468f5'],
  ['#2b2f36', '#8d949e', '#101215', '#e6e8eb', '#565c66', '#c3c8ce'],
] as const;

const MOST_BLOCKS = 48;
/** For a project that does not say how many fields it holds. */
const UNKNOWN_BLOCKS = 7;

export interface CoverBlock {
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
}

/** The same project always gets the same picture: one block for each field, up to a limit. */
export function projectCover(
  seed: string,
  fields: number | null | undefined,
  width: number,
  height: number
): { ground: string; blocks: CoverBlock[] } {
  let state = [...seed].reduce((sum, char) => (sum * 31 + char.codePointAt(0)!) >>> 0, 7);
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  next();
  const palette = PALETTES[Math.floor(next() * PALETTES.length)]!;
  const count = Math.min(MOST_BLOCKS, Math.max(1, fields || UNKNOWN_BLOCKS));
  const areas = [[0, 0, width, height]];
  while (areas.length < count) {
    areas.sort((a, b) => b[2]! * b[3]! - a[2]! * a[3]!);
    const pick = Math.floor(next() * Math.min(3, areas.length));
    const [x, y, w, h] = areas.splice(pick, 1)[0] as [number, number, number, number];
    const part = 0.3 + next() * 0.4;
    if (w > h) areas.push([x, y, w * part, h], [x + w * part, y, w * (1 - part), h]);
    else areas.push([x, y, w, h * part], [x, y + h * part, w, h * (1 - part)]);
  }
  // The ground stays between the blocks, and no block repeats the colour before it.
  const colors = palette.filter((_, index) => index !== 2);
  let last = -1;
  const nextColor = () => {
    const step = 1 + Math.floor(next() * (colors.length - 1));
    last = last < 0 ? Math.floor(next() * colors.length) : (last + step) % colors.length;
    return colors[last]!;
  };
  const round = (value: number) => Math.round(value * 10) / 10;
  return {
    ground: palette[2],
    blocks: areas.map(([x, y, w, h]) => ({
      x: round(x! + 2.5),
      y: round(y! + 2.5),
      width: round(Math.max(2, w! - 5)),
      height: round(Math.max(2, h! - 5)),
      color: nextColor(),
    })),
  };
}
