import { type CSSProperties, useId } from 'react';
import { type ArtTheme, currentArt } from '@/domain/artTheme';
import styles from './T3XArt.module.css';

type Box = readonly [x: number, y: number, width: number, height: number];

// The logo in its own units: three blocks that stay, and the place of the fourth.
const BLOCKS: Box[] = [
  [0, 3, 6, 5],
  [0, 8, 6, 6],
  [6, 8, 5, 6],
];
const HOME: Box = [6, 3, 5, 5];
/** How far the fourth block has moved out, to the right and up. */
const OUT = 3;
const GAP = 0.09;
const REACH = 40;

const lines = Array.from({ length: REACH * 2 + 1 }, (_, index) => index - REACH)
  .map((at) => `M${at} ${-REACH}V${REACH}M${-REACH} ${at}H${REACH}`)
  .join('');

/**
 * The T3X art, for the moments when someone comes in or connects something. Three glass blocks
 * stand together, and a bright one waits outside its place. With `complete`, it moves home.
 * With `wide`, the picture stands at the right of a dark card, on the card's own ground.
 */
export function T3XArt({
  complete = false,
  wide = false,
  theme = currentArt,
}: {
  complete?: boolean;
  wide?: boolean;
  theme?: ArtTheme;
}) {
  const id = useId();
  const paint = (name: string) => `url(#${id}${name})`;
  const box = ([x, y, width, height]: Box, inset = 0) => ({
    x: x + GAP + inset,
    y: y + GAP + inset,
    width: width - 2 * (GAP + inset),
    height: height - 2 * (GAP + inset),
    rx: Math.max(0, 0.13 - inset * 0.6),
  });
  const light = complete ? { cx: 8.5, cy: 5.5 } : { cx: 8.5 + OUT, cy: 5.5 - OUT };
  const ground: CSSProperties = {
    background: `radial-gradient(circle farthest-side at 78% 8%, ${theme.ground[0]}, ${theme.ground[1]} 160%)`,
  };
  const corner = { x1: 1, y1: 0, x2: 0, y2: 1 };
  return (
    <div
      className={styles.art}
      style={wide ? undefined : ground}
      data-complete={complete}
      aria-hidden="true"
    >
      <svg
        aria-hidden="true"
        viewBox={wide ? (complete ? '-16 1.2 28.2 14.6' : '-16.5 -1 31.5 16.5') : '-1.5 -1.5 17 17'}
        preserveAspectRatio={wide ? 'xMaxYMid meet' : 'xMaxYMin meet'}
        fill="none"
      >
        <defs>
          <radialGradient id={`${id}glow`} gradientUnits="userSpaceOnUse" {...light} r="10">
            <stop stopColor={theme.glow} stopOpacity=".6" />
            <stop offset=".35" stopColor={theme.glow} stopOpacity=".2" />
            <stop offset="1" stopColor={theme.glow} stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`${id}lines`} gradientUnits="userSpaceOnUse" {...light} r="12">
            <stop stopColor={theme.edge} stopOpacity=".5" />
            <stop offset=".4" stopColor={theme.edge} stopOpacity=".12" />
            <stop offset="1" stopColor={theme.edge} stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`${id}glass`} {...corner}>
            <stop stopColor={theme.glass[0]} />
            <stop offset=".55" stopColor={theme.glass[1]} />
          </linearGradient>
          <linearGradient id={`${id}edge`} {...corner}>
            <stop stopColor={theme.edge} stopOpacity=".95" />
            <stop offset=".3" stopColor={theme.edge} stopOpacity=".25" />
            <stop offset=".7" stopColor={theme.edge} stopOpacity=".06" />
            <stop offset="1" stopColor={theme.edge} stopOpacity=".3" />
          </linearGradient>
          <linearGradient id={`${id}shine`} x1="0" y1="0" x2="1" y2="1">
            <stop offset=".3" stopColor={theme.edge} stopOpacity="0" />
            <stop offset=".3" stopColor={theme.edge} stopOpacity=".09" />
            <stop offset=".52" stopColor={theme.edge} stopOpacity=".02" />
            <stop offset=".52" stopColor={theme.edge} stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`${id}block`} {...corner}>
            <stop stopColor={theme.block[0]} />
            <stop offset="1" stopColor={theme.block[1]} />
          </linearGradient>
        </defs>
        <path d={lines} stroke={paint('lines')} strokeWidth="1" />
        <rect x={-REACH} y={-REACH} width={REACH * 2} height={REACH * 2} fill={paint('glow')} />
        {BLOCKS.map((block) => (
          <g key={block.join()}>
            {['glass', 'glow', 'shine'].map((name) => (
              <rect key={name} {...box(block)} fill={paint(name)} />
            ))}
            <rect {...box(block, 0.015)} stroke={paint('edge')} strokeWidth="1.2" />
            <rect {...box(block, 0.22)} stroke={paint('edge')} strokeWidth=".7" opacity=".45" />
          </g>
        ))}
        <g className={styles.trail} stroke={theme.glow} strokeWidth="1">
          {[0, 1, 2].map((step) => (
            <rect
              key={step}
              {...box([HOME[0] + step, HOME[1] - step, HOME[2], HOME[3]], 0.01)}
              opacity={0.28 + step * 0.17}
            />
          ))}
        </g>
        <g className={styles.block}>
          <rect {...box(HOME)} fill={paint('block')} />
          <rect {...box(HOME)} fill={paint('shine')} />
          <rect {...box(HOME, 0.015)} stroke={theme.edge} strokeOpacity=".75" strokeWidth="1.2" />
          <rect {...box(HOME, 0.22)} stroke={theme.edge} strokeOpacity=".3" strokeWidth=".8" />
          {theme.word && (
            <text
              x="8.5"
              y="5.5"
              dy=".35em"
              fontSize={theme.word.length > 4 ? 1.35 : theme.word.length > 3 ? 1.75 : 1.95}
              fill={theme.wordColor}
            >
              {theme.word}
            </text>
          )}
        </g>
      </svg>
    </div>
  );
}
