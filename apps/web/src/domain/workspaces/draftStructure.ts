import { semanticContentToPlain } from '@/domain/project/stateViewModel';

export type DraftYValue =
  | string
  | number
  | boolean
  | null
  | DraftYValue[]
  | { [key: string]: DraftYValue };

export type DraftYOp =
  | { define: { path: string } }
  | { drop: { path: string } }
  | { rename: { path: string; to: string } }
  | { set: { path: string; value: DraftYValue } }
  | { unset: { path: string } }
  | { populate: { path: string; values: Record<string, DraftYValue> } }
  | { append: { path: string; value: DraftYValue } }
  | { move: { from: string; to: string } }
  | { clone: { from: string; to: string } }
  | { nest: { path: string; keys: string[]; under: string } }
  | { split: { path: string; into: Record<string, string[]> } }
  | { fold: { path: string } }
  | { merge: { path: string; keys: string[]; into: string } }
  | { sort: { path: string; by?: string; order?: 'asc' | 'desc' } }
  | { unique: { path: string; by?: string } }
  | { pick: { path: string; keys: string[] } }
  | { omit: { path: string; keys: string[] } }
  | {
      assert: {
        path: string;
        equals?: DraftYValue;
        exists?: boolean;
        type?: 'mapping' | 'sequence' | 'scalar';
      };
    };

type OpName<Op> = Op extends unknown ? keyof Op & string : never;
export type DraftYOpName = OpName<DraftYOp>;

export type DraftNodeKind = 'mapping' | 'sequence' | 'scalar' | 'tree';

export interface DraftStructureNode {
  path: string;
  key: string;
  kind: DraftNodeKind;
  value: unknown;
  preview: string;
  depth: number;
  parentPath: string | null;
  childKeys: string[];
  expandable: boolean;
}

export const DRAFT_YOP_NAMES = [
  'define',
  'drop',
  'rename',
  'set',
  'unset',
  'populate',
  'append',
  'move',
  'clone',
  'nest',
  'split',
  'fold',
  'merge',
  'sort',
  'unique',
  'pick',
  'omit',
  'assert',
] as const satisfies readonly DraftYOpName[];

export function isSemanticEnvelope(value: unknown): value is {
  domain: string;
  content: { trees: unknown[]; relations: unknown[] };
} {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const document = value as Record<string, unknown>;
  if (document.domain !== 't3x.dev/semantic-content') return false;
  const content = document.content;
  if (!content || typeof content !== 'object' || Array.isArray(content)) return false;
  return Array.isArray((content as { trees?: unknown }).trees);
}

/**
 * Both versions at the paths that people see, because moves are recorded with those paths. Null
 * when they also differ in something that has no such path.
 */
export function versionsByShownPath(before: unknown, after: unknown) {
  const relations = (value: unknown) =>
    JSON.stringify(isSemanticEnvelope(value) ? (value.content.relations ?? []) : []);
  if (relations(before) !== relations(after)) return null;
  const shown = (value: unknown) =>
    isSemanticEnvelope(value)
      ? semanticContentToPlain({ trees: value.content.trees } as never)
      : value;
  return { before: shown(before), after: shown(after) };
}

export function formatDraftValue(value: unknown): string {
  if (value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || value === null)
    return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return '';
  }
}

export function previewDraftValue(value: unknown): string {
  if (value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || value === null)
    return String(value);
  if (Array.isArray(value)) return `${value.length} ${value.length === 1 ? 'item' : 'items'}`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value);
    if (isTreeNode(value)) {
      const title = (value.slots as { title?: unknown } | undefined)?.title;
      if (typeof title === 'string' && title.trim()) return title;
    }
    return keys.length ? `${keys.length} ${keys.length === 1 ? 'field' : 'fields'}` : 'empty';
  }
  return '';
}

export function joinDraftPath(parent: string, segment: string) {
  return parent ? `${parent}/${segment}` : segment;
}

export function draftPathSegment(key: string) {
  if (/^[A-Za-z0-9_.-]+$/.test(key)) return key;
  return `"${key.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Finds an entry by its key. Everything up to the bracket is the key, so it takes no quotes. */
export function draftMatchSegment(key: string) {
  return /[/\]]/.test(key) ? `[key=${draftPathSegment(key)}]` : `[key=${key}]`;
}

export function lastDraftPathSegment(path: string) {
  const parts = path.split('/').filter(Boolean);
  return parts.at(-1) ?? path;
}

export function parentDraftPath(path: string) {
  const parts = path.split('/').filter(Boolean);
  return parts.length > 1 ? parts.slice(0, -1).join('/') : '';
}

export function walkDraftStructure(current: unknown): DraftStructureNode[] {
  if (isSemanticEnvelope(current)) {
    return walkValue(current.content.trees, 'content/trees', 'trees', 0, 'content');
  }
  if (current === undefined || current === null) return [];
  if (typeof current !== 'object') {
    return [
      {
        path: '',
        key: 'root',
        kind: 'scalar',
        value: current,
        preview: previewDraftValue(current),
        depth: 0,
        parentPath: null,
        childKeys: [],
        expandable: false,
      },
    ];
  }
  if (Array.isArray(current)) return walkValue(current, '', 'root', 0, null);
  return Object.entries(current).flatMap(([key, value]) =>
    walkValue(value, draftPathSegment(key), key, 0, '')
  );
}

/** Only paths with a visible target in the Structure tool can be selected from Chat. */
export function draftStructureRows(current: unknown): DraftStructureNode[] {
  const nodes = walkDraftStructure(current);
  if (!isSemanticEnvelope(current)) return nodes;
  const rows = nodes.filter((node) => node.path !== 'content/trees');
  const relations = current.content.relations;
  if (Array.isArray(relations) && relations.length)
    rows.push(
      ...walkDraftStructure({ content: { relations } }).filter((node) =>
        node.path.startsWith('content/relations')
      )
    );
  return rows;
}

export function draftOpReason(op: DraftYOp) {
  const name = Object.keys(op)[0] ?? 'edit';
  const body = Object.values(op)[0] as { path?: string; from?: string };
  return `${name} ${body.path ?? body.from ?? ''}`.trim();
}

export function nextAuthoringRequestId() {
  return `manual-${crypto.randomUUID()}`;
}

function isTreeNode(value: unknown): value is {
  key?: string;
  slots?: Record<string, unknown>;
  children?: unknown[];
} {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  return (
    keys.every((key) => key === 'key' || key === 'slots' || key === 'children') &&
    keys.includes('slots')
  );
}

function walkValue(
  value: unknown,
  path: string,
  key: string,
  depth: number,
  parentPath: string | null
): DraftStructureNode[] {
  if (Array.isArray(value)) {
    const keyed = value.every(
      (item) =>
        item &&
        typeof item === 'object' &&
        !Array.isArray(item) &&
        typeof (item as { key?: unknown }).key === 'string'
    );
    const node: DraftStructureNode = {
      path,
      key,
      kind: 'sequence',
      value,
      preview: previewDraftValue(value),
      depth,
      parentPath,
      childKeys: keyed
        ? value.map((item) => String((item as { key: string }).key))
        : value.map((_, index) => String(index)),
      expandable: value.length > 0,
    };
    const children = value.flatMap((item, index) => {
      if (keyed) {
        const itemKey = String((item as { key: string }).key);
        return walkValue(
          item,
          joinDraftPath(path, draftMatchSegment(itemKey)),
          itemKey,
          depth + 1,
          path
        );
      }
      return walkValue(item, joinDraftPath(path, `[${index}]`), String(index), depth + 1, path);
    });
    return [node, ...children];
  }
  if (isTreeNode(value)) {
    const slots = value.slots ?? {};
    const children = Array.isArray(value.children) ? value.children : [];
    const childKeys = [
      ...Object.keys(slots),
      ...children.flatMap((child) =>
        child &&
        typeof child === 'object' &&
        !Array.isArray(child) &&
        typeof (child as { key?: unknown }).key === 'string'
          ? [String((child as { key: string }).key)]
          : []
      ),
    ];
    const node: DraftStructureNode = {
      path,
      key,
      kind: 'tree',
      value,
      preview: previewDraftValue(value),
      depth,
      parentPath,
      childKeys,
      expandable: childKeys.length > 0,
    };
    const slotNodes = Object.entries(slots).flatMap(([slotKey, slotValue]) =>
      walkValue(
        slotValue,
        joinDraftPath(path, `slots/${draftPathSegment(slotKey)}`),
        slotKey,
        depth + 1,
        path
      )
    );
    const childNodes = children.flatMap((child) => {
      if (!child || typeof child !== 'object' || Array.isArray(child)) return [];
      const itemKey =
        typeof (child as { key?: unknown }).key === 'string' ? (child as { key: string }).key : '';
      if (!itemKey) return [];
      return walkValue(
        child,
        joinDraftPath(path, `children/${draftMatchSegment(itemKey)}`),
        itemKey,
        depth + 1,
        path
      );
    });
    return [node, ...slotNodes, ...childNodes];
  }
  if (value && typeof value === 'object') {
    const keys = Object.keys(value);
    const node: DraftStructureNode = {
      path,
      key,
      kind: 'mapping',
      value,
      preview: previewDraftValue(value),
      depth,
      parentPath,
      childKeys: keys,
      expandable: keys.length > 0,
    };
    const children = Object.entries(value).flatMap(([childKey, childValue]) =>
      walkValue(
        childValue,
        joinDraftPath(path, draftPathSegment(childKey)),
        childKey,
        depth + 1,
        path
      )
    );
    return [node, ...children];
  }
  return [
    {
      path,
      key,
      kind: 'scalar',
      value,
      preview: previewDraftValue(value),
      depth,
      parentPath,
      childKeys: [],
      expandable: false,
    },
  ];
}
