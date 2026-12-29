/** "SL" for Sam Lee, and "SA" for Sam. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/u);
  const letters =
    parts.length > 1 ? `${parts[0][0]}${parts[parts.length - 1][0]}` : parts[0].slice(0, 2);
  return letters.toUpperCase() || 'U';
}

/** A browser and its device in a few words, such as "Chrome on Mac". */
export function deviceName(userAgent: string | null): { name: string; phone: boolean } {
  const agent = userAgent ?? '';
  const find = (names: readonly (readonly [RegExp, string])[]) =>
    names.find(([pattern]) => pattern.test(agent))?.[1];
  const browser = find([
    [/Edg/, 'Edge'],
    [/OPR/, 'Opera'],
    [/Firefox|FxiOS/, 'Firefox'],
    [/Chrome|CriOS/, 'Chrome'],
    [/Safari/, 'Safari'],
  ]);
  const device = find([
    [/iPhone/, 'iPhone'],
    [/iPad/, 'iPad'],
    [/Android/, 'Android'],
    [/Mac/, 'Mac'],
    [/Windows/, 'Windows'],
    [/Linux/, 'Linux'],
  ]);
  return {
    name:
      browser && device ? `${browser} on ${device}` : (browser ?? device ?? 'Signed-in browser'),
    phone: /iPhone|iPad|Android/.test(agent),
  };
}
