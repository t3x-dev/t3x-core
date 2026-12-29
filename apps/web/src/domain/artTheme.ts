/**
 * The one picture T3X draws: its logo in glass. The blocks never change. A campaign changes the
 * light and the ground, or puts one short word in the bright block.
 */
export interface ArtTheme {
  ground: readonly [light: string, dark: string];
  glass: readonly [light: string, dark: string];
  /** Edges and reflections. */
  edge: string;
  block: readonly [light: string, dark: string];
  /** What the bright block throws on everything around it. */
  glow: string;
  /** Up to six characters. */
  word?: string;
  wordColor?: string;
}

export const artThemes = {
  /** Amber already means that something waits for a decision. */
  everyday: {
    ground: ['#20242a', '#0c0e10'],
    glass: ['#4a515b', '#191c21'],
    edge: '#ffffff',
    block: ['#ffd584', '#f59a0b'],
    glow: '#ffab2e',
  },
  launch: {
    ground: ['#1b2623', '#090d0c'],
    glass: ['#41534d', '#151c1a'],
    edge: '#ffffff',
    block: ['#a5f7c6', '#18b765'],
    glow: '#37e08a',
    word: 'New',
    wordColor: '#06291a',
  },
  season: {
    ground: ['#ff7a4d', '#c92f12'],
    glass: ['#ffb596', '#e4502a'],
    edge: '#ffffff',
    block: ['#fffaf2', '#ffdcb8'],
    glow: '#ffe6c7',
  },
  event: {
    ground: ['#f4f6ff', '#c9d3ff'],
    glass: ['#ffffff', '#dfe5ff'],
    edge: '#ffffff',
    block: ['#6d8bff', '#2447e6'],
    glow: '#5a78ff',
    word: '12 Mar',
    wordColor: '#ffffff',
  },
  year: {
    ground: ['#2a2350', '#0d0a1f'],
    glass: ['#5b5196', '#1f1940'],
    edge: '#ffffff',
    block: ['#ffb3d6', '#f0408f'],
    glow: '#ff5fa8',
    word: '2027',
    wordColor: '#3d0620',
  },
} satisfies Record<string, ArtTheme>;

/** What every page shows now. Words on Discover are light, so it needs a dark ground. */
export const currentArt: ArtTheme = artThemes.everyday;
