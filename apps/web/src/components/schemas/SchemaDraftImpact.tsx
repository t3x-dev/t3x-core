'use client';

import type { SchemaEvolutionImpact } from '@t3x-dev/api-client';
import { ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMemo } from 'react';
import { getCanonicalRepositoryPath, getProjectIdRepoPath } from '@/domain/project/repoPath';
import {
  changedFieldUses,
  describeDefinitionChanges,
  type SchemaComparisonData,
} from '@/domain/schemas/schemaComparison';
import { schemaImpactLocations } from '@/domain/schemas/schemaImpactLocation';
import s from './SchemaComparison.module.css';

const labels = {
  needs_input: 'Input needed',
  needs_mapping: 'Mapping needed',
  blocked: 'Blocked',
  safe: 'No migration required',
  safe_change: 'Compatible change',
  safe_addition: 'Compatible addition',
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
  const descriptions = useMemo(
    () =>
      describeDefinitionChanges(
        data.authoring?.currentSchema?.definition ?? data.preview?.workspace?.boundSchema,
        data.preview?.schema
      ),
    [data]
  );
  const resolve = useMemo(() => schemaImpactLocations(data, base), [data, base]);
  function location(path: string, kind: 'field' | 'content' | 'missing') {
    const target = resolve?.(path, kind);
    if (!target) return <code>{path}</code>;
    const text = target.containing ? 'View containing node' : 'View in Workspace';
    return (
      <>
        <code>{path}</code>{' '}
        <Link
          prefetch={false}
          title={target.path}
          aria-label={text + ' · ' + target.path}
          target={data.expectedCandidate ? undefined : '_blank'}
          rel="noopener"
          href={target.href}
        >
          {text} <ArrowUpRight size={12} aria-hidden="true" />
        </Link>
      </>
    );
  }
  if (!impact) return <p className={s.empty}>No assessment is available for this draft.</p>;
  const items = [...impact.items].sort((a, b) => order[a.kind] - order[b.kind]);
  const attention = items.filter((item) => order[item.kind] < 3);
  const compatible = items.filter((item) => order[item.kind] >= 3);
  const other = impact.content.issues.filter(
    (issue) => !attention.some((item) => item.code === issue.code && item.path === issue.path)
  );
  const unavailable = impact.content.source === 'unavailable' || impact.content.ready == null;
  return (
    <section aria-label="Draft assessment" className={s.impact}>
      <p>
        Checking the proposed definition against this Workspace. Published version comparisons do
        not affect the draft.
      </p>
      <header>
        <div>
          <span>Migration</span>
          <h3>{labels[impact.status]}</h3>
        </div>
        <div>
          <span>Draft checks</span>
          <h3 data-attention={unavailable || !impact.content.ready}>
            {unavailable
              ? 'Checks unavailable'
              : impact.content.ready
                ? 'Content passes checks'
                : impact.content.issues.length
                  ? impact.content.issues.length +
                    (impact.content.issues.length === 1 ? ' issue to review' : ' issues to review')
                  : 'Content needs attention'}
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
                <summary>Affected paths · {item.affectedPaths.length}</summary>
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
      {!!compatible.length && (
        <details open={compatible.length <= 3}>
          <summary>Definition changes · {compatible.length}</summary>
          {compatible.map((item) => (
            <article key={JSON.stringify([item.path, item.code, item.message])}>
              <strong>{item.kind === 'safe_addition' ? 'Added' : 'Changed'}</strong>
              <div>
                <code>{item.path}</code>
                <p>{descriptions.get(item.path)?.join(' ') ?? item.message}</p>
              </div>
            </article>
          ))}
        </details>
      )}
      {!!other.length && (
        <details open>
          <summary>Other draft checks · {other.length}</summary>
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
          <summary>Existing values on changed fields · {uses.length}</summary>
          <p>Counts stored values, including ones that already meet the new requirements.</p>
          <ul>
            {uses.map((use) => (
              <li key={use.path}>
                {location(use.path, 'field')} · {use.definition}
              </li>
            ))}
          </ul>
        </details>
      ) : (
        !unavailable && <p>Individual field usage is unavailable for this draft.</p>
      )}
    </section>
  );
}
