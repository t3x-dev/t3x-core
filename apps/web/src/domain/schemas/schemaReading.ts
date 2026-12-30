import type { WorkspaceSchemaDefinitionSnapshot as Binding } from '@t3x-dev/api-client';
import { repositoryBranchHref, workspaceShellLocation } from '@/domain/project/repoPath';
import {
  parseStateEntry,
  type StateEntry,
  stateWorkspaceHref,
} from '@/domain/project/workspaceEntry';
import { safeInternalReturnTo, withReturnTo } from '@/utils/navigationReturn';
import { type SchemaFieldRow, schemaFieldRows } from './schemaFieldEditing';
import { schemaStateReturn } from './schemaNavigation';

type Query = Pick<URLSearchParams, 'get' | 'has'>;

/** These addresses show one fixed definition, which cannot be edited. */
export function readsSchema(query: Query) {
  return (
    query.has('schemaCommit') || query.has('schemaRevision') || query.get('schemaMode') === 'read'
  );
}

// Older direct Studio and import links retain their original target.
export function opensStudio(query: Query) {
  if (readsSchema(query)) return false;
  return (
    query.get('schemaMode') === 'edit' ||
    query.has('workspace') ||
    query.has('candidate') ||
    query.has('importSource') ||
    query.get('demo') === '1' ||
    query.get('schemaView') === 'studio' ||
    query.get('schemaView') === 'active'
  );
}

export function schemaLink(base: string, branch: string, params: URLSearchParams) {
  if (!base.startsWith('/project/')) return repositoryBranchHref(base, '/schemas', branch, params);
  const query = new URLSearchParams(params);
  query.set('tab', 'schemas');
  return repositoryBranchHref(base, '', branch, query);
}

export function commitSchemaHref(href: string, version: string, back: string, field?: string) {
  const url = new URL(href, 'https://t3x.local');
  url.searchParams.set('schemaCommit', version);
  if (field) url.searchParams.set('schemaField', field);
  return withReturnTo(url.pathname + url.search, back);
}

export function draftSchemaHref(
  base: string,
  branch: string,
  workspace: string,
  revision: number,
  hash: string,
  field?: string,
  entry?: StateEntry
) {
  const params = new URLSearchParams({
    workspace,
    schemaRevision: String(revision),
    schemaHash: hash,
  });
  if (field) params.set('schemaField', field);
  const source = field && entry?.intent === 'propose' && entry.field === field ? entry : undefined;
  return withReturnTo(
    schemaLink(base, branch, params),
    stateWorkspaceHref(base, branch, source, 'schema')
  );
}

export function schemaReadingReturn(
  base: string,
  branch: string,
  value: string | null,
  draftField?: string | null
) {
  const state = schemaStateReturn(value, base);
  if (state) return { href: state, label: 'Back to State' };
  if (value === workspaceShellLocation(base, branch))
    return { href: value, label: 'Back to Workspace' };
  // Round-trip only the original State field. Rebuild the entire Shell address
  // to exclude private draft selectors, alternate branches and nested actions.
  if (!draftField || !value || safeInternalReturnTo(value, '') !== value) return;
  const entry = parseStateEntry(new URL(value, 'https://t3x.local').searchParams);
  if (!entry || entry === 'invalid' || entry.intent !== 'propose' || entry.field !== draftField)
    return;
  const href = stateWorkspaceHref(base, branch, entry, 'schema');
  if (value === href) return { href, label: 'Back to Workspace' };
}

export function schemaName(binding: Binding) {
  const name = binding.definition?.name ?? binding.bindings[0]?.schemaName;
  if (typeof name === 'string' && name.trim() && !/^(?:studio:|prepared:)?sha256:/i.test(name))
    return name;
  return binding.bindings[0]?.mode === 'draft_override' ? 'Composed Schema' : 'Schema definition';
}

// Repeated nodes contain a named instance between the collection and its slots.
// Never guess by leaf name or remove an arbitrary instance segment.
export function fieldAtBinding(
  binding: Binding | null | undefined,
  path: string
): SchemaFieldRow | undefined {
  if (binding?.status !== 'bound' || !binding.definition) return;
  return bindingFields(binding).resolve(path);
}

/** The section that holds the content. A library schema does not store it: its name gives it. */
function rootName({ rootKey, canonicalName }: Binding['bindings'][number]): string | undefined {
  if (typeof rootKey === 'string' && rootKey) return rootKey;
  if (typeof canonicalName !== 'string') return;
  if (canonicalName.startsWith('studio:')) return 'candidate';
  return canonicalName === 't3x/esphome-device' ? 'device' : canonicalName.split('/').at(-1);
}

export function bindingFields(binding: Binding) {
  const rows = schemaFieldRows(binding.definition ?? {});
  const children = new Map<string | null, Map<string, SchemaFieldRow | null>>();
  for (const row of rows) {
    const group = children.get(row.parentPath) ?? new Map<string, SchemaFieldRow | null>();
    group.set(row.name, group.has(row.name) ? null : row);
    children.set(row.parentPath, group);
  }
  const roots = new Set(binding.bindings.map(rootName).filter(Boolean));
  function resolve(path: string): SchemaFieldRow | undefined {
    const parts = path.replace(/^\//, '').split('/');
    if (parts.some((part) => !part)) return;
    if (roots.has(parts[0])) parts.shift();
    let current: SchemaFieldRow | undefined;
    for (let i = 0; i < parts.length; i++) {
      const next: SchemaFieldRow | null | undefined = children
        .get(current?.path ?? null)
        ?.get(parts[i]);
      if (!next) return;
      current = next;
      if (current.kind === 'node' && current.definition.repeated === true && i + 1 < parts.length)
        i++;
    }
    return current;
  }
  return { rows, resolve };
}

/** Validate a Schema source against the Shell's own branch-resolved draft.
 * The return address must never select a private workspace or authorize a write. */
export function schemaDraftReturn(
  base: string,
  branch: string,
  href: string | null,
  target?: {
    workspaceId: string;
    revision: number;
    schemaHash?: string | null;
  }
) {
  const safe = safeInternalReturnTo(href, '');
  if (!safe) return;
  const url = new URL(safe, 'https://t3x.local');
  const expected = new URL(schemaLink(base, branch, new URLSearchParams()), 'https://t3x.local');
  if (
    url.pathname !== expected.pathname ||
    url.searchParams.get('tab') !== expected.searchParams.get('tab') ||
    url.searchParams.get('branch') !== expected.searchParams.get('branch')
  )
    return;
  const q = url.searchParams;
  if (
    !q.has('schemaRevision') ||
    q.has('schemaCommit') ||
    q.has('schemaView') ||
    q.has('candidate') ||
    q.has('importSource')
  )
    return;
  const matches =
    target &&
    !!target.schemaHash &&
    q.get('workspace') === target.workspaceId &&
    q.get('schemaRevision') === String(target.revision) &&
    q.get('schemaHash') === target.schemaHash;
  // Reconstruct a Studio link for the verified draft only. Never forward an import,
  // source selection or an arbitrary editing target received in a return address.
  if (
    matches &&
    target?.schemaHash &&
    q.get('schemaBack') === 'studio' &&
    q.get('schemaCompare') === 'impact'
  ) {
    const params = new URLSearchParams({
      schemaMode: 'edit',
      workspace: target.workspaceId,
      schemaTab: 'changes',
      schemaCompare: 'impact',
      readRevision: String(target.revision),
      readHash: target.schemaHash,
    });
    return { href: schemaLink(base, branch, params), matches: true };
  }
  return { href: safe, matches: Boolean(matches) };
}
