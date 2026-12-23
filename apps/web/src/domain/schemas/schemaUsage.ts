import type { StateTreeContent } from '@/domain/project/stateViewModel';
import type { SchemaFieldRow } from './schemaFieldEditing';
import type { bindingFields } from './schemaReading';

export type SchemaUse = { path: string; value?: unknown };

// Index stored node/slot locations, never the nested keys of a JSON slot.
// A repeated node's container is not an instance. Missing values are not uses.
export function schemaUsage(fields: ReturnType<typeof bindingFields>, content: StateTreeContent) {
  const candidates = new Map<string, { row: SchemaFieldRow; use: SchemaUse } | null>();
  function consider(path: string, kind: SchemaFieldRow['kind'], value?: unknown) {
    const row = fields.resolve(path);
    if (!row || row.kind !== kind) return;
    candidates.set(path, candidates.has(path) ? null : { row, use: { path, value } });
  }
  function visit(nodes: StateTreeContent['trees'], parent: string) {
    for (const node of nodes) {
      if (!node.key || node.key.includes('/')) continue;
      const path = parent ? parent + '/' + node.key : node.key;
      const row = fields.resolve(path);
      if (
        row?.kind === 'node' &&
        (!row.definition.repeated || fields.resolve(parent)?.path === row.path)
      ) {
        consider(path, 'node');
      }
      for (const [name, value] of Object.entries(node.slots ?? {})) {
        if (name && !name.includes('/')) consider(path + '/' + name, 'slot', value);
      }
      visit(node.children ?? [], path);
    }
  }
  visit(content.trees, '');
  const usage = new Map<string, SchemaUse[]>();
  for (const item of candidates.values()) {
    if (!item) continue;
    const group = usage.get(item.row.path) ?? [];
    group.push(item.use);
    usage.set(item.row.path, group);
  }
  return usage;
}

export function visibleSchemaRows(
  rows: SchemaFieldRow[],
  query: string,
  collapsed: ReadonlySet<string>
) {
  const needle = query.trim().toLowerCase();
  const include = new Set<string>();
  if (needle) {
    for (const row of [...rows].reverse()) {
      const { slots, children, ...properties } = row.definition;
      if (
        include.has(row.path) ||
        [row.semanticPath, JSON.stringify(properties)].some((s) => s.toLowerCase().includes(needle))
      ) {
        include.add(row.path);
        if (row.parentPath) include.add(row.parentPath);
      }
    }
  } else {
    for (const row of rows) {
      if (!row.parentPath || (include.has(row.parentPath) && !collapsed.has(row.parentPath)))
        include.add(row.path);
    }
  }
  return rows.filter((row) => include.has(row.path));
}

// Repeated uses often share the root, collection and field name. Keep the
// distinguishing segments readable while the link exposes the complete path.
export function usageLabels(uses: SchemaUse[]) {
  const names = new Map<string, string>();
  if (uses.length < 2) return names;
  const parts = uses.map((use) => use.path.split('/'));
  const first = parts[0];
  let start = 0,
    end = 0;
  while (
    start < first.length - 1 &&
    parts.every((p) => p[start] === first[start] && p.length > start + 1)
  )
    start++;
  while (parts.every((p) => p.length > start + end + 1 && p.at(-end - 1) === first.at(-end - 1)))
    end++;
  for (const [index, use] of uses.entries()) {
    const path = parts[index];
    names.set(use.path, path.slice(start, path.length - end).join('/'));
  }
  return names;
}
