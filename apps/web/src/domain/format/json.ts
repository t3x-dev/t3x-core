import { JSON_SCHEMA, load } from 'js-yaml';

/** Convert the selected projection only. A parse failure is never a copyable payload. */
export function jsonFromYaml(yaml: string): string | null {
  try {
    return JSON.stringify(load(yaml, { schema: JSON_SCHEMA }) ?? null, null, 2);
  } catch {
    return null;
  }
}

// JSON.stringify with two-space indentation puts nonempty containers on
// separate lines. Quoted strings always end in a quote or a comma.
export function jsonFoldEnds(lines: readonly string[]) {
  const stack: number[] = [];
  const ends = new Map<number, number>();
  lines.forEach((line, index) => {
    if (line.endsWith('{') || line.endsWith('[')) stack.push(index);
    else if (/^\s*[}\]]/.test(line)) {
      const start = stack.pop();
      if (start !== undefined) ends.set(start, index);
    }
  });
  return ends;
}

export function matchingCodeLines(lines: readonly string[], search: string) {
  const matches: number[] = [];
  if (search) {
    lines.forEach((line, i) => {
      if (line.toLowerCase().includes(search)) matches.push(i);
    });
  }
  return matches;
}

/** Source paths for Review's two-space JSON projection, including nested array items. */
export function jsonLinePaths(lines: readonly string[]) {
  const parents: { path: string; next: number }[] = [];
  return lines.map((line) => {
    const body = line.trimStart();
    if (body.startsWith('}') || body.startsWith(']')) return parents.pop()?.path || null;
    const parent = parents.at(-1);
    let path = '';
    if (parent) {
      const key = body.match(/^("(?:[^"\\]|\\.)*"):/);
      const name = key ? JSON.parse(key[1]) : String(parent.next++);
      path = parent.path ? `${parent.path}/${name}` : name;
    }
    if (body.endsWith('{') || body.endsWith('[')) parents.push({ path, next: 0 });
    return path || null;
  });
}
