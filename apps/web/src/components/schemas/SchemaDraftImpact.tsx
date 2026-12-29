'use client';

import type { SchemaEvolutionImpact } from '@t3x-dev/api-client';
import { ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMemo } from 'react';
import { getCanonicalRepositoryPath, getProjectIdRepoPath } from '@/domain/project/repoPath';
import { changedFieldUses, type SchemaComparisonData } from '@/domain/schemas/schemaComparison';
import { schemaImpactLocations } from '@/domain/schemas/schemaImpactLocation';
import s from './SchemaComparison.module.css';

const labels = {
  needs_input: 'Needs a value',
  needs_mapping: 'Needs a new place',
  blocked: 'Blocked',
  safe: 'None',
  safe_change: 'None',
  safe_addition: 'None',
};
const order = { blocked: 0, needs_mapping: 1, needs_input: 2, safe_addition: 3, safe_change: 4 };

export function SchemaDraftImpact({
  data,
  impact,
}: {
  data: SchemaComparisonData;
  impact?: SchemaEvolutionImpact | null;
}) {
  const uses = useMemo(() => changedFieldUses(data), [data]);
  const base = getCanonicalRepositoryPath(usePathname()) ?? getProjectIdRepoPath(data.projectId);
  const resolve = useMemo(() => schemaImpactLocations(data, base), [data, base]);
  const root = (data.authoring?.currentSchema?.bindings[0]?.rootKey ?? 'candidate') + '/';
  function location(path: string, kind: 'field' | 'content' | 'missing') {
    const target = resolve?.(path, kind);
    if (!target) return <code>{path}</code>;
    const text = target.containing ? 'View containing section' : 'View in Workspace';
    return (
      <Link
        prefetch={false}
        title={target.path}
        aria-label={text + ' · ' + target.path}
        target={data.expectedCandidate ? undefined : '_blank'}
        rel="noopener"
        href={target.href}
      >
        <bdi>{path.startsWith(root) ? path.slice(root.length) : path}</bdi>
        <ArrowUpRight size={12} aria-hidden="true" />
      </Link>
    );
  }
  if (!impact) return <p className={s.empty}>The check is unavailable for this draft.</p>;
  const items = [...impact.items].sort((a, b) => order[a.kind] - order[b.kind]);
  const attention = items.filter((item) => order[item.kind] < 3);
  const other = impact.content.issues.filter(
    (issue) => !attention.some((item) => item.code === issue.code && item.path === issue.path)
  );
  const unavailable = impact.content.source === 'unavailable' || impact.content.ready == null;
  return (
    <section aria-label="Draft assessment" className={s.impact}>
      <header>
        <div>
          <span>Values to change</span>
          <h3>{attention.length || labels[impact.status]}</h3>
        </div>
        <div>
          <span>Checks</span>
          <h3 data-attention={unavailable || !impact.content.ready}>
            {unavailable
              ? 'Unavailable'
              : impact.content.ready
                ? 'Passed'
                : impact.content.issues.length
                  ? impact.content.issues.length + ' to fix'
                  : 'Needs attention'}
          </h3>
        </div>
      </header>
      {attention.map((item) => (
        <article key={JSON.stringify([item.code, item.path, item.message, item.affectedPaths])}>
          <strong>{labels[item.kind]}</strong>
          <div>
            {location(item.path, item.code.endsWith('_MISSING') ? 'missing' : 'content')}
            <p>{item.message}</p>
            {!!item.affectedPaths.length && (
              <details>
                <summary>Affected values · {item.affectedPaths.length}</summary>
                <ul>
                  {item.affectedPaths.map((path) => (
                    <li key={path}>{location(path, 'content')}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        </article>
      ))}
      {!!other.length && (
        <details open>
          <summary>Other values to fix · {other.length}</summary>
          {other.map((issue) => (
            <article key={JSON.stringify([issue.code, issue.path, issue.message])}>
              <strong>{issue.code}</strong>
              <div>
                {location(issue.path, issue.code.endsWith('_MISSING') ? 'missing' : 'content')}
                <p>{issue.message}</p>
              </div>
            </article>
          ))}
        </details>
      )}
      {uses ? (
        <details open={uses.length > 0 && uses.length <= 3}>
          <summary>Values in changed fields · {uses.length}</summary>
          <ul>
            {uses.map((use) => (
              <li key={use.path}>{location(use.path, 'field')}</li>
            ))}
          </ul>
        </details>
      ) : (
        !unavailable && <p>The values in changed fields are unavailable.</p>
      )}
    </section>
  );
}
