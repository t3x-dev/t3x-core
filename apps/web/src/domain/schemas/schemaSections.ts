import { schemaLink, schemaReadingReturn } from './schemaReading';

export const schemaSections = ['Structure', 'Relations', 'Rules', 'Changes', 'Versions'] as const;
export type SchemaSection = (typeof schemaSections)[number];

export function schemaSection(value?: string | null): SchemaSection {
  return schemaSections.find((item) => item.toLowerCase() === value) ?? 'Structure';
}

export function setSchemaSection(params: URLSearchParams, value: SchemaSection) {
  if (value === 'Structure') params.delete('schemaTab');
  else params.set('schemaTab', value.toLowerCase());
}

// Only carry reader provenance, never an arbitrary URL, a candidate or an import action.
export function studioReaderHref(
  base: string,
  branch: string,
  source: URLSearchParams,
  section: SchemaSection,
  field?: string,
  verifiedDraft?: { id: string; revision: number; hash?: string | null }
) {
  const result = new URLSearchParams({ schemaMode: 'read' });
  const commit = source.get('readCommit');
  const revision = source.get('readRevision');
  const hash = source.get('readHash');
  const target = source.get('workspace');
  if (commit) result.set('schemaCommit', commit);
  else if (revision && target && hash) {
    result.set('workspace', target);
    // Saving the candidate advances Workspace revision without adopting the candidate.
    // Follow only this verified draft and binding. A stale direct reader link still fails closed.
    const unchanged =
      verifiedDraft?.id === target &&
      verifiedDraft.hash === hash &&
      /^(0|[1-9]\d*)$/.test(revision) &&
      verifiedDraft.revision >= Number(revision);
    result.set('schemaRevision', unchanged ? String(verifiedDraft.revision) : revision);
    result.set('schemaHash', hash);
  }
  const origin = source.get('schemaField');
  if (origin) result.set('schemaField', origin);
  if (field) result.set('definitionField', field);
  const back = schemaReadingReturn(
    base,
    branch,
    source.get('returnTo'),
    result.has('schemaRevision') ? origin : null
  );
  if (back) result.set('returnTo', back.href);
  setSchemaSection(result, section);
  return schemaLink(base, branch, result);
}

export function readingIdentity(href: string) {
  const url = new URL(href, 'https://t3x.local');
  url.searchParams.delete('schemaMode');
  url.searchParams.delete('schemaTab');
  url.searchParams.sort();
  return url.pathname + url.search;
}
