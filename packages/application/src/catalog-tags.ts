/** Public catalog tag identity is case-insensitive; spelling follows first adoption. */
export function catalogTagKey(tag: string): string {
  return tag.trim().toLowerCase();
}

export function normalizeCatalogTags(
  tags: readonly string[],
  existing: readonly string[] = []
): string[] {
  const firstSpelling = new Map<string, string>();
  for (const value of existing) {
    const tag = value.trim();
    const key = catalogTagKey(tag);
    if (key && !firstSpelling.has(key)) firstSpelling.set(key, tag);
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of tags) {
    const tag = value.trim();
    const key = catalogTagKey(tag);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(firstSpelling.get(key) ?? tag);
  }
  return result;
}
