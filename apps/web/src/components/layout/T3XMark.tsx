const MARK = 'M0 3h6v5h5v6H0zM9 0h5v5H9z';
const LETTERS =
  'M19 3 27.6 3 27.6 4.8 24.2 4.8 24.2 14 22.4 14 22.4 4.8 19 4.8ZM29.5 3 37.3 3 37.3 14 29.5 14 29.5 12.2 35.5 12.2 35.5 9.4 31.1 9.4 31.1 7.6 35.5 7.6 35.5 4.8 29.5 4.8ZM39.1 3 41.26 3 43.8 6.86 46.34 3 48.5 3 44.88 8.5 48.5 14 46.34 14 43.8 10.14 41.26 14 39.1 14 42.72 8.5Z';

/** One part changes, the rest stays: a square with one block moved out. Use alone in small places. */
export function T3XMark() {
  return (
    <svg aria-hidden="true" width="21" height="21" viewBox="0 0 14 14" fill="currentColor">
      <path d={MARK} />
    </svg>
  );
}

/** The mark with its matching lettering, drawn to the same height and baseline. */
export function T3XLogo() {
  return (
    <svg
      role="img"
      aria-label="T3X"
      width="72.8"
      height="21"
      viewBox="0 0 48.5 14"
      fill="currentColor"
    >
      <path d={`${MARK}${LETTERS}`} />
    </svg>
  );
}
