import { useId } from 'react';
import s from './RepositoryCards.module.css';

// Decorative only. The layers do not represent repository data.
export function RepositoryStackArtwork() {
  const uid = useId();
  return (
    <svg
      className={s.stackArtwork}
      aria-hidden="true"
      viewBox="0 0 680 180"
      preserveAspectRatio="xMaxYMid slice"
      fill="none"
    >
      <defs>
        <pattern id={`${uid}-iso-grid`} width="64" height="32" patternUnits="userSpaceOnUse">
          <path
            d="M0 0 64 32M64 0 0 32"
            stroke="var(--stack-grid)"
            strokeOpacity=".18"
            strokeWidth=".75"
          />
          <circle cx="32" cy="16" r="1.1" fill="var(--stack-grid-point)" fillOpacity=".55" />
        </pattern>
        <linearGradient id={`${uid}-edge`}>
          <stop stopColor="var(--stack-edge-light)" />
          <stop offset=".47" stopColor="var(--stack-edge-face)" />
          <stop offset=".5" stopColor="var(--stack-edge-glint)" />
          <stop offset=".55" stopColor="var(--stack-edge-shadow)" />
          <stop offset="1" stopColor="var(--stack-edge-base)" />
        </linearGradient>
        <linearGradient id={`${uid}-lid`} x2=".9" y2="1">
          <stop stopColor="var(--stack-lid-light)" />
          <stop offset=".34" stopColor="var(--stack-lid-face)" />
          <stop offset=".76" stopColor="var(--stack-lid-shade)" />
          <stop offset="1" stopColor="var(--stack-lid-base)" />
        </linearGradient>
        <linearGradient id={`${uid}-glass`} x2=".8" y2="1">
          <stop stopColor="var(--art-highlight)" />
          <stop offset=".38" stopColor="var(--stack-glass-light)" />
          <stop offset=".8" stopColor="var(--stack-glass-face)" />
          <stop offset="1" stopColor="var(--stack-glass-rim)" />
        </linearGradient>
        <radialGradient id={`${uid}-shade`}>
          <stop stopColor="var(--stack-shadow-core)" stopOpacity=".42" />
          <stop offset="1" stopColor="var(--stack-shadow-fade)" stopOpacity="0" />
        </radialGradient>
        <path
          id={`${uid}-slab`}
          d="M-88 -5 -11 -43Q0 -48 11 -43L88 -5Q98 0 88 5L11 43Q0 48 -11 43L-88 5Q-98 0 -88 -5Z"
        />
        <path
          id={`${uid}-side`}
          d="M-93 0V10Q-93 13 -88 15L-11 53Q0 58 11 53L88 15Q93 13 93 10V0Z"
          fill={`url(#${uid}-edge)`}
        />
        <g id={`${uid}-layer`}>
          <use href={`#${uid}-side`} />
          <use
            href={`#${uid}-slab`}
            fill={`url(#${uid}-glass)`}
            stroke="var(--art-highlight)"
            strokeWidth="1.4"
          />
          <use
            href={`#${uid}-slab`}
            transform="scale(.88)"
            stroke="var(--art-highlight)"
            strokeOpacity=".7"
          />
          <path
            d="M-74 16 -58 24 M-52 27 -48 29"
            stroke="var(--art-highlight)"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </g>
        <g id={`${uid}-satellite`}>
          <ellipse cy="23" rx="40" ry="18" fill={`url(#${uid}-shade)`} />
          <use href={`#${uid}-layer`} transform="translate(0 7) scale(.34)" />
          <use
            href={`#${uid}-slab`}
            fill="var(--art-highlight)"
            stroke="var(--stack-satellite-rim)"
            transform="scale(.34)"
          />
          <use href={`#${uid}-slab`} fill={`url(#${uid}-lid)`} transform="scale(.17)" />
        </g>
        <g id={`${uid}-pin`}>
          <ellipse rx="9" ry="4.5" stroke="var(--stack-pin-rim)" fill="var(--art-highlight)" />
          <ellipse rx="4.5" ry="2.25" fill="var(--stack-pin-center)" />
        </g>
      </defs>
      <path fill={`url(#${uid}-iso-grid)`} d="M0 0h680v180H0z" />
      <g stroke="var(--stack-connection)" strokeWidth="1.4" strokeLinejoin="round">
        <path d="M20 158 178 79Q190 73 202 79L260 108Q272 114 284 108L366 67M436 75 541 22Q552 17 564 23L700 91" />
        <path d="M150 -5 208 24 247 5M472 109 544 145Q552 149 560 145L622 114Q632 109 642 114L700 143" />
        <path
          d="M128 178 192 146 288 194M242 0 352 55M270 192 384 135M528 -6 443 36M565 82 706 12"
          strokeDasharray="3 4"
        />
        <path d="M272 112V76M552 148V107M552 20V-4" strokeDasharray="2 3" />
      </g>
      <use href={`#${uid}-pin`} x="190" y="76" />
      <use href={`#${uid}-pin`} x="552" y="20" />
      <use href={`#${uid}-pin`} x="632" y="112" />
      <use href={`#${uid}-pin`} x="272" y="112" />
      <use href={`#${uid}-pin`} x="552" y="148" />
      <use href={`#${uid}-pin`} x="208" y="24" />
      <use href={`#${uid}-satellite`} x="272" y="65" />
      <use href={`#${uid}-satellite`} x="552" y="95" />
      <use href={`#${uid}-satellite`} transform="translate(196 145) scale(.55)" />
      <use href={`#${uid}-satellite`} transform="translate(619 37) scale(.58)" />
      <g transform="translate(410 62) scale(.82)">
        <ellipse cy="78" rx="141" ry="52" fill={`url(#${uid}-shade)`} />
        <use href={`#${uid}-layer`} y="58" />
        <use href={`#${uid}-layer`} y="30" opacity=".94" />
        <use href={`#${uid}-side`} />
        <use
          href={`#${uid}-slab`}
          fill={`url(#${uid}-lid)`}
          stroke="var(--art-highlight)"
          strokeWidth="1.4"
        />
        <use
          href={`#${uid}-slab`}
          transform="scale(.9)"
          stroke="var(--art-highlight)"
          strokeOpacity=".43"
        />
        <g
          transform="matrix(1 .5 -1 .5 0 0)"
          stroke="var(--art-highlight)"
          strokeWidth="8"
          strokeLinecap="round"
        >
          <path d="M-19 -16H19M0 -16V18" />
          <circle cx="18" cy="14" r="6" fill="var(--stack-mark-dot)" stroke="none" />
        </g>
        <path
          d="M24 40 40 32 M46 29 50 27"
          stroke="var(--stack-lid-glint)"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
}
