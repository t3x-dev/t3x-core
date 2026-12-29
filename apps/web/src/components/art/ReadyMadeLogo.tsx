import type { RepositoryIconSelection } from '@t3x-dev/api-client';
import type { ReactNode } from 'react';

type Tone = RepositoryIconSelection['color'];
type LogoKey = Extract<RepositoryIconSelection['key'], `logo-${string}`>;

/** The ground, the shape on it, and its one lit part. The same in the light and dark theme. */
export const LOGO_COLORS: Record<
  Tone,
  { name: string; ground: string; shape: string; lit: string }
> = {
  slate: { name: 'Graphite', ground: '#17191c', shape: '#fff', lit: '#f5b83d' },
  stone: { name: 'Stone', ground: '#e3e6ea', shape: '#17191c', lit: '#d97706' },
  sky: { name: 'Blue', ground: '#1f4e8c', shape: '#fff', lit: '#8fd0ff' },
  teal: { name: 'Teal', ground: '#0f5f5c', shape: '#fff', lit: '#8be8d2' },
  violet: { name: 'Plum', ground: '#5a2d66', shape: '#fff', lit: '#f0a8d8' },
  rose: { name: 'Clay', ground: '#a3452c', shape: '#fff', lit: '#ffd29b' },
  amber: { name: 'Amber', ground: '#8a5a0a', shape: '#fff', lit: '#ffd584' },
};

/** Drawn on a square of 48. To change the set, change only this list and its keys. */
export const READY_MADE_LOGOS: Record<LogoKey, { name: string; draw: (lit: string) => ReactNode }> =
  {
    'logo-move': {
      name: 'Move',
      draw: (lit) => (
        <>
          <path d="M9 20h12v9h9v10H9z" />
          <path fill={lit} d="M27 9h12v12H27z" />
        </>
      ),
    },
    'logo-layers': {
      name: 'Layers',
      draw: (lit) => (
        <>
          <path opacity=".45" d="M24 26l16 8-16 8-16-8z" />
          <path opacity=".7" d="M24 17l16 8-16 8-16-8z" />
          <path fill={lit} d="M24 7l16 8.5L24 24 8 15.5z" />
        </>
      ),
    },
    'logo-steps': {
      name: 'Steps',
      draw: (lit) => (
        <>
          <path opacity=".55" d="M8 29h10v11H8z" />
          <path opacity=".8" d="M19 20h10v20H19z" />
          <path fill={lit} d="M30 9h10v31H30z" />
        </>
      ),
    },
    'logo-orbit': {
      name: 'Orbit',
      draw: (lit) => (
        <>
          <path
            fillRule="evenodd"
            d="M24 9a15 15 0 1 0 0 30 15 15 0 0 0 0-30zm0 7a8 8 0 1 1 0 16 8 8 0 0 1 0-16z"
          />
          <circle fill={lit} cx="36" cy="12" r="6" />
        </>
      ),
    },
    'logo-petals': {
      name: 'Petals',
      draw: (lit) => (
        <>
          <path d="M23 23H9A14 14 0 0 1 23 9zM25 25h14a14 14 0 0 1-14 14z" />
          <path opacity=".55" d="M23 25v14A14 14 0 0 1 9 25z" />
          <path fill={lit} d="M25 23V9a14 14 0 0 1 14 14z" />
        </>
      ),
    },
    'logo-cube': {
      name: 'Cube',
      draw: (lit) => (
        <>
          <path opacity=".55" d="M9 17l14 7.5V41L9 33z" />
          <path opacity=".85" d="M39 17l-14 7.5V41l14-8z" />
          <path fill={lit} d="M24 7l14 7.5L24 22l-14-7.5z" />
        </>
      ),
    },
    'logo-shift': {
      name: 'Shift',
      draw: (lit) => (
        <>
          <path d="M8 24a12 12 0 0 1 24 0z" />
          <path fill={lit} d="M16 26h24a12 12 0 0 1-24 0z" />
        </>
      ),
    },
    'logo-fold': {
      name: 'Fold',
      draw: (lit) => (
        <>
          <path d="M9 9h20L9 29z" />
          <path opacity=".6" d="M9 39v-7L32 9h7z" />
          <path fill={lit} d="M39 19v20H19z" />
        </>
      ),
    },
    'logo-pair': {
      name: 'Pair',
      draw: (lit) => (
        <>
          <circle cx="18" cy="24" r="11" />
          <path fill={lit} d="M27.5 14.5a11 11 0 1 1 0 19 15 15 0 0 0 0-19z" />
        </>
      ),
    },
    'logo-bands': {
      name: 'Bands',
      draw: (lit) => (
        <>
          <path opacity=".5" d="M8 10h32v7H8zM8 31h32v7H8z" />
          <path d="M8 20.5h22v7H8z" />
          <path fill={lit} d="M33 20.5h7v7h-7z" />
        </>
      ),
    },
    'logo-peak': {
      name: 'Peak',
      draw: (lit) => (
        <>
          <path d="M8 39l13-24 13 24z" />
          <path opacity=".55" d="M27 23l3-5 11 21h-5z" />
          <circle fill={lit} cx="34" cy="12" r="4.5" />
        </>
      ),
    },
    'logo-points': {
      name: 'Points',
      draw: (lit) => (
        <>
          <g opacity=".7">
            {[13, 24, 35].flatMap((y) =>
              [13, 24, 35].map(
                (x) => (x < 35 || y > 13) && <circle key={`${x} ${y}`} cx={x} cy={y} r="4" />
              )
            )}
          </g>
          <circle fill={lit} cx="35" cy="13" r="6" />
        </>
      ),
    },
  };

export const isReadyMade = (key: string): key is LogoKey => Object.hasOwn(READY_MADE_LOGOS, key);

export function ReadyMadeLogo({ logo, color }: { logo: LogoKey; color: Tone }) {
  const { ground, shape, lit } = LOGO_COLORS[color];
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" aria-hidden="true">
      <path fill={ground} d="M0 0h48v48H0z" />
      <g fill={shape}>{READY_MADE_LOGOS[logo].draw(lit)}</g>
    </svg>
  );
}
