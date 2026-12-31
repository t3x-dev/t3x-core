'use client';

import type { WorkspaceSchemaDefinitionSnapshot } from '@t3x-dev/api-client';
import { useMemo } from 'react';
import { ChangeDetailsRow, ChangeRows } from '@/components/changes/ChangeRow';
import { changeCrumbs } from '@/domain/changes/changePresentation';
import { committedSchemaDiff } from '@/domain/diff/committedSchemaDiff';
import { formatChangeValue } from '@/domain/diff/structuredStateDiff';
import { shortHash } from '@/domain/format/formatters';
import { ChangeValues } from './ChangeValues';
import styles from './CommittedChanges.module.css';

export type SchemaPair = {
  before?: WorkspaceSchemaDefinitionSnapshot | null;
  after?: WorkspaceSchemaDefinitionSnapshot | null;
  loading: boolean;
  error?: string;
  retry: () => void;
};

function schemaLabel(value: SchemaPair['before']) {
  return value?.status === 'bound'
    ? shortHash(value.schemaHash!)
    : value?.status === 'unbound'
      ? 'No Schema'
      : 'Unavailable';
}

export function CommittedSchemaChanges({
  schema,
  preview,
  yaml,
}: {
  schema: SchemaPair;
  preview: boolean;
  yaml: boolean;
}) {
  const { before, after } = schema;
  const diff = useMemo(() => committedSchemaDiff(before, after), [before, after]);
  if (!diff) {
    if (schema.loading) return <output className={styles.scope}>Checking Schema…</output>;
    return (
      <div className={styles.scope}>
        {schema.error ? (
          <>
            Schema unavailable. {schema.error}{' '}
            <button className={styles.link} type="button" onClick={schema.retry}>
              Retry Schema
            </button>
          </>
        ) : (
          <>
            Schema comparison unavailable.
            {!preview && (
              <>
                {' '}
                {schemaLabel(before)} → {schemaLabel(after)}
              </>
            )}
          </>
        )}
      </div>
    );
  }
  const { label, changes } = diff;
  const shown = changes.slice(0, preview ? 5 : undefined);
  if (!diff.changed && !yaml) return <p className={styles.scope}>{label}</p>;
  return (
    <section aria-label="Schema changes">
      <div className={styles.changesHeading}>
        <h3>{label}</h3>
        {!preview && (
          <span>
            {schemaLabel(before)} → {schemaLabel(after)}
          </span>
        )}
      </div>
      {yaml ? (
        <div className={styles.changeList}>
          <ChangeValues
            before={before?.definition ? formatChangeValue(before.definition) : undefined}
            after={after?.definition ? formatChangeValue(after.definition) : undefined}
          />
        </div>
      ) : !changes.length ? (
        <p className={styles.scope}>No changes to its fields, relations or rules.</p>
      ) : (
        <div className={styles.changeList}>
          <ChangeRows>
            {shown.map(({ path, kind, before: from, after: to }) => (
              <ChangeDetailsRow
                rule
                key={path}
                changeId={'schema:' + path}
                title={path}
                crumbs={changeCrumbs(path)}
                kind={kind}
                before={from}
                after={to}
              >
                <code>{path}</code>
              </ChangeDetailsRow>
            ))}
          </ChangeRows>
          {shown.length < changes.length && (
            <p className={styles.scope}>{changes.length - shown.length} more in the full record</p>
          )}
        </div>
      )}
    </section>
  );
}
