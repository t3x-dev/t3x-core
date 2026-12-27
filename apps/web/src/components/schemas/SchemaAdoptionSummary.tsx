import type {
  SchemaPreparationPreview,
  SchemaPreparationTarget,
  StudioPreview,
} from '@t3x-dev/api-client';
import { ArrowRight } from 'lucide-react';
import { shortHash } from '@/domain/format/formatters';
import { describeDefinitionChanges } from '@/domain/schemas/schemaComparison';
import { undeclaredFieldPolicy } from '@/domain/schemas/schemaStrictness';
import s from './SchemaAdoptionSummary.module.css';
import { DefinitionYaml } from './SchemaStructure';

export type AdoptionTargetInfo = {
  title: string;
  branch: string;
  priorHash?: string | null;
  priorVersion?: string;
  priorDefinition?: Record<string, unknown> | null;
  sources: StudioPreview['sources'];
};

export function SchemaAdoptionSummary({
  targetInfo,
  target,
  data,
  compact,
}: {
  targetInfo: AdoptionTargetInfo;
  target: SchemaPreparationTarget;
  data: SchemaPreparationPreview;
  compact: boolean;
}) {
  const revision = target.kind === 'studio' ? target.schemaEditCandidate?.revision : undefined;
  const { title, branch, priorHash, sources } = targetInfo;
  const descriptions = describeDefinitionChanges(targetInfo.priorDefinition, data.schema);
  const notices = data.impact.items.filter(
    (i) => i.kind === 'safe_change' || i.kind === 'safe_addition'
  );
  return (
    <section aria-label="Adoption target" className={s.summary}>
      <div className={s.pair}>
        <div>
          <h3>
            Workspace · {branch} · revision {data.workspaceRevision}
          </h3>
          <strong>{title}</strong>{' '}
          {priorHash ? (
            <code title={priorHash}>{shortHash(priorHash)}</code>
          ) : priorHash === null ? (
            <span>Unbound</span>
          ) : null}
          {targetInfo.priorVersion && (
            <div className={s.sources}>Pinned version · {targetInfo.priorVersion}</div>
          )}
        </div>
        <ArrowRight size={15} aria-hidden="true" />
        <div>
          <h3>Proposed definition</h3>
          <strong>{revision ? 'Candidate r' + revision : 'Selected sources'}</strong>{' '}
          <code title={data.schemaHash}>{shortHash(data.schemaHash)}</code>
          <div className={s.sources}>{undeclaredFieldPolicy(data.schema)}</div>
          {!!sources?.length && (
            <div className={s.sources}>
              {sources.map((source) => (
                <span key={source.artifactVersionId}>
                  {source.canonicalName} · {source.version}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
      {compact && (
        <>
          {notices.length > 0 && (
            <details open={notices.length <= 4}>
              <summary>Compatible changes · {notices.length}</summary>
              <ul>
                {notices.map((item) => (
                  <li key={JSON.stringify([item.code, item.path, item.message])}>
                    <code>{item.path}</code>{' '}
                    {descriptions.get(item.path)?.join(' ') ?? item.message}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <details>
            <summary>View proposed definition</summary>
            <DefinitionYaml definition={data.schema} />
          </details>
        </>
      )}
    </section>
  );
}
