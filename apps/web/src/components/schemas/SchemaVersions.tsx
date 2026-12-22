'use client';

import { ArrowRight, ChevronDown, ChevronRight, GitCompare, Tags } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useRef } from 'react';
import { historyTime, shortHash } from '@/domain/format/formatters';
import {
  type PublishedDefinition,
  publishedDefinitions,
  type SchemaComparisonData,
  workspaceRelease,
} from '@/domain/schemas/schemaComparison';
import { schemaVersion } from '@/domain/schemas/schemaReading';
import { useProjectYSchemaVersions } from '@/hooks/schemas/useProjectYSchemaVersions';
import { useSessionReadEpoch } from '@/hooks/shared/useSession';
import type { SchemaComparisonChoice } from './SchemaComparison';
import { DefinitionYaml } from './SchemaStructure';
import s from './SchemaVersions.module.css';

type Props = {
  data: SchemaComparisonData;
  adopted?: string | null;
  expanded?: string;
  continueHref?: string;
  onContinue?: () => void;
  editAction?: string;
  onCompare: (choice: SchemaComparisonChoice) => void;
  onExpand: (id?: string) => void;
};

function WorkspaceVersion({
  data,
  adopted,
  release,
  onCompare,
  continueHref,
  onContinue,
  editAction,
}: Props & { release?: PublishedDefinition }) {
  const { workspace, authoring, pending, error, hasCandidate, label, preview } = data;
  const sources = preview?.sources ?? [];
  const snapshot = authoring?.currentSchema;
  const current = release
    ? release.name + ' · ' + release.version
    : adopted === null
      ? 'Unbound'
      : !adopted
        ? 'Binding unavailable'
        : snapshot?.schemaHash === adopted && snapshot.status === 'bound'
          ? schemaVersion(snapshot)
          : 'Bound definition';
  return (
    <section className={s.workspace} aria-label="Workspace and candidate">
      <header>
        <h2>Workspace</h2>
        {workspace && (
          <span>
            {workspace.title} · {workspace.targetBranch} · revision {workspace.revision}
          </span>
        )}
      </header>
      {workspace && (
        <div className={s.entry}>
          <strong>In use</strong>
          <div>
            {current} {adopted && <code title={adopted}>{shortHash(adopted)}</code>}
          </div>
        </div>
      )}
      {pending ? (
        <output className={s.feedback}>Checking the Workspace…</output>
      ) : !workspace && !hasCandidate ? (
        <p className={s.feedback}>{error || 'No Workspace selected.'}</p>
      ) : !hasCandidate ? (
        <p className={s.feedback}>{error || 'No pending candidate in this Workspace.'}</p>
      ) : (
        <div className={s.entry}>
          <strong>{label ?? 'Candidate'}</strong>
          <div>
            {error || (data.expectedCandidate ? 'Saved separately from the draft' : 'Preview only')}
            {!error && preview?.schemaHash && (
              <code title={preview.schemaHash}>{shortHash(preview.schemaHash)}</code>
            )}
            {!error && sources.length === 1 && (
              <p className={s.source}>
                Source · {sources[0].canonicalName} · {sources[0].version}
              </p>
            )}
            {!error && sources.length > 1 && (
              <details className={s.source}>
                <summary>{sources.length} sources</summary>
                {sources.map((source) => (
                  <p key={source.artifactVersionId}>
                    {source.canonicalName} · {source.version}
                  </p>
                ))}
              </details>
            )}
          </div>
          <div className={s.actions}>
            {!error && workspace && (
              <button type="button" onClick={() => onCompare({ mode: 'candidate' })}>
                <GitCompare size={14} aria-hidden="true" /> Compare with Workspace
              </button>
            )}
            {continueHref ? (
              <Link href={continueHref} prefetch={false} onClick={onContinue}>
                Continue editing <ArrowRight size={14} aria-hidden="true" />
              </Link>
            ) : (
              onContinue && (
                <button type="button" onClick={onContinue}>
                  {editAction} <ArrowRight size={14} aria-hidden="true" />
                </button>
              )
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function Versions(props: Props) {
  const { data, adopted, expanded, onExpand, onCompare } = props;
  const history = useProjectYSchemaVersions(data.projectId);
  const releaseButton = useRef<HTMLButtonElement>(null);
  const items = useMemo(() => publishedDefinitions(history.versions), [history.versions]);
  const current =
    history.pending || history.error ? undefined : workspaceRelease(items, data, adopted);
  return (
    <div className={s.versions}>
      <WorkspaceVersion {...props} release={current} />
      <section aria-label="Published versions">
        <header>
          <Tags size={15} aria-hidden="true" />
          <h2>Published versions</h2>
          {!history.pending && !history.error && <span>{items.length}</span>}
        </header>
        {history.pending ? (
          <output className={s.feedback}>Loading published versions…</output>
        ) : history.error ? (
          <div className={s.feedback} role="alert">
            {history.error}{' '}
            <button type="button" onClick={() => void history.refresh()}>
              Retry
            </button>
          </div>
        ) : !items.length ? (
          <p className={s.feedback}>No versions have been published from this repository.</p>
        ) : (
          <ul>
            {items.map((item) => {
              const open = expanded === item.id;
              const other = items.find(
                (entry) => entry.family === item.family && entry.id !== item.id && entry.definition
              );
              const timestamp = item.timestamp;
              const Toggle = open ? ChevronDown : ChevronRight;
              const marker = [
                current === item
                  ? 'In use by Workspace'
                  : item.hash && item.hash === adopted
                    ? 'Same definition'
                    : undefined,
                item.manifest.lifecycleStatus === 'archived'
                  ? 'Archived'
                  : item.manifest.status === 'deprecated'
                    ? 'Deprecated'
                    : undefined,
              ]
                .filter(Boolean)
                .join(' · ');
              const compare =
                item.definition && other ? (
                  <button
                    type="button"
                    aria-label={'Compare from ' + item.name + ' · ' + item.version}
                    onClick={() => onCompare({ mode: 'releases', base: item.id, target: other.id })}
                  >
                    <GitCompare size={14} aria-hidden="true" /> Compare from here
                  </button>
                ) : null;
              return (
                <li key={item.id}>
                  <div className={s.release}>
                    <button
                      type="button"
                      className={s.version}
                      ref={open ? releaseButton : undefined}
                      aria-expanded={open}
                      aria-label={'View ' + item.name + ' · ' + item.version}
                      onClick={() => onExpand(open ? undefined : item.id)}
                    >
                      <Toggle size={14} aria-hidden="true" />
                      <strong>{item.version}</strong> {item.name}
                    </button>
                    <span className={s.marker}>{marker}</span>
                    <time dateTime={timestamp} title={timestamp}>
                      {timestamp ? historyTime(timestamp) : 'Time unknown'}
                    </time>
                    {!open && compare}
                  </div>
                  {open && (
                    <section
                      className={s.detail}
                      aria-label={'Published definition ' + item.version}
                    >
                      <header>
                        <h3>
                          {item.manifest.title || item.name} · {item.version}
                        </h3>{' '}
                        <span>Read-only{current === item ? ' · In use by Workspace' : ''}</span>
                        {item.hash && <code title={item.hash}>{shortHash(item.hash)}</code>}
                        {compare}
                        <button
                          type="button"
                          onClick={() => {
                            const button = releaseButton.current;
                            onExpand();
                            button?.focus({ preventScroll: true });
                            button?.scrollIntoView?.({ block: 'nearest' });
                          }}
                        >
                          Back to versions
                        </button>
                      </header>
                      {item.manifest.description && <p>{item.manifest.description}</p>}
                      {item.definition ? (
                        <DefinitionYaml definition={item.definition} />
                      ) : (
                        <p>Definition unavailable for this version.</p>
                      )}
                    </section>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

export function SchemaVersions(props: Props) {
  const epoch = useSessionReadEpoch();
  return <Versions {...props} key={JSON.stringify([props.data.projectId, epoch])} />;
}
