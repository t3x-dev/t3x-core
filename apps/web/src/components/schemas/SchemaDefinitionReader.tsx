'use client';

import { dump } from 'js-yaml';
import { Check, CircleAlert, Copy } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  describeFieldRestrictions,
  describeSchemaMode,
  nodeMode,
  schemaModeLabels,
} from '@/domain/schemas/schemaRestrictions';
import { useClipboard } from '@/hooks/shared/useClipboard';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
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

function CopyYamlButton({ yaml }: { yaml: string }) {
  const { copy } = useClipboard();
  const sequence = useRef(0);
  const [feedback, setFeedback] = useState<{ success: boolean }>();
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(undefined), 2000);
    return () => clearTimeout(timer);
  }, [feedback]);

  const Icon = !feedback ? Copy : feedback.success ? Check : CircleAlert;
  return (
    <>
      <button
        type="button"
        className={styles.copy}
        aria-label="Copy YAML"
        data-success={feedback?.success}
        onClick={async () => {
          const id = ++sequence.current;
          const success = await copy(yaml);
          if (id === sequence.current) setFeedback({ success });
        }}
      >
        <Icon aria-hidden="true" size={14} />
        {!feedback ? 'Copy YAML' : feedback.success ? 'Copied' : 'Copy failed'}
      </button>
      <output className="sr-only">
        {feedback &&
          (feedback.success ? 'YAML copied' : 'Copy failed. Try again or copy the YAML manually.')}
      </output>
    </>
  );
}

/** Exact-version definition only. The caller owns navigation and all write actions. */
export function SchemaDefinitionReader({
  definition,
  version,
  sourceLabel = 'Definition YAML',
  compact = false,
  audience = 'member',
}: {
  definition: Record<string, unknown>;
  version: string;
  sourceLabel?: string;
  compact?: boolean;
  audience?: 'member' | 'public' | 'preview';
}) {
  const [query, setQuery] = useState('');
  const {
    value: view,
    select,
    show,
  } = useViewPreference({
    key: audience === 'member' ? 't3x.schema.definition' : 't3x.public.schema.definition',
    initialValue: audience === 'preview' ? 'structured' : undefined,
    options: ['structured', 'yaml'],
    defaultValue: 'structured',
  });
  const setView = audience === 'preview' ? show : select;
  const id = useId().replaceAll(':', '');
  const nodes = useMemo(() => nodesOf(definition.nodes), [definition]);
  const yaml = useMemo(
    () => dump(definition, { lineWidth: 100, noRefs: true, sortKeys: false }).trimEnd(),
    [definition]
  );
  const visible = nodes.filter((node) =>
    `${node.path} ${JSON.stringify(node.spec)}`
      .toLocaleLowerCase()
      .includes(query.toLocaleLowerCase().trim())
  );
  const metadata = Object.entries(definition).filter(
    ([key]) => !['nodes', 'relationTypes', 'rules'].includes(key)
  );

  const attributes = metadata.length ? (
    <dl className={styles.metadata}>
      {metadata.map(([key, value]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd>{display(value)}</dd>
        </div>
      ))}
    </dl>
  ) : null;
  return (
    <section
      data-compact={compact || undefined}
      className={styles.reader}
      aria-label={`Schema definition ${version}`}
    >
      <header className={styles.toolbar}>
        <div>
          <h2>Definition · {version}</h2>
          <p>
            {nodes.length} {nodes.length === 1 ? 'node' : 'nodes'} ·{' '}
            {audience === 'member' ? 'exact version' : 'public definition'}
          </p>
          <p>{describeSchemaMode(definition)}</p>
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
          <CopyYamlButton key={yaml} yaml={yaml} />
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
          {compact && attributes ? (
            <details className={styles.attributes}>
              <summary>Definition metadata</summary>
              {attributes}
            </details>
          ) : (
            attributes
          )}
          <label className={styles.search}>
            Find a section or field
            <input onChange={(event) => setQuery(event.target.value)} type="search" value={query} />
          </label>
          {visible.length ? (
            <div className={styles.nodeList}>
              {visible.map(({ path, spec }, index) => {
                const slots = record(spec.slots) ?? {};
                const required = Array.isArray(spec.requiredSlots) ? spec.requiredSlots : [];
                const mode = nodeMode(spec);
                const properties = Object.entries(spec).filter(
                  ([key]) => !['slots', 'requiredSlots', 'children', 'value'].includes(key)
                );
                return (
                  <details
                    className={styles.node}
                    id={`${id}-${index}`}
                    key={path}
                    open={!!query.trim() || undefined}
                  >
                    <summary>
                      <strong>{path}</strong>
                      <span>
                        {mode ? `${schemaModeLabels[mode].name} · ` : ''}
                        {spec.required === true ? 'Required node · ' : ''}
                        {spec.repeated === true ? 'Named set · ' : ''}
                        {spec.value !== undefined
                          ? 'Single value'
                          : `${Object.keys(slots).length} ${Object.keys(slots).length === 1 ? 'field' : 'fields'}`}
                      </span>
                    </summary>
                    <div className={styles.nodeBody}>
                      {mode ? (
                        <p>
                          {schemaModeLabels[mode].name}: {schemaModeLabels[mode].effect}.
                        </p>
                      ) : null}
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
                      {spec.value !== undefined ? (
                        <ul aria-label={`Restrictions for ${path}`}>
                          {describeFieldRestrictions(record(spec.value) ?? {}).map((line) => (
                            <li key={line}>{line}</li>
                          ))}
                        </ul>
                      ) : null}
                      {spec.children === 'any' ? <p>Any child node is allowed.</p> : null}
                      {Object.entries(slots).map(([key, rawSlot]) => {
                        const slot = record(rawSlot) ?? {};
                        return (
                          <details
                            className={styles.field}
                            key={key}
                            open={!!query.trim() || undefined}
                          >
                            <summary>
                              <strong>{key}</strong>
                              <span>
                                {display(slot.type ?? 'value')} ·{' '}
                                {required.includes(key) ? 'required' : 'optional'}
                              </span>
                            </summary>
                            <ul aria-label={`Restrictions for ${key}`}>
                              {describeFieldRestrictions(slot).map((line) => (
                                <li key={line}>{line}</li>
                              ))}
                            </ul>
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
                : compact
                  ? 'No nodes in this definition.'
                  : 'No structured nodes are published for this release.'}
            </p>
          )}
          {['relationTypes', 'rules'].map((key) =>
            definition[key] && (!compact || Object.keys(definition[key] as object).length > 0) ? (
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
