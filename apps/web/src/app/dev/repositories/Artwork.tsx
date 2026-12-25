import { useId } from 'react';
import s from './Preview.module.css';

export function BranchArtwork() {
  const uid = useId();
  return (
    <svg
      className={s.branchArtwork}
      aria-hidden="true"
      viewBox="0 0 680 180"
      preserveAspectRatio="xMaxYMid slice"
      fill="none"
    >
      <defs>
        <pattern id={`${uid}-dots`} width="16" height="16" patternUnits="userSpaceOnUse">
          <circle r=".85" cx="8" cy="8" fill="var(--branch-grid)" opacity=".27" />
        </pattern>
        <linearGradient id={`${uid}-ribbon`}>
          <stop stopColor="var(--branch-ribbon-start)" />
          <stop offset=".48" stopColor="var(--branch-ribbon-center)" />
          <stop offset="1" stopColor="var(--branch-ribbon-end)" />
        </linearGradient>
        <radialGradient id={`${uid}-glow`}>
          <stop stopColor="var(--branch-glow)" stopOpacity=".38" />
          <stop offset="1" stopColor="var(--branch-glow)" stopOpacity="0" />
        </radialGradient>
        <g id={`${uid}-commit`}>
          <circle r="18" fill={`url(#${uid}-glow)`} />
          <circle r="6" fill="var(--branch-node-fill)" stroke="currentColor" strokeWidth="2" />
          <circle r="2.3" fill="var(--art-highlight)" />
        </g>
      </defs>
      <path d="M0 0h680v180H0z" fill={`url(#${uid}-dots)`} />
      <g strokeWidth=".75">
        {Array.from({ length: 40 }, (_, i) => (
          <path
            key={i.toString()}
            d={`M0 ${150 + i * 2}C190 ${160 - i * 4},240 ${-60 + i * 4},383 ${66 + i * 2}S552 ${190 - i * 5},700 ${62 - i * 3}`}
            stroke={`url(#${uid}-ribbon)`}
            opacity={0.09 + i * 0.005}
          />
        ))}
      </g>
      <g strokeWidth="2">
        <path
          d="M0 104H215C289 104 288 42 362 42H428C503 42 503 104 578 104H700"
          stroke="var(--branch-upper-line)"
        />
        <path d="M0 104H374C453 104 449 151 520 151H700" stroke="var(--branch-lower-line)" />
        <path d="M0 104H435C527 104 501 18 611 18H700" stroke={`url(#${uid}-ribbon)`} />
        <path d="M295 104H700" stroke="var(--branch-guide)" strokeDasharray="3 6" opacity=".6" />
      </g>
      <g color="var(--branch-main-node)">
        <use href={`#${uid}-commit`} x="215" y="104" />
        <use href={`#${uid}-commit`} x="374" y="104" />
        <use href={`#${uid}-commit`} x="528" y="53" />
        <use href={`#${uid}-commit`} x="611" y="18" />
      </g>
      <g color="var(--branch-upper-node)">
        <use href={`#${uid}-commit`} x="337" y="45" />
        <use href={`#${uid}-commit`} x="428" y="42" />
        <use href={`#${uid}-commit`} x="578" y="104" />
      </g>
      <g color="var(--branch-lower-node)">
        <use href={`#${uid}-commit`} x="520" y="151" />
        <use href={`#${uid}-commit`} x="646" y="151" />
      </g>
    </svg>
  );
}
