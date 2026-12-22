import type { WorkspaceSchemaDefinitionSnapshot as Binding } from '@t3x-dev/api-client';
import { repositoryBranchHref, workspaceShellLocation } from '@/domain/project/repoPath';
import { withReturnTo } from '@/utils/navigationReturn';
import { type SchemaFieldRow, schemaFieldRows } from './schemaFieldEditing';
import { schemaStateReturn } from './schemaNavigation';

type Query = Pick<URLSearchParams, 'get' | 'has'>;

// Older direct Studio and import links retain their original target.
export function opensStudio(query: Query) {
  if (
    query.has('schemaCommit') ||
    query.has('schemaRevision') ||
    query.get('schemaMode') === 'read'
  )
    return false;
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

export function commitSchemaHref(href: string, digest: string, back: string, field?: string) {
  const url = new URL(href, 'https://t3x.local');
  url.searchParams.set('schemaCommit', digest);
  if (field) url.searchParams.set('schemaField', field);
  return withReturnTo(url.pathname + url.search, back);
}

export function draftSchemaHref(
  base: string,
  branch: string,
  workspace: string,
  revision: number,
  hash: string,
  field?: string
) {
  const params = new URLSearchParams({
    workspace,
    schemaRevision: String(revision),
    schemaHash: hash,
  });
  if (field) params.set('schemaField', field);
  return withReturnTo(schemaLink(base, branch, params), workspaceShellLocation(base, branch));
}

export function schemaReadingReturn(base: string, branch: string, value: string | null) {
  const state = schemaStateReturn(value, base);
  if (state) return { href: state, label: 'Back to State' };
  if (value === workspaceShellLocation(base, branch))
    return { href: value, label: 'Back to Workspace' };
}

export function schemaVersion(binding: Binding) {
  const identity = binding.bindings[0];
  if (identity?.mode === 'draft_override')
    return typeof identity.compositionRevision === 'number'
      ? 'Composition r' + identity.compositionRevision
      : 'Workspace definition';
  return typeof identity?.version === 'string' ? identity.version : 'Bound definition';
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
  const parts = path.replace(/^\//, '').split('/');
  if (parts.some((part) => !part)) return;
  const rows = schemaFieldRows(binding.definition);
  const roots = new Set(
    binding.bindings
      .map((b) => b.rootKey)
      .filter((key): key is string => typeof key === 'string' && !!key)
  );
  if (roots.has(parts[0])) parts.shift();
  let parent: string | null = null;
  let current: SchemaFieldRow | undefined;
  for (let i = 0; i < parts.length; i++) {
    const matches = rows.filter((row) => row.parentPath === parent && row.name === parts[i]);
    if (matches.length !== 1) return;
    current = matches[0];
    if (current.kind === 'node' && current.definition.repeated === true && i + 1 < parts.length)
      i++;
    parent = current.path;
  }
  return current;
}
