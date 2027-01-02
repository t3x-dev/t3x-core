const kinds: [RegExp, string][] = [
  [/^(?:\\d|\[0-9\])/, 'digit'],
  [/^\[A-Z\]/, 'capital letter'],
  [/^\[a-z\]/, 'small letter'],
];

/** The shapes that people know by name. */
const known: Record<string, string> = {
  'digit4-digit2-digit2': 'YYYY-MM-DD',
  'digit4-digit2': 'YYYY-MM',
  'digit2:digit2': 'HH:MM',
};

/** A text pattern in plain words, when it is simple enough to say all of it. The exact pattern
 * stays the rule, so a pattern that is only partly understood gets no words. */
export function patternWords(pattern: unknown): string | undefined {
  if (typeof pattern !== 'string' || !/^\^.*\$$/.test(pattern)) return;
  let rest = pattern.slice(1, -1);
  const parts: { kind?: string; count: number; text: string }[] = [];
  while (rest) {
    const kind = kinds.find(([match]) => match.test(rest));
    if (kind) {
      rest = rest.replace(kind[0], '');
      const count = /^\{(\d+)\}/.exec(rest);
      rest = rest.slice(count?.[0].length ?? 0);
      parts.push({ kind: kind[1], count: count ? Number(count[1]) : 1, text: '' });
    } else {
      // Only these signs stand for themselves.
      const sign = /^[-:/ ]/.exec(rest);
      if (!sign) return;
      rest = rest.slice(1);
      parts.push({ count: 1, text: sign[0] });
    }
    if (/^[?*+{|]/.test(rest)) return;
  }
  const shape = parts.map(({ kind, count, text }) => (kind ? kind + count : text)).join('');
  if (Object.hasOwn(known, shape)) return known[shape];
  const [only] = parts;
  if (parts.length !== 1 || !only.kind) return;
  return `${only.count} ${only.kind}${only.count === 1 ? '' : 's'}`;
}

const names: Record<string, string> = {
  'YYYY-MM-DD': 'Date',
  'YYYY-MM': 'Month',
  'HH:MM': 'Time',
};

/** What a shape is, and then the shape: "Date, YYYY-MM-DD". */
export const shapeWords = (shape: string) =>
  Object.hasOwn(names, shape) ? `${names[shape]}, ${shape}` : shape;
