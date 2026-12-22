'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import type { CommittedStateDiff } from '@/domain/diff/committedStateDiff';
import {
  alignStateYamlReview,
  buildStateYamlReview,
  type StateYamlPair,
} from '@/domain/diff/stateYamlReview';
import { shortHash } from '@/domain/format/formatters';
import { stateVersionHref } from '@/domain/project/objectLocation';
import type { ApiCommit } from '@/types/api';
import { withReturnTo } from '@/utils/navigationReturn';
import styles from './CommittedChanges.module.css';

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
  parent = false,
}: {
  diff: CommittedStateDiff;
  before: ApiCommit | null;
  after: ApiCommit;
  repositoryPath?: string;
  returnTo: string;
  field?: string;
  yaml?: boolean;
  parent?: boolean;
}) {
  const { changes, relations } = diff;
  const rows = useMemo(
    () =>
      yaml
        ? alignStateYamlReview(
            buildStateYamlReview(before?.content ?? { trees: [], relations: [] }, after.content)
          )
        : [],
    [before?.content, after.content, yaml]
  );
  const matching = (path: string) =>
    field && (path === field || path.startsWith(field + '/') || field.startsWith(path + '/'));
  const exact = changes.findIndex((change) => (change.structurePath ?? change.path) === field);
  const first =
    exact >= 0
      ? exact
      : changes.findIndex((change) => matching(change.structurePath ?? change.path));
  const compact =
    !field &&
    changes.length <= 2 &&
    changes.every(({ beforeValue, afterValue }) =>
      [beforeValue, afterValue].every(
        (value) => !value || (value.length <= 60 && !value.includes('\n'))
      )
    );
  function valueLink(commit: ApiCommit | null, path: string) {
    if (!commit) return null;
    return (
      <Link
        prefetch={false}
        title={commit.hash}
        href={withReturnTo(stateVersionHref(repositoryPath, commit, 'structure', path), returnTo)}
      >
        View in {shortHash(commit.hash)}
      </Link>
    );
  }
  return (
    <>
      <div className={styles.changesHeading}>
        <h3>Changes</h3>
        <span>
          {changes.length} structure {changes.length === 1 ? 'change' : 'changes'}
        </span>
        <span>
          {relations === null
            ? 'Relations unavailable'
            : relations.length + ' relation ' + (relations.length === 1 ? 'change' : 'changes')}
        </span>
      </div>
      {field && (
        <p className={styles.fieldLocation}>
          <code>{field}</code>
          {first < 0
            ? 'No structure change at this path in this comparison.'
            : exact < 0
              ? 'Included in a related change.'
              : 'Selected field'}
        </p>
      )}
      {yaml ? (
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
      ) : changes.length === 0 ? (
        <p className={styles.scope}>No changes to tree nodes or stored fields.</p>
      ) : (
        <div className={styles.changeList}>
          {changes.map((change, index) => {
            const path = change.structurePath ?? change.path;
            const added = change.kind === 'added',
              removed = change.kind === 'removed';
            return (
              <details
                key={change.id}
                data-change-id={change.id}
                className={styles.changeCard}
                data-focused-change={field && index === first ? 'true' : undefined}
                aria-current={field && index === first ? 'location' : undefined}
                open={compact || index === (field ? first : 0)}
              >
                <summary title={'Generated summary · ' + change.summary}>
                  <span className={styles.changeKind} data-kind={change.kind}>
                    {change.kind}
                  </span>
                  <code>{path}</code>
                </summary>
                <div className={styles.values}>
                  <div data-side={added ? undefined : 'before'}>
                    <div>
                      <b>Before</b>
                      {!added && valueLink(before, path)}
                    </div>
                    <pre>{added ? 'Absent' : change.beforeValue}</pre>
                  </div>
                  <div data-side={removed ? undefined : 'after'}>
                    <div>
                      <b>After</b>
                      {!removed && valueLink(after, path)}
                    </div>
                    <pre>{removed ? 'Absent' : change.afterValue}</pre>
                  </div>
                </div>
              </details>
            );
          })}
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
