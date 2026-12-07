// This pack deliberately supports mapping roots only. Never silently lose a native
// scalar root (for example a GitHub Actions name) through semantic conversion.
export function toContent(value) {
  const mapping = (item) => item !== null && typeof item === 'object' && !Array.isArray(item);
  function node(key, item) {
    if (!mapping(item)) throw new Error(`Root ${key} must be a mapping`);
    const entries = Object.entries(item);
    return {
      key,
      slots: Object.fromEntries(entries.filter(([, v]) => !mapping(v))),
      children: entries.filter(([, v]) => mapping(v)).map(([k, v]) => node(k, v)),
    };
  }
  if (!mapping(value)) throw new Error('Project content must be a mapping');
  return { trees: Object.entries(value).map(([key, item]) => node(key, item)), relations: [] };
}
