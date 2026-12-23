import {
  type BuildStatePointRowsOptions,
  buildStatePointRows,
  indexStatePointValues,
  type StatePointRow,
  type StateTreeContent,
} from './stateViewModel';

/** Only quote strings which could be mistaken for a non-string or a UI placeholder. */
export function stateScalarLabel(value: unknown): string {
  if (value === undefined) return 'Absent';
  if (typeof value !== 'string') return String(value);
  if (
    !value.trim() ||
    value.trim() !== value ||
    /^(?:true|false|null|undefined|empty(?: object| list)?|absent|missing|unavailable|[-—]|[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:e[+-]?[0-9]+)?|[0-9]+ (?:items?|fields?))$/i.test(
      value
    ) ||
    /^["[{]/.test(value)
  ) {
    return JSON.stringify(value);
  }
  return value;
}

export function stateValueType(value: unknown): string {
  if (value === undefined) return 'absent';
  if (value === null) return 'null';
  return Array.isArray(value) ? 'array' : typeof value;
}

/** State inspects stored types. Other consumers retain their own legacy summaries. */
export function buildStoredStateRows(
  content: StateTreeContent,
  options: BuildStatePointRowsOptions = {}
): StatePointRow[] {
  const values = indexStatePointValues(content);
  return buildStatePointRows(content, options).map((row, index) => {
    const entry = values.get(row.path);
    if (!entry) {
      return {
        ...row,
        id: `ambiguous:${index}:${row.path}`,
        expandable: false,
        type: 'unknown',
        value: 'Unavailable',
      };
    }
    const { value } = entry;
    const type = stateValueType(value);
    if (value === null || typeof value !== 'object') {
      return { ...row, type, value: stateScalarLabel(value) };
    }
    const count = Object.keys(value).length;
    const unit = Array.isArray(value) ? 'item' : 'field';
    return {
      ...row,
      type,
      expandable: count > 0,
      value: count
        ? `${count} ${unit}${count === 1 ? '' : 's'}`
        : type === 'array'
          ? 'Empty list'
          : 'Empty object',
    };
  });
}

export function isOverviewFolder(row: StatePointRow): boolean {
  return row.depth === 1 && (row.type === 'object' || row.type === 'array');
}

export interface StateFieldTreeRow extends StatePointRow {
  parentPath: string | null;
  collapseByDefault?: boolean;
}

export function filterStateStructureRows<Row extends StateFieldTreeRow>(
  rows: Row[],
  query: string
): Row[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return rows;

  const rowById = new Map(rows.map((row) => [row.id, row]));
  const includedIds = new Set<string>();
  for (const row of rows) {
    const matches = [row.path, row.key, row.type, row.value, row.statusLabel].some((value) =>
      value.toLowerCase().includes(normalized)
    );
    if (!matches) continue;

    includedIds.add(row.id);
    let ancestorPath = row.parentPath;
    while (ancestorPath) {
      includedIds.add(ancestorPath);
      ancestorPath = rowById.get(ancestorPath)?.parentPath ?? null;
    }
  }

  return rows.filter((row) => includedIds.has(row.id));
}

export function filterCollapsedStateRows<Row extends StateFieldTreeRow>(
  rows: Row[],
  isExpanded: (row: Row) => boolean
): Row[] {
  const rowById = new Map(rows.map((row) => [row.id, row]));
  return rows.filter((row) => {
    let ancestorPath = row.parentPath;
    while (ancestorPath) {
      const ancestor = rowById.get(ancestorPath);
      if (ancestor?.expandable && !isExpanded(ancestor)) return false;
      ancestorPath = ancestor?.parentPath ?? null;
    }
    return true;
  });
}

export function isStateStructureRowExpanded(
  row: StateFieldTreeRow,
  overrides: Record<string, boolean>,
  expandChanged = false
): boolean {
  return overrides[row.id] ?? (expandChanged || !row.collapseByDefault);
}
