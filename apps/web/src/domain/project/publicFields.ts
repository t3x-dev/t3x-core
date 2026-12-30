import type { PublicRepository, PublicTreeNode } from '@t3x-dev/api-client';

type Values = NonNullable<PublicRepository['values']>;
type Content = NonNullable<Values['content']>;

/** Do not flatten names to dotted paths or silently discard a duplicate. */
function publicValues(content: Content) {
  let ambiguous = false;
  function group(slots: Record<string, unknown>, children: PublicTreeNode[]) {
    const entries: [string, unknown][] = Object.entries(slots);
    for (const child of children) entries.push([child.key, group(child.slots, child.children)]);
    const result = Object.fromEntries(entries);
    if (Object.keys(result).length !== entries.length) ambiguous = true;
    return result;
  }
  const fields = group(content.rootValues ?? {}, content.trees);
  return ambiguous ? content : fields;
}

export type PublicField = {
  name: string;
  path: string;
  value: unknown;
  children: PublicField[];
  /** Opening and closing lines in the two-space JSON view of this exact response. */
  line: number;
  end: number;
};

function pathPart(name: string) {
  return !name || name.trim() !== name || /[./→"\\[\]\n\r\t]/u.test(name)
    ? JSON.stringify(name)
    : name;
}

export function publicFields(content: Content) {
  const value = publicValues(content);
  const leaves: PublicField[] = [];
  let line = 0;
  function visit(parent: object, path: string[]): PublicField[] {
    return Object.entries(parent).map(([key, item]) => {
      const part = Array.isArray(parent) ? `[${key}]` : pathPart(key);
      const next = [...path, part];
      const start = ++line;
      const children = item !== null && typeof item === 'object' ? visit(item, next) : [];
      if (children.length) line++;
      const field = {
        name: Array.isArray(parent) ? `Item ${Number(key) + 1}` : key || '""',
        path: next.join(' / '),
        value: item,
        children,
        line: start,
        end: line,
      };
      if (!children.length) leaves.push(field);
      return field;
    });
  }
  const roots = visit(value, []);
  return { roots, leaves, value };
}

/** Only use the article layout when it accounts for every field. */
export function publicDocument(roots: PublicField[], schema: Values['schema']) {
  const root = roots[0];
  if (
    schema?.name !== 't3x/document' ||
    roots.length !== 1 ||
    root?.name !== 'document' ||
    root.children.length !== 2
  )
    return null;
  const overview = root.children.find((item) => item.name === 'overview');
  const sections = root.children.find((item) => item.name === 'sections');
  if (!overview || !sections?.children.length) return null;
  function text(field: PublicField, name: string) {
    return field.children.find(
      (item): item is PublicField & { value: string } =>
        item.name === name && typeof item.value === 'string' && item.value.trim().length > 0
    );
  }
  const title = text(overview, 'title');
  const summary = text(overview, 'summary');
  if (!title || !summary || overview.children.length !== 2) return null;
  const chapters = [];
  for (const section of sections.children) {
    const heading = text(section, 'title');
    const body = text(section, 'body');
    if (!heading || !body || section.children.length !== 2) return null;
    chapters.push({ heading, body });
  }
  return { title, summary, chapters };
}

export function fieldText(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}

export function findPublicFields(fields: PublicField[], query: string) {
  const term = query.trim().toLowerCase();
  if (!term) return [];
  return fields.filter(({ name, path, value }) =>
    [
      name,
      path,
      path.replaceAll(' / ', '/'),
      path.replaceAll(' / ', '.'),
      path.replaceAll(' / [', '[').replaceAll(' / ', '.'),
      fieldText(value),
    ].some((part) => part.toLowerCase().includes(term))
  );
}
