import { currentArt } from '@/domain/artTheme';
import styles from './T3XMark.module.css';

const STAY = 'M0 3h6v5h5v6H0z';
const MOVED = 'M9 0h5v5H9z';
const LETTERS =
  'M21.66 13V5.2H23.34V13ZM18.5 5.37V4H26.53V5.37ZM30.89 13.11Q29.64 13.11 28.8 12.76Q27.96 12.41 27.53 11.76Q27.09 11.11 27.07 10.23H28.69Q28.71 10.78 28.99 11.15Q29.26 11.52 29.75 11.7Q30.24 11.88 30.9 11.88Q32.04 11.88 32.6 11.47Q33.17 11.06 33.17 10.37Q33.17 9.88 32.93 9.57Q32.69 9.26 32.23 9.12Q31.78 8.98 31.15 8.98H29.92V7.89H31.06Q31.74 7.89 32.17 7.72Q32.59 7.55 32.79 7.24Q33 6.94 33 6.53Q33 6.08 32.74 5.79Q32.48 5.5 32.03 5.36Q31.57 5.23 30.95 5.23Q30.33 5.23 29.86 5.41Q29.38 5.6 29.12 5.95Q28.85 6.31 28.81 6.84H27.23Q27.25 5.91 27.73 5.28Q28.21 4.65 29.05 4.32Q29.9 3.99 31 3.99Q32.11 3.99 32.93 4.25Q33.75 4.51 34.2 5.04Q34.65 5.56 34.65 6.35Q34.65 6.87 34.43 7.28Q34.2 7.7 33.8 7.97Q33.39 8.25 32.84 8.35V8.42Q33.45 8.48 33.89 8.75Q34.34 9.02 34.59 9.47Q34.84 9.91 34.84 10.52Q34.84 11.31 34.37 11.89Q33.9 12.47 33.02 12.79Q32.14 13.11 30.89 13.11ZM35.38 13 39.12 8.35 35.62 4H37.7L39.53 6.36L40.17 7.27L40.26 7.27L40.91 6.36L42.75 4H44.79L41.32 8.31L45.01 13H42.9L40.89 10.44L40.2 9.51H40.13L39.42 10.44L37.37 13Z';

/**
 * One part changes, the rest stays: a square with one block moved out. Use alone in small places.
 * With `bright`, the moved block has the light of the T3X art. That marks what only T3X can do.
 */
export function T3XMark({ size = 21, bright }: { size?: number; bright?: boolean }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 14 14" fill="currentColor">
      <path d={STAY} />
      <path d={MOVED} fill={bright ? currentArt.block[1] : undefined} />
    </svg>
  );
}

/**
 * The T3X moment: the bright block moves home, because the change is now part of the whole.
 * Only for a commit or a merge that is confirmed, never for loading or decoration.
 */
export function T3XHome({ size = 16 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 14 14" fill="currentColor">
      <path d={STAY} />
      <path d={MOVED} fill={currentArt.block[1]} className={styles.home} />
    </svg>
  );
}

/**
 * The mark with its matching lettering, a wide Mona Sans outline kept smaller than the mark.
 * The box is centred on the letters, so they line up with text beside the logo.
 */
export function T3XLogo() {
  return (
    <svg
      role="img"
      aria-label="T3X"
      width="67.5"
      height="25.5"
      viewBox="0 0 45 17"
      fill="currentColor"
    >
      <path d={`${STAY}${MOVED}${LETTERS}`} />
    </svg>
  );
}
