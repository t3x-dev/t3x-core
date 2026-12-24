import { useId } from 'react';

// Decorative only. Neither the layers nor the paths represent repository data.
export function StackArtwork() {
  const uid = useId();
  return (
    <svg aria-hidden="true" viewBox="0 0 680 180" preserveAspectRatio="xMaxYMid slice" fill="none">
      <defs>
        <pattern id={`${uid}-iso-grid`} width="64" height="32" patternUnits="userSpaceOnUse">
          <path d="M0 0 64 32M64 0 0 32" stroke="#5483d7" strokeOpacity=".18" strokeWidth=".75" />
          <circle cx="32" cy="16" r="1.1" fill="#6398e1" fillOpacity=".55" />
        </pattern>
        <linearGradient id={`${uid}-edge`}>
          <stop stopColor="#75aeff" />
          <stop offset=".47" stopColor="#1b56dc" />
          <stop offset=".5" stopColor="#448aff" />
          <stop offset=".55" stopColor="#143da7" />
          <stop offset="1" stopColor="#377dfa" />
        </linearGradient>
        <linearGradient id={`${uid}-lid`} x2=".9" y2="1">
          <stop stopColor="#a1ebff" />
          <stop offset=".34" stopColor="#549cff" />
          <stop offset=".76" stopColor="#2759f1" />
          <stop offset="1" stopColor="#1640d1" />
        </linearGradient>
        <linearGradient id={`${uid}-glass`} x2=".8" y2="1">
          <stop stopColor="white" />
          <stop offset=".38" stopColor="#bdddff" />
          <stop offset=".8" stopColor="#5294ff" />
          <stop offset="1" stopColor="#fbfdff" />
        </linearGradient>
        <radialGradient id={`${uid}-shade`}>
          <stop stopColor="#1b4ff8" stopOpacity=".42" />
          <stop offset="1" stopColor="#406fff" stopOpacity="0" />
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
          <use href={`#${uid}-slab`} fill={`url(#${uid}-glass)`} stroke="white" strokeWidth="1.4" />
          <use href={`#${uid}-slab`} transform="scale(.88)" stroke="white" strokeOpacity=".7" />
          <path
            d="M-74 16 -58 24 M-52 27 -48 29"
            stroke="white"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </g>
        <g id={`${uid}-satellite`}>
          <ellipse cy="23" rx="40" ry="18" fill={`url(#${uid}-shade)`} />
          <use href={`#${uid}-layer`} transform="translate(0 7) scale(.34)" />
          <use href={`#${uid}-slab`} fill="white" stroke="#b2cbff" transform="scale(.34)" />
          <use href={`#${uid}-slab`} fill={`url(#${uid}-lid)`} transform="scale(.17)" />
        </g>
        <g id={`${uid}-pin`}>
          <ellipse rx="9" ry="4.5" stroke="#5489ed" fill="white" />
          <ellipse rx="4.5" ry="2.25" fill="#2f6dfa" />
        </g>
      </defs>
      <path fill={`url(#${uid}-iso-grid)`} d="M0 0h680v180H0z" />
      <g stroke="#548cff" strokeWidth="1.4" strokeLinejoin="round">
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
        <use href={`#${uid}-slab`} fill={`url(#${uid}-lid)`} stroke="white" strokeWidth="1.4" />
        <use href={`#${uid}-slab`} transform="scale(.9)" stroke="white" strokeOpacity=".43" />
        <g transform="matrix(1 .5 -1 .5 0 0)" stroke="white" strokeWidth="8" strokeLinecap="round">
          <path d="M-19 -16H19M0 -16V18" />
          <circle cx="18" cy="14" r="6" fill="#abf4ff" stroke="none" />
        </g>
        <path
          d="M24 40 40 32 M46 29 50 27"
          stroke="#a2edff"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
}

export function BranchArtwork() {
  const uid = useId();
  return (
    <svg aria-hidden="true" viewBox="0 0 680 180" preserveAspectRatio="xMaxYMid slice" fill="none">
      <defs>
        <pattern id={`${uid}-dots`} width="16" height="16" patternUnits="userSpaceOnUse">
          <circle r=".85" cx="8" cy="8" fill="#c0deff" opacity=".27" />
        </pattern>
        <linearGradient id={`${uid}-ribbon`}>
          <stop stopColor="#2168ee" />
          <stop offset=".48" stopColor="#61eaff" />
          <stop offset="1" stopColor="#6997ff" />
        </linearGradient>
        <radialGradient id={`${uid}-glow`}>
          <stop stopColor="#8aaaff" stopOpacity=".38" />
          <stop offset="1" stopColor="#8aaaff" stopOpacity="0" />
        </radialGradient>
        <g id={`${uid}-commit`}>
          <circle r="18" fill={`url(#${uid}-glow)`} />
          <circle r="6" fill="#101f49" stroke="currentColor" strokeWidth="2" />
          <circle r="2.3" fill="white" />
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
          stroke="#9c93ff"
        />
        <path d="M0 104H374C453 104 449 151 520 151H700" stroke="#559aff" />
        <path d="M0 104H435C527 104 501 18 611 18H700" stroke={`url(#${uid}-ribbon)`} />
        <path d="M295 104H700" stroke="#65eeff" strokeDasharray="3 6" opacity=".6" />
      </g>
      <g color="#6cf3ff">
        <use href={`#${uid}-commit`} x="215" y="104" />
        <use href={`#${uid}-commit`} x="374" y="104" />
        <use href={`#${uid}-commit`} x="528" y="53" />
        <use href={`#${uid}-commit`} x="611" y="18" />
      </g>
      <g color="#c3adff">
        <use href={`#${uid}-commit`} x="337" y="45" />
        <use href={`#${uid}-commit`} x="428" y="42" />
        <use href={`#${uid}-commit`} x="578" y="104" />
      </g>
      <g color="#65acff">
        <use href={`#${uid}-commit`} x="520" y="151" />
        <use href={`#${uid}-commit`} x="646" y="151" />
      </g>
    </svg>
  );
}
