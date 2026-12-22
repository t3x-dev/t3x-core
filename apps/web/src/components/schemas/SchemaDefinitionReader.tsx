'use client';

import { dump } from 'js-yaml';
import { useId, useMemo, useState } from 'react';
import type { SchemaFieldRow } from '@/domain/schemas/schemaFieldEditing';
import styles from './SchemaDefinitionReader.module.css';

type Node = { path: string; spec: Record<string, unknown> };

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function nodesOf(value: unknown, prefix = ''): Node[] {
  const nodes = record(value);
  if (!nodes) return [];
  return Object.entries(nodes).flatMap(([key, raw]) => {
    const spec = record(raw) ?? {};
    const path = prefix ? `${prefix}.${key}` : key;
    return [{ path, spec }, ...nodesOf(spec.children === 'any' ? null : spec.children, path)];
  });
}

function display(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null) return 'null';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

/** Exact-version definition only. The caller owns navigation and all write actions. */
export function SchemaDefinitionReader({
  definition,
  version,
  focus,
  sourceLabel = 'Definition YAML',
}: {
  definition: Record<string, unknown>;
  version: string;
  focus?: SchemaFieldRow;
  sourceLabel?: string;
}) {
  const [query, setQuery] = useState('');
  const [view, setView] = useState<'structured' | 'yaml'>('structured');
  const [copyStatus, setCopyStatus] = useState('');
  const id = useId().replaceAll(':', '');
  const nodes = useMemo(() => nodesOf(definition.nodes), [definition]);
  const yaml = useMemo(
    () => dump(definition, { lineWidth: 100, noRefs: true, sortKeys: false }).trimEnd(),
    [definition]
  );
  const focusedNode = focus?.location
    .slice(0, focus.kind === 'slot' ? -2 : undefined)
    .filter((_, index) => index % 2 === 1)
    .join('.');
  const visible = nodes.filter((node) =>
    `${node.path} ${JSON.stringify(node.spec)}`
      .toLocaleLowerCase()
      .includes(query.toLocaleLowerCase().trim())
  );
  const metadata = Object.entries(definition).filter(
    ([key]) => !['nodes', 'relationTypes', 'rules'].includes(key)
  );

  return (
    <section className={styles.reader} aria-label={`Schema definition ${version}`}>
      <header className={styles.toolbar}>
        <div>
          <h2>Definition · {version}</h2>
          <p>{nodes.length} nodes · exact version</p>
        </div>
        <div className={styles.actions}>
          <button
            aria-pressed={view === 'structured'}
            onClick={() => setView('structured')}
            type="button"
          >
            Structure
          </button>
          <button aria-pressed={view === 'yaml'} onClick={() => setView('yaml')} type="button">
            YAML
          </button>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(yaml);
                setCopyStatus('Copied');
              } catch {
                setCopyStatus('Copy unavailable');
              }
            }}
            type="button"
          >
            Copy YAML
          </button>
          {copyStatus ? <output>{copyStatus}</output> : null}
        </div>
      </header>
      {view === 'yaml' ? (
        <div className={styles.source}>
          <h3>{sourceLabel}</h3>
          <pre>
            <code>{yaml}</code>
          </pre>
        </div>
      ) : (
        <div className={styles.body}>
          {metadata.length ? (
            <dl className={styles.metadata}>
              {metadata.map(([key, value]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{display(value)}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          <label className={styles.search}>
            Find a node or field
            <input onChange={(event) => setQuery(event.target.value)} type="search" value={query} />
          </label>
          {visible.length ? (
            <div className={styles.nodeList}>
              {visible.map(({ path, spec }, index) => {
                const slots = record(spec.slots) ?? {};
                const required = Array.isArray(spec.requiredSlots) ? spec.requiredSlots : [];
                const properties = Object.entries(spec).filter(
                  ([key]) => !['slots', 'requiredSlots', 'children'].includes(key)
                );
                return (
                  <details
                    className={styles.node}
                    id={`${id}-${index}`}
                    key={path}
                    open={!!query.trim() || focusedNode === path || undefined}
                    aria-current={
                      focusedNode === path && focus?.kind === 'node' ? 'location' : undefined
                    }
                  >
                    <summary>
                      <strong>{path}</strong>
                      <span>
                        {spec.required === true ? 'Required node · ' : ''}
                        {spec.repeated === true ? 'Named set · ' : ''}
                        {Object.keys(slots).length}{' '}
                        {Object.keys(slots).length === 1 ? 'field' : 'fields'}
                      </span>
                    </summary>
                    <div className={styles.nodeBody}>
                      {properties.length ? (
                        <dl className={styles.metadata}>
                          {properties.map(([key, value]) => (
                            <div key={key}>
                              <dt>{key}</dt>
                              <dd>{display(value)}</dd>
                            </div>
                          ))}
                        </dl>
                      ) : null}
                      {spec.children === 'any' ? <p>Any child node is allowed.</p> : null}
                      {Object.entries(slots).map(([key, rawSlot]) => {
                        const slot = record(rawSlot) ?? {};
                        return (
                          <details
                            className={styles.field}
                            key={key}
                            aria-current={
                              focusedNode === path && focus?.kind === 'slot' && focus.name === key
                                ? 'location'
                                : undefined
                            }
                            open={
                              !!query.trim() ||
                              (focusedNode === path &&
                                focus?.kind === 'slot' &&
                                focus.name === key) ||
                              undefined
                            }
                          >
                            <summary>
                              <strong>{key}</strong>
                              <span>
                                {display(slot.type ?? 'value')} ·{' '}
                                {required.includes(key) ? 'required' : 'optional'}
                              </span>
                            </summary>
                            <dl className={styles.metadata}>
                              {Object.entries(slot).map(([property, value]) => (
                                <div key={property}>
                                  <dt>{property}</dt>
                                  <dd>{display(value)}</dd>
                                </div>
                              ))}
                            </dl>
                          </details>
                        );
                      })}
                    </div>
                  </details>
                );
              })}
            </div>
          ) : (
            <p>
              {query
                ? 'No matching nodes or fields.'
                : 'No structured nodes are published for this release.'}
            </p>
          )}
          {['relationTypes', 'rules'].map((key) =>
            definition[key] ? (
              <section className={styles.extra} key={key}>
                <h3>{key === 'relationTypes' ? 'Relation types' : 'Rules'}</h3>
                <pre>
                  <code>{dump(definition[key], { lineWidth: 100, noRefs: true })}</code>
                </pre>
              </section>
            ) : null
          )}
        </div>
      )}
    </section>
  );
}
