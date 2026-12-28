'use client';

import { useMemo } from 'react';
import { WorkspaceReviewComparison } from '@/components/workspaces/WorkspaceReviewComparison';
import type { CommittedStateDiff } from '@/domain/diff/committedStateDiff';
import {
  alignStateYamlReview,
  buildStateYamlReview,
  type StateYamlPair,
} from '@/domain/diff/stateYamlReview';
import { shortHash } from '@/domain/format/formatters';
import { revisionLabel } from '@/domain/history/historySearch';
import { semanticContentToPlain } from '@/domain/project/stateViewModel';
import { schemaFieldRows, schemaRecord } from '@/domain/schemas/schemaFieldEditing';
import type { ApiCommit } from '@/types/api';
import styles from './CommittedChanges.module.css';
import { CommittedFields } from './CommittedFields';
import { CommittedSchemaChanges, type SchemaPair } from './CommittedSchemaChanges';

function lineMatches(linePath: string | null, changePath: string): boolean {
  if (!linePath) return false;
  return linePath === changePath || linePath.startsWith(`${changePath}/`);
}

function yamlLine(line: string) {
  const pair = /^(\s*)(-\s+)?([^:]+):(.*)$/.exec(line);
  if (!pair) return line || ' ';
  const [, indent, listMarker = '', key, value] = pair;
  const valueClass = /^(\s*(true|false|null|[-+]?\d+(\.\d+)?))\s*$/.test(value)
    ? styles.yamlLiteral
    : styles.yamlValue;
  return (
    <>
      {indent}
      {listMarker}
      <span className={styles.yamlKey}>{key}</span>:<span className={valueClass}>{value}</span>
    </>
  );
}

function YamlPane({
  label,
  digest,
  rows,
  side,
  changes,
}: {
  label: string;
  digest: string;
  rows: StateYamlPair[];
  side: 'before' | 'after';
  changes: CommittedStateDiff['changes'];
}) {
  return (
    <section className={styles.yamlPane} aria-label={`${label} YAML`}>
      <header className={styles.yamlHeader}>
        <strong>{label}</strong>
        <code>{digest}</code>
      </header>
      <div className={styles.codeScroller} data-history-scroll>
        {rows.map((row) => {
          const line = row[side];
          if (!line)
            return (
              <div
                className={styles.spacer}
                aria-hidden="true"
                key={'gap-' + (row.before ?? row.after)?.number}
              />
            );
          const { path, number, text } = line;
          const change = changes.find((candidate) =>
            lineMatches(path, candidate.structurePath ?? candidate.path)
          );
          const changed =
            change &&
            ((side === 'before' && change.kind !== 'added') ||
              (side === 'after' && change.kind !== 'removed'));
          return (
            <div className={styles.codeLine} data-change={changed ? side : undefined} key={number}>
              <span className={styles.lineNumber}>{number}</span>
              <span className={styles.marker} aria-hidden="true">
                {changed ? (side === 'before' ? '−' : '+') : ''}
              </span>
              <code>{yamlLine(text)}</code>
            </div>
          );
        })}
      </div>
    </section>
  );
}

type Edge = ApiCommit['content']['relations'][number];

function Endpoint({ project, path }: { project?: string; path: string }) {
  return (
    <code>
      {project && <span>{project} / </span>}
      {path}
    </code>
  );
}

function RelationChange({ edge, kind }: { edge: Edge; kind: 'added' | 'removed' }) {
  return (
    <li className={styles.edge}>
      <Endpoint project={edge.from_project} path={edge.from} />
      <span className={styles.direction}>{edge.type} →</span>
      <Endpoint project={edge.to_project} path={edge.to} />
      <span className={styles.changeKind} data-kind={kind}>
        {kind}
      </span>
    </li>
  );
}

export function CommittedChanges({
  diff,
  before,
  after,
  repositoryPath,
  returnTo,
  field,
  yaml = false,
  tree = false,
  tracing = false,
  parent = false,
  previewHref,
  schema,
  onTrace,
}: {
  diff: CommittedStateDiff;
  before: ApiCommit | null;
  after: ApiCommit;
  repositoryPath?: string;
  returnTo: string;
  field?: string;
  yaml?: boolean;
  tree?: boolean;
  tracing?: boolean;
  parent?: boolean;
  previewHref?: string;
  schema?: SchemaPair;
  onTrace?: (path: string) => void;
}) {
  const { changes, relations, moved } = diff;
  const count = moved ? moved.moves.length + moved.changes.length : changes.length;
  const schemaFirst =
    !changes.length && relations?.length === 0 && !tree && !yaml && !field && !!schema;
  const removed =
    changes.length === 1 && changes[0]?.kind === 'removed'
      ? (changes[0].structurePath ?? changes[0].path)
      : null;
  const retained = useMemo(
    () =>
      removed &&
      [schema?.before, schema?.after].every(
        (snapshot) =>
          snapshot?.status === 'bound' &&
          schemaFieldRows(schemaRecord(snapshot.definition)).some(
            (row) => row.kind === 'slot' && row.semanticPath === removed.replace(/^candidate\//, '')
          )
      ),
    [schema?.before, schema?.after, removed]
  );
  const plain = useMemo(
    () =>
      tree
        ? {
            before: before ? semanticContentToPlain(before.content) : {},
            after: semanticContentToPlain(after.content),
          }
        : null,
    [tree, before, after]
  );
  const rows = useMemo(
    () =>
      yaml
        ? alignStateYamlReview(
            buildStateYamlReview(before?.content ?? { trees: [], relations: [] }, after.content)
          )
        : [],
    [before?.content, after.content, yaml]
  );
  return (
    <>
      {schemaFirst && (
        <CommittedSchemaChanges schema={schema} preview={!!previewHref} yaml={false} />
      )}
      {schemaFirst ? (
        <p className={styles.scope}>No changes to content or relations.</p>
      ) : (
        <>
          <div className={styles.changesHeading}>
            <h3>Content</h3>
            <span>
              {count || 'No'}{' '}
              {moved ? (count === 1 ? 'item' : 'items') : count === 1 ? 'field' : 'fields'} changed
            </span>
            {!!relations?.length && (
              <span>
                {relations.length} {relations.length === 1 ? 'relation' : 'relations'} changed
              </span>
            )}
          </div>
          {plain ? (
            <WorkspaceReviewComparison
              key={JSON.stringify([before?.hash, after.hash])}
              before={plain.before}
              after={plain.after}
              subject="Content"
              versionLabel={
                (before ? revisionLabel(before) : 'Empty') + ' → ' + revisionLabel(after)
              }
              inlineDetails
              committed
              showEvidence={false}
            />
          ) : yaml ? (
            <div className={styles.yaml} data-history-scroll>
              <YamlPane
                label={parent ? 'Parent' : 'Base'}
                digest={before ? shortHash(before.hash) : 'empty'}
                rows={rows}
                side="before"
                changes={changes}
              />
              <YamlPane
                label={parent ? 'Commit' : 'Target'}
                digest={shortHash(after.hash)}
                rows={rows}
                side="after"
                changes={changes}
              />
            </div>
          ) : (
            <CommittedFields
              changes={moved?.changes ?? changes}
              moves={moved?.moves}
              before={before}
              after={after}
              repositoryPath={repositoryPath}
              returnTo={returnTo}
              field={field}
              tracing={tracing}
              previewHref={previewHref}
              onTrace={onTrace}
            />
          )}
          {retained && (
            <p className={styles.scope}>
              The value was removed. The Schema still defines{' '}
              <code>{removed?.split('/').at(-1)}</code>.
            </p>
          )}
        </>
      )}
      {schema && !schemaFirst && (
        <div className={styles.schema}>
          <CommittedSchemaChanges schema={schema} preview={!!previewHref} yaml={yaml} />
        </div>
      )}
      {relations === null ? (
        <p className={styles.scope}>Relation data was unavailable for at least one version.</p>
      ) : (
        relations.length > 0 && (
          <section aria-label="Relation changes">
            <div className={styles.changesHeading}>
              <h3>Relations</h3>
              <span>Source → Target</span>
            </div>
            <ul className={styles.changeList}>
              {relations.map((item) => (
                <RelationChange key={item.id} {...item} />
              ))}
            </ul>
          </section>
        )
      )}
    </>
  );
}
