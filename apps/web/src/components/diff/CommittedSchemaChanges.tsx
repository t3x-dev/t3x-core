'use client';

import type { WorkspaceSchemaDefinitionSnapshot } from '@t3x-dev/api-client';
import { ArrowRight } from 'lucide-react';
import { useMemo } from 'react';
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
  const { label, rows, highlights } = diff;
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
      ) : (
        <>
          {highlights.length > 0 && (
            <ul className={styles.schemaRows}>
              {highlights.slice(0, preview ? 5 : undefined).map(({ key, path, from, to }) => (
                <li key={key}>
                  <code>{path}</code>
                  <span>
                    {from ?? 'Absent'} <ArrowRight aria-label="to" size={14} /> {to ?? 'Removed'}
                  </span>
                </li>
              ))}
              {preview && highlights.length > 5 && (
                <li>{highlights.length - 5} more in the full record</li>
              )}
            </ul>
          )}
          {rows.length > 0 && (!preview || !highlights.length) && (
            <details
              className={styles.definition}
              data-change-id="schema:definition"
              open={!highlights.length}
            >
              <summary>Definition changes · {rows.length}</summary>
              <div className={styles.changeList}>
                {rows.map(({ node, before: a, after: b, kind }) => (
                  <details
                    key={node.path}
                    data-change-id={'schema:' + node.path}
                    className={styles.changeCard}
                  >
                    <summary>
                      <code>{node.path}</code>
                      <span
                        className={styles.changeKind}
                        data-kind={kind === 'changed' ? 'modified' : kind}
                      >
                        {kind}
                      </span>
                    </summary>
                    <ChangeValues
                      before={a && formatChangeValue(a.value)}
                      after={b && formatChangeValue(b.value)}
                    />
                  </details>
                ))}
              </div>
            </details>
          )}
        </>
      )}
    </section>
  );
}
