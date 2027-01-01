import { type AnyDB, findMaterialsByIds } from '@t3x-dev/storage';
import { z } from 'zod';
import { hasParts, readMaterialPages } from '../material-pages';
import type { AssistantCapabilities } from './contracts';
import { bounded } from './read-tools';
import type { ToolContext } from './tool-context';

interface SourceTable {
  materialId?: string;
  title?: string;
  sheet?: string;
  columns: string[];
  rows: string[][];
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replaceAll('\\|', '|'));

/** CSV and Excel files are stored as Markdown tables, so one reader covers every document. */
export function tablesInText(content: string): Pick<SourceTable, 'sheet' | 'columns' | 'rows'>[] {
  const lines = content.split('\n');
  const tables: Pick<SourceTable, 'sheet' | 'columns' | 'rows'>[] = [];
  let sheet: string | undefined;
  for (let index = 0; index < lines.length; index++) {
    const heading = /^## Sheet: (.+)$/.exec(lines[index]!)?.[1];
    if (heading) sheet = heading.trim();
    if (
      !lines[index]!.trim().startsWith('|') ||
      !/^\|(?:\s*:?-{3,}:?\s*\|)+$/.test(lines[index + 1]?.trim() ?? '')
    )
      continue;
    const seen = new Set<string>();
    const columns = cells(lines[index]!).map((name, column) => {
      let unique = name || `Column ${column + 1}`;
      if (seen.has(unique)) unique = `${unique} (${column + 1})`;
      seen.add(unique);
      return unique;
    });
    const rows: string[][] = [];
    for (index += 2; lines[index]?.trim().startsWith('|'); index++) rows.push(cells(lines[index]!));
    tables.push({ sheet, columns, rows });
  }
  return tables;
}

const NUMBER =
  /^([$€£¥])?([-+]?)([$€£¥])?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)(e[-+]?\d+)?(%)?$/i;

/** Accept only unambiguous numbers. Anything else is reported as skipped, never guessed. */
function readNumber(raw: string) {
  const negative = /^\(.+\)$/.test(raw);
  const match = NUMBER.exec((negative ? raw.slice(1, -1) : raw).replace(/\s/g, ''));
  if (!match) return;
  const [, before, sign, after, digits = '', exponent = '', percent] = match;
  const value = Number(digits.replaceAll(',', '') + exponent) * (sign === '-' ? -1 : 1);
  if (!Number.isFinite(value)) return;
  return {
    value: negative ? -value : value,
    decimals: exponent ? 12 : Math.min(12, digits.split('.')[1]?.length ?? 0),
    unit: percent ?? before ?? after ?? '',
  };
}

const operations = ['count', 'count_unique', 'sum', 'average', 'min', 'max', 'median'] as const;
const comparisons = [
  'equals',
  'not_equals',
  'contains',
  'greater_than',
  'at_least',
  'less_than',
  'at_most',
  'is_empty',
  'is_not_empty',
] as const;
const column = z.string().min(1).max(300);

export const tableRequest = z.strictObject({
  materialId: z.string().max(200).optional().describe('Needed only when several tables exist.'),
  sheet: z.string().max(200).optional(),
  where: z
    .array(
      z.strictObject({
        column,
        is: z.enum(comparisons),
        value: z.union([z.string().max(500), z.number()]).optional(),
      })
    )
    .max(8)
    .default([])
    .describe('Every condition must match. Text ignores case.'),
  groupBy: z.array(column).max(3).default([]),
  calculate: z
    .array(z.strictObject({ operation: z.enum(operations), column: column.optional() }))
    .max(8)
    .default([])
    .describe('Leave empty to read matching rows. count without a column counts rows.'),
  sortBy: z
    .strictObject({
      column: column.describe('A column, or a result such as "sum of Amount".'),
      descending: z.boolean().default(false),
    })
    .optional(),
  limit: z.number().int().min(1).max(50).default(20),
});

class TableRequestError extends Error {}

function matches(cell: string, is: (typeof comparisons)[number], expected: string) {
  if (is === 'is_empty') return !cell;
  if (is === 'is_not_empty') return !!cell;
  const left = readNumber(cell)?.value;
  const right = readNumber(expected)?.value;
  const same =
    left !== undefined && right !== undefined
      ? left === right
      : cell.toLowerCase() === expected.toLowerCase();
  if (is === 'equals') return same;
  if (is === 'not_equals') return !same;
  if (is === 'contains') return cell.toLowerCase().includes(expected.toLowerCase());
  if (left === undefined || right === undefined) {
    // ISO dates order correctly as text. No other text has a safe order.
    const date = /^\d{4}-\d{2}(?:-\d{2})?/;
    if (!date.test(cell) || !date.test(expected)) return false;
    const order = cell < expected ? -1 : cell > expected ? 1 : 0;
    return is === 'greater_than'
      ? order > 0
      : is === 'at_least'
        ? order >= 0
        : is === 'less_than'
          ? order < 0
          : order <= 0;
  }
  switch (is) {
    case 'greater_than':
      return left > right;
    case 'at_least':
      return left >= right;
    case 'less_than':
      return left < right;
    default:
      return left <= right;
  }
}

const compare = (left: unknown, right: unknown) => {
  const a = typeof left === 'number' ? left : readNumber(String(left ?? ''))?.value;
  const b = typeof right === 'number' ? right : readNumber(String(right ?? ''))?.value;
  if (a !== undefined && b !== undefined) return a - b;
  return String(left ?? '').localeCompare(String(right ?? ''));
};

export function calculateTable(table: SourceTable, request: z.infer<typeof tableRequest>) {
  const indexOf = (name: string) => {
    const exact = table.columns.indexOf(name);
    const index =
      exact >= 0
        ? exact
        : table.columns.findIndex((item) => item.toLowerCase() === name.trim().toLowerCase());
    if (index < 0)
      throw new TableRequestError(
        `There is no column "${name}". Columns: ${table.columns.join(', ')}`
      );
    return index;
  };
  const conditions = request.where.map(({ column: name, is, value }) => {
    if (value === undefined && is !== 'is_empty' && is !== 'is_not_empty')
      throw new TableRequestError(`The condition on "${name}" needs a value.`);
    return { index: indexOf(name), is, value: String(value ?? '') };
  });
  const matched = table.rows.filter((row) =>
    conditions.every(({ index, is, value }) => matches(row[index] ?? '', is, value))
  );
  const warnings = new Set<string>();
  const about = {
    title: table.title,
    sheet: table.sheet,
    materialId: table.materialId,
    columns: table.columns,
    totalRows: table.rows.length,
    matchedRows: matched.length,
  };
  const calculations = request.calculate.map(({ operation, column: name }) => {
    if (!name && operation !== 'count')
      throw new TableRequestError(`The operation ${operation} needs a column.`);
    const index = name === undefined ? undefined : indexOf(name);
    return {
      operation,
      index,
      label: index === undefined ? 'rows' : `${operation} of ${table.columns[index]}`,
    };
  });

  let results: Record<string, unknown>[];
  if (!calculations.length && !request.groupBy.length) {
    results = matched.map((row) =>
      Object.fromEntries(table.columns.map((name, index) => [name, row[index] ?? '']))
    );
  } else {
    const keys = request.groupBy.map(indexOf);
    const groups = new Map<string, string[][]>();
    if (!keys.length) groups.set('', matched);
    for (const row of keys.length ? matched : []) {
      const id = JSON.stringify(keys.map((index) => row[index] ?? ''));
      const group = groups.get(id);
      if (group) group.push(row);
      else groups.set(id, [row]);
    }
    const all = calculations.length
      ? calculations
      : [{ operation: 'count' as const, index: undefined, label: 'rows' }];
    results = [...groups.values()].map((rows) => {
      const entry: Record<string, unknown> = Object.fromEntries(
        keys.map((index) => [table.columns[index]!, rows[0]?.[index] ?? ''])
      );
      for (const { operation, index, label } of all) {
        if (index === undefined) {
          entry[label] = rows.length;
          continue;
        }
        const filled = rows.map((row) => row[index] ?? '').filter(Boolean);
        if (operation === 'count') entry[label] = filled.length;
        else if (operation === 'count_unique') entry[label] = new Set(filled).size;
        else entry[label] = aggregate(operation, filled, table.columns[index]!, warnings);
      }
      return entry;
    });
  }
  if (request.sortBy) {
    const { column: by, descending } = request.sortBy;
    const key = Object.keys(results[0] ?? {}).find(
      (name) => name.toLowerCase() === by.trim().toLowerCase()
    );
    if (results.length && !key)
      throw new TableRequestError(
        `Cannot sort by "${by}". Choose one of: ${Object.keys(results[0]!).join(', ')}`
      );
    if (key) results.sort((left, right) => compare(left[key], right[key]) * (descending ? -1 : 1));
  }
  return {
    ...about,
    results: results.slice(0, request.limit),
    ...(results.length > request.limit
      ? { partial: true, resultCount: results.length, shown: request.limit }
      : {}),
    ...(warnings.size ? { warnings: [...warnings].slice(0, 8) } : {}),
  };
}

function aggregate(
  operation: 'sum' | 'average' | 'min' | 'max' | 'median',
  filled: string[],
  name: string,
  warnings: Set<string>
) {
  const numbers = filled.flatMap((cell) => readNumber(cell) ?? []);
  if (numbers.length < filled.length)
    warnings.add(`${name}: some values are not plain numbers and were left out.`);
  if (new Set(numbers.map(({ unit }) => unit)).size > 1)
    warnings.add(`${name}: values use different currencies or units, so the result mixes them.`);
  if (!numbers.length) return null;
  const values = numbers.map(({ value }) => value).sort((a, b) => a - b);
  const total = () => {
    // Remove binary rounding noise without hiding real decimals.
    const decimals = numbers.reduce((most, item) => Math.max(most, item.decimals), 0);
    return Number(values.reduce((sum, value) => sum + value, 0).toFixed(decimals));
  };
  const middle = Math.floor(values.length / 2);
  switch (operation) {
    case 'sum':
      return total();
    case 'average':
      return Number((total() / values.length).toPrecision(12));
    case 'min':
      return values[0]!;
    case 'max':
      return values.at(-1)!;
    case 'median':
      return values.length % 2
        ? values[middle]!
        : Number(((values[middle - 1]! + values[middle]!) / 2).toPrecision(12));
  }
}

export function createTableTools(db: AnyDB, { capability, prepared, version }: ToolContext) {
  const tablesOf = (source: { materialId?: string; title?: string; content: string }) =>
    tablesInText(source.content).map(
      (table): SourceTable => ({ ...table, materialId: source.materialId, title: source.title })
    );
  const shown = prepared.sources.flatMap(tablesOf);
  // The context holds only the beginning of a long file. A total needs every row of it.
  let complete: Promise<SourceTable[]> | undefined;
  const readAll = async () => {
    const ids = prepared.sources.flatMap(({ materialId }) => materialId ?? []);
    const long = new Map(
      (await findMaterialsByIds(db, ids)).flatMap((found) =>
        hasParts(found) ? [[found.id, found] as const] : []
      )
    );
    const all: SourceTable[] = [];
    for (const source of prepared.sources) {
      const material = long.get(source.materialId ?? '');
      const content = material ? (await readMaterialPages(db, material)).join('') : source.content;
      all.push(...tablesOf({ ...source, content: content || source.content }));
    }
    return all;
  };
  const tools: AssistantCapabilities = {};
  if (!shown.length) return tools;
  tools.calculateTable = capability(
    'calculateTable',
    'Read, filter, group and calculate over every row of a table in the selected documents, such as a CSV or Excel file. Use it for any total, average, count, ranking or comparison. It reads the complete file even when the excerpt in context is partial, and it never changes the file or the Draft.',
    tableRequest,
    async (request) => {
      complete ??= readAll();
      const tables = await complete;
      const found = tables.filter(
        (table) =>
          (!request.materialId || table.materialId === request.materialId) &&
          (!request.sheet || table.sheet?.toLowerCase() === request.sheet.toLowerCase())
      );
      if (found.length !== 1)
        return bounded({
          ...version,
          status: 'choose_table',
          tables: tables.slice(0, 30).map(({ rows, ...table }) => ({
            ...table,
            columns: table.columns.slice(0, 40),
            totalRows: rows.length,
          })),
        });
      try {
        return bounded({ ...version, ...calculateTable(found[0]!, request) });
      } catch (error) {
        if (!(error instanceof TableRequestError)) throw error;
        return { ...version, status: 'invalid_request', message: error.message };
      }
    }
  );
  return tools;
}
