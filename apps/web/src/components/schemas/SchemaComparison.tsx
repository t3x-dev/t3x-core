'use client';

import { ArrowLeftRight, ArrowRight, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { WorkspaceReviewComparison } from '@/components/workspaces/WorkspaceReviewComparison';
import { shortHash } from '@/domain/format/formatters';
import {
  compareCandidate,
  publishedDefinitions,
  type ReleaseSelection,
  releasePair,
  type SchemaComparisonData,
  type SchemaComparisonMode,
} from '@/domain/schemas/schemaComparison';
import type { SchemaDefinition } from '@/domain/schemas/schemaFieldEditing';
import { reviewChangedFields } from '@/domain/workspaces/reviewComparison';
import { useProjectYSchemaVersions } from '@/hooks/schemas/useProjectYSchemaVersions';
import { useWorkspaceDraftSchema } from '@/hooks/schemas/useWorkspaceDraftSchema';
import { useSessionReadEpoch } from '@/hooks/shared/useSession';
import type { WorkspaceCandidate } from '@/types/workspaces';
import s from './SchemaComparison.module.css';
import { SchemaDraftImpact } from './SchemaDraftImpact';

function Changes({
  before,
  after,
  label,
}: {
  before: SchemaDefinition;
  after: SchemaDefinition;
  label: string;
}) {
  const [search, setSearch] = useState('');
  const rows = useMemo(() => reviewChangedFields(before, after), [before, after]);
  const query = search.trim().toLowerCase();
  const visible = query ? rows.filter((r) => r.node.path.toLowerCase().includes(query)) : rows;
  if (!rows.length) return <p className={s.empty}>No changes between these definitions.</p>;
  return (
    <div className={s.results}>
      <div className={s.filters}>
        <span>
          {visible.length}
          {query ? ' of ' + rows.length : ''} {rows.length === 1 ? 'changed path' : 'changed paths'}
        </span>
        <label>
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            aria-label="Filter changed paths"
            placeholder="Filter paths…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      </div>
      {visible.length ? (
        <WorkspaceReviewComparison
          key={label}
          subject="Schema"
          showEvidence={false}
          before={before}
          after={after}
          changedFields={visible}
          versionLabel={label}
        />
      ) : (
        <p className={s.empty}>
          No matching paths.{' '}
          <button type="button" onClick={() => setSearch('')}>
            Clear filter
          </button>
        </p>
      )}
    </div>
  );
}

function PublishedChanges({
  projectId,
  selection,
  onSelect,
}: {
  projectId: string;
  selection: ReleaseSelection;
  onSelect: (pair: ReleaseSelection) => void;
}) {
  const history = useProjectYSchemaVersions(projectId);
  const { base, target, available, compatible } = useMemo(
    () => releasePair(publishedDefinitions(history.versions), selection),
    [history.versions, selection]
  );
  if (history.pending) return <output className={s.empty}>Loading published versions…</output>;
  if (history.error)
    return (
      <div role="alert" className={s.empty}>
        {history.error}{' '}
        <button type="button" onClick={() => void history.refresh()}>
          Retry
        </button>
      </div>
    );
  if (!available.length)
    return (
      <p className={s.empty}>
        {history.versions.length
          ? 'No published definitions are available to compare.'
          : 'This repository has no published versions.'}
      </p>
    );
  return (
    <>
      <div className={s.pair}>
        <label>
          Before
          <select
            aria-label="Before release"
            disabled={!compatible.length}
            value={base?.id ?? ''}
            onChange={(e) => onSelect({ base: e.target.value, target: target?.id })}
          >
            {!base && <option value="">Choose another version</option>}
            {compatible.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} · {item.version}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={!base || !target}
          title="Swap versions"
          aria-label="Swap versions"
          onClick={() => onSelect({ base: target?.id, target: base?.id })}
        >
          <ArrowLeftRight size={15} aria-hidden="true" />
        </button>
        <label>
          After
          <select
            aria-label="After release"
            value={target?.id ?? ''}
            onChange={(e) => {
              const next = available.find((r) => r.id === e.target.value);
              const keep = base && base.family === next?.family && base.id !== next.id;
              onSelect({ target: next?.id, base: keep ? base.id : undefined });
            }}
          >
            {!target && <option value="">Choose a version</option>}
            {available.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} · {item.version}
              </option>
            ))}
          </select>
        </label>
      </div>
      {base?.definition && target?.definition ? (
        <Changes
          key={JSON.stringify([base.id, target.id].sort())}
          before={base.definition}
          after={target.definition}
          label={base.version + ' → ' + target.version}
        />
      ) : (
        <p className={s.empty}>
          {compatible.length
            ? 'Select an available version to compare.'
            : 'Choose a definition with two published versions.'}
        </p>
      )}
    </>
  );
}

function CandidateChanges({
  data,
  impact,
}: {
  data: SchemaComparisonData & { workspace: WorkspaceCandidate };
  impact: boolean;
}) {
  const { workspace, preview, authoring } = data;
  const needsBound = !!(
    workspace.schemaBindings?.length &&
    !authoring?.currentSchema &&
    !preview?.workspace?.boundSchema &&
    data.hasCandidate &&
    !data.pending &&
    !data.error &&
    !impact
  );
  const saved = useWorkspaceDraftSchema(workspace, authoring, undefined, needsBound);
  const result = compareCandidate(data, saved.definition);
  if (result.pending || saved.loading)
    return <output className={s.empty}>Checking the candidate and Workspace…</output>;
  if (result.issue || !result.after)
    return <p className={s.empty}>{result.issue ?? 'The definition is unavailable.'}</p>;
  const label = data.label ?? 'Candidate';
  const binding = workspace.schemaBindings?.[0];
  const source = preview?.sources?.length === 1 ? preview.sources[0] : undefined;
  const boundRelease =
    binding?.mode === 'pinned' && binding.canonicalName && binding.version
      ? (/^(?:studio:|prepared:)?sha256:/i.test(binding.canonicalName)
          ? 'Pinned version'
          : binding.canonicalName) +
        ' · ' +
        binding.version
      : undefined;

  return (
    <>
      <div className={s.baseline}>
        <div>
          <span>
            Workspace · {workspace.targetBranch} · revision {workspace.revision}
          </span>
          <strong>{workspace.title}</strong>{' '}
          {result.unbound
            ? 'Unbound'
            : result.beforeHash && (
                <code title={result.beforeHash}>{shortHash(result.beforeHash)}</code>
              )}
          {boundRelease && <span title={binding?.canonicalName}>{boundRelease}</span>}
        </div>
        <ArrowRight size={16} aria-hidden="true" />
        <div>
          <span>Proposed definition</span>
          <strong>{label}</strong>{' '}
          <code title={result.afterHash}>{shortHash(result.afterHash)}</code>
          {source && (
            <span>
              Source · {source.canonicalName} · {source.version}
            </span>
          )}
        </div>
      </div>
      {impact ? (
        <SchemaDraftImpact data={data} impact={result.impact} />
      ) : result.before ? (
        <Changes
          key={JSON.stringify([workspace.id, result.beforeHash, result.afterHash])}
          before={result.before}
          after={result.after}
          label={'Workspace → ' + label}
        />
      ) : (
        <p className={s.empty}>{saved.error || 'The exact Workspace definition is unavailable.'}</p>
      )}
    </>
  );
}

export type SchemaComparisonChoice = ReleaseSelection & { mode?: SchemaComparisonMode };
export function SchemaComparison({
  data,
  choice,
  onSelect,
}: {
  data: SchemaComparisonData;
  choice: SchemaComparisonChoice;
  onSelect: (value: SchemaComparisonChoice) => void;
}) {
  const epoch = useSessionReadEpoch();
  const mode = choice.mode ?? 'candidate';
  return (
    <section className={s.comparison} aria-label="Schema comparison">
      <header>
        <h2>Changes</h2>
        <fieldset aria-label="Compare definitions">
          {(
            [
              ['candidate', 'Candidate'],
              ['impact', 'Draft impact'],
              ['releases', 'Published versions'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={mode === key}
              onClick={() => onSelect({ ...choice, mode: key })}
            >
              {label}
            </button>
          ))}
        </fieldset>
      </header>
      {mode === 'releases' ? (
        <PublishedChanges
          key={JSON.stringify([data.projectId, epoch])}
          projectId={data.projectId}
          selection={choice}
          onSelect={(pair) => onSelect({ ...pair, mode: 'releases' })}
        />
      ) : data.workspace ? (
        <CandidateChanges
          key={JSON.stringify([data.projectId, data.workspace.id, epoch])}
          data={{ ...data, workspace: data.workspace }}
          impact={mode === 'impact'}
        />
      ) : (
        <p className={s.empty}>
          {data.pending
            ? 'Checking the Workspace…'
            : 'Open a Workspace to inspect a candidate and its impact.'}
        </p>
      )}
    </section>
  );
}
