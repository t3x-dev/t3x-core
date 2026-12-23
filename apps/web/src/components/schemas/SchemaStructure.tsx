'use client';

import type { WorkspaceSchemaDefinitionSnapshot } from '@t3x-dev/api-client';
import { dump } from 'js-yaml';
import { ArrowUpRight, ChevronRight, Copy, FileText, Folder, Search, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { StateValueReader } from '@/components/project/StateValueReader';
import { stateVersionHref } from '@/domain/project/objectLocation';
import { workspaceShellLocation } from '@/domain/project/repoPath';
import type { StateTreeContent } from '@/domain/project/stateViewModel';
import type { SchemaFieldRow } from '@/domain/schemas/schemaFieldEditing';
import type { bindingFields } from '@/domain/schemas/schemaReading';
import { readingIdentity } from '@/domain/schemas/schemaSections';
import { schemaUsage, usageLabels, visibleSchemaRows } from '@/domain/schemas/schemaUsage';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import type { ApiCommit } from '@/types/api';
import { buildReturnTo, withReturnTo } from '@/utils/navigationReturn';
import s from './SchemaStructure.module.css';

type Reading = {
  address: string;
  query: string;
  collapsed: Set<string>;
  top: number;
  detailTop: number;
  yaml: boolean;
};
// Only restore the immediately preceding same-tab handoff. Keep content out of the address.
let returning: Reading | undefined;

function kind(row: SchemaFieldRow) {
  return row.kind === 'node'
    ? row.definition.repeated
      ? 'Repeated node'
      : 'Node'
    : typeof row.definition.type === 'string'
      ? row.definition.type
      : 'Value';
}

export function DefinitionYaml({ definition }: { definition: Record<string, unknown> }) {
  const source = useMemo(
    () => dump(definition, { lineWidth: 100, noRefs: true, sortKeys: false }).trimEnd(),
    [definition]
  );
  const [message, setMessage] = useState('');
  return (
    <div className={s.yaml}>
      <header>
        <strong>Definition YAML</strong>
        <output>{message}</output>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(source);
              setMessage('Copied');
            } catch {
              setMessage('Copy unavailable');
            }
          }}
        >
          <Copy size={14} /> Copy YAML
        </button>
      </header>
      <pre>
        <code>{source}</code>
      </pre>
    </div>
  );
}

export function SchemaStructure({
  fields,
  binding,
  base,
  branch,
  field,
  mapped,
  selected,
  commit,
  content,
  pending,
  retry,
  draft,
  rememberStudio,
  onShowRules,
  inspectField,
  shown,
}: {
  shown: boolean;
  onShowRules?: (path: string) => void;
  inspectField?: RefObject<((path: string) => void) | null>;
  rememberStudio?: RefObject<(() => void) | null>;
  binding: WorkspaceSchemaDefinitionSnapshot;
  fields: ReturnType<typeof bindingFields>;
  base: string;
  branch: string;
  field: string | null;
  mapped?: string;
  selected?: string;
  commit?: ApiCommit | null;
  content?: StateTreeContent | null;
  pending: boolean;
  retry?: () => void;
  draft: boolean;
}) {
  const pathname = usePathname();
  const params = useSearchParams();
  const address = buildReturnTo(pathname, params);
  const [restored] = useState(() =>
    returning?.address === readingIdentity(address) ? returning : undefined
  );
  const [query, setQuery] = useState(restored?.query ?? '');
  const [collapsed, setCollapsed] = useState(() => restored?.collapsed ?? new Set<string>());
  const {
    value: yaml,
    select: chooseYaml,
    show: setYaml,
  } = useViewPreference({
    key: 't3x.schema.structure-yaml',
    options: [false, true],
    defaultValue: false,
    initialValue: restored?.yaml ?? (field || params.has('definitionField') ? false : undefined),
  });
  const viewport = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLElement>(null);
  const { rows } = fields;
  const visible = useMemo(
    () => visibleSchemaRows(rows, query, collapsed),
    [rows, query, collapsed]
  );
  const usage = useMemo(() => (content ? schemaUsage(fields, content) : null), [fields, content]);
  const active = selected
    ? rows.find((row) => row.semanticPath === selected)
    : field
      ? undefined
      : (rows.find((row) => row.kind === 'slot') ?? rows[0]);
  const uses = active ? (usage?.get(active.path) ?? []) : [];
  const labels = usageLabels(uses);
  const slotCount = rows.filter((row) => row.kind === 'slot').length;
  const selecting = !!query.trim();
  const current = active?.path;
  const position = useRef({ top: restored?.top ?? 0, detailTop: restored?.detailTop ?? 0 });
  const lastShown = useRef<string | undefined>(undefined);
  const reveal = useRef(false);
  useLayoutEffect(() => {
    if (yaml) {
      lastShown.current = undefined;
      return;
    }
    if (!shown || !viewport.current || pending) return;
    if (lastShown.current === current && lastShown.current !== undefined) return;
    if (restored && lastShown.current === undefined) {
      viewport.current.scrollTop = restored.top;
      if (detail.current) detail.current.scrollTop = restored.detailTop;
    } else {
      viewport.current
        .querySelector<HTMLElement>('tr[aria-selected=true]')
        ?.scrollIntoView?.({ block: 'nearest' });
      if (detail.current) detail.current.scrollTop = 0;
    }
    lastShown.current = current;
  }, [current, yaml, restored, pending, shown]);
  useLayoutEffect(() => {
    if (!shown || !reveal.current || !active || !visible.includes(active)) return;
    reveal.current = false;
    viewport.current?.querySelector<HTMLElement>('tr[aria-selected=true] button[title]')?.focus();
  }, [active, visible, shown]);
  useEffect(() => {
    returning = undefined;
  }, []);
  function choose(row: SchemaFieldRow) {
    const next = new URLSearchParams(params);
    next.set('definitionField', row.semanticPath);
    window.history.replaceState(null, '', buildReturnTo(pathname, next));
  }
  function backToDefinition() {
    const next = new URLSearchParams(params);
    if (commit) next.set('schemaCommit', commit.address_number ?? commit.hash);
    if (active) next.set('definitionField', active.semanticPath);
    return buildReturnTo(pathname, next);
  }
  function openContent(path: string) {
    const link = commit
      ? stateVersionHref(base.startsWith('/project/') ? undefined : base, commit, 'structure', path)
      : workspaceShellLocation(
          base,
          branch,
          new URLSearchParams({ tool: 'schema-field', field: path })
        );
    return withReturnTo(link, backToDefinition());
  }
  function remember() {
    returning = {
      address: readingIdentity(backToDefinition()),
      yaml,
      query,
      collapsed,
      top: shown && viewport.current ? viewport.current.scrollTop : position.current.top,
      detailTop: shown && detail.current ? detail.current.scrollTop : position.current.detailTop,
    };
  }
  useLayoutEffect(() => {
    if (!rememberStudio) return;
    rememberStudio.current = remember;
    return () => {
      rememberStudio.current = null;
    };
  });
  function showField(row: SchemaFieldRow) {
    const next = new Set(collapsed);
    let parent = row.parentPath;
    while (parent) {
      next.delete(parent);
      parent = rows.find((item) => item.path === parent)?.parentPath ?? null;
    }
    reveal.current = true;
    setCollapsed(next);
    setQuery('');
  }
  useLayoutEffect(() => {
    if (!inspectField) return;
    inspectField.current = (path) => {
      const row = rows.find((item) => item.semanticPath === path);
      if (!row) return;
      setYaml(false);
      reveal.current = true;
      lastShown.current = undefined;
      if (!visible.includes(row)) showField(row);
    };
    return () => {
      inspectField.current = null;
    };
  });
  const properties = Object.entries(active?.definition ?? {}).filter(
    ([key, v]) =>
      !['slots', 'requiredSlots', 'required', 'type', 'repeated'].includes(key) &&
      (key !== 'children' || v === 'any')
  );
  return (
    <section className={s.structure} aria-label="Schema structure">
      <div className={s.heading}>
        <h2>Structure</h2>
        <span>
          {rows.length - slotCount} {rows.length - slotCount === 1 ? 'node' : 'nodes'} · {slotCount}{' '}
          {slotCount === 1 ? 'field' : 'fields'}
        </span>
        <fieldset className={s.modes} aria-label="Structure format">
          <button type="button" aria-pressed={!yaml} onClick={() => chooseYaml(false)}>
            Tree
          </button>
          <button type="button" aria-pressed={yaml} onClick={() => chooseYaml(true)}>
            YAML
          </button>
        </fieldset>
      </div>
      {yaml ? (
        <DefinitionYaml definition={binding.definition!} />
      ) : (
        <div className={s.layout}>
          <div className={s.list}>
            <div className={s.toolbar}>
              <label>
                <Search size={14} aria-hidden="true" />
                <input
                  value={query}
                  type="search"
                  aria-label="Find a node or field"
                  placeholder="Find a node or field…"
                  onChange={(e) => setQuery(e.target.value)}
                />
                {query && (
                  <button type="button" aria-label="Clear search" onClick={() => setQuery('')}>
                    <X size={14} />
                  </button>
                )}
              </label>
              {selecting ? (
                <output>{visible.length} rows including parents</output>
              ) : (
                <>
                  <button type="button" onClick={() => setCollapsed(new Set())}>
                    Expand all
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsed(new Set(rows.filter((r) => r.expandable).map((r) => r.path)))
                    }
                  >
                    Collapse all
                  </button>
                </>
              )}
            </div>
            <div
              className={s.table}
              ref={viewport}
              onScroll={(event) => {
                if (shown) position.current.top = event.currentTarget.scrollTop;
              }}
            >
              <table>
                <caption className="sr-only">Nodes, fields and usage</caption>
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Type</th>
                    <th scope="col">Required</th>
                    <th scope="col">In use</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((row) => {
                    const closed = collapsed.has(row.path) && !selecting;
                    return (
                      <tr key={row.path} aria-selected={row === active} onClick={() => choose(row)}>
                        <th scope="row">
                          <div
                            className={s.name}
                            style={{ paddingLeft: Math.min(row.depth, 10) * 16 }}
                          >
                            {row.expandable && !selecting ? (
                              <button
                                type="button"
                                aria-expanded={!closed}
                                aria-label={(closed ? 'Expand ' : 'Collapse ') + row.semanticPath}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const next = new Set(collapsed);
                                  if (closed) next.delete(row.path);
                                  else next.add(row.path);
                                  setCollapsed(next);
                                }}
                              >
                                <ChevronRight size={14} aria-hidden="true" />
                              </button>
                            ) : (
                              <span>
                                {row.expandable && <ChevronRight size={14} aria-hidden="true" />}
                              </span>
                            )}
                            <button
                              type="button"
                              title={row.semanticPath}
                              aria-label={'Inspect ' + row.semanticPath}
                            >
                              {row.kind === 'node' ? (
                                <Folder className={s.folder} size={15} aria-hidden="true" />
                              ) : (
                                <FileText size={14} aria-hidden="true" />
                              )}
                              <bdi>{row.name}</bdi>
                            </button>
                          </div>
                        </th>
                        <td>{kind(row)}</td>
                        <td>{row.required ? 'Yes' : 'No'}</td>
                        <td>{usage ? (usage.get(row.path)?.length ?? 0) : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!visible.length && (
                <output className={s.empty}>
                  {selecting ? 'No matching fields.' : 'No nodes in this definition.'}
                </output>
              )}
            </div>
          </div>
          <aside
            aria-label="Field definition"
            ref={detail}
            className={s.details}
            onScroll={(event) => {
              if (shown) position.current.detailTop = event.currentTarget.scrollTop;
            }}
          >
            {active ? (
              <>
                <section>
                  <h3>{active.name}</h3>
                  <code>{active.semanticPath}</code>
                  {!visible.includes(active) && (
                    <button className={s.reveal} type="button" onClick={() => showField(active)}>
                      {selecting ? 'Clear search and show selected' : 'Show selected in tree'}
                    </button>
                  )}
                  {field && mapped === active.semanticPath && (
                    <p className={s.origin}>
                      From <code>{field}</code>
                    </p>
                  )}
                  <p>
                    {kind(active)} · {active.required ? 'Required' : 'Optional'}
                  </p>
                  {onShowRules && (
                    <button
                      className={s.reveal}
                      type="button"
                      onClick={() => onShowRules(active.semanticPath)}
                    >
                      View related rules
                    </button>
                  )}
                  {properties.length > 0 && (
                    <dl>
                      {properties.map(([key, value]) => (
                        <div key={key}>
                          <dt>{key}</dt>
                          <dd>
                            <StateValueReader value={value} compact />
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </section>
                <section>
                  <h4>
                    Used in {draft ? 'draft' : 'State'} {usage && <span>{uses.length}</span>}
                  </h4>
                  {!usage ? (
                    <p>
                      {pending ? 'Reading content…' : 'Usage unavailable for this version.'}{' '}
                      {retry && (
                        <button type="button" onClick={retry}>
                          Retry
                        </button>
                      )}
                    </p>
                  ) : !uses.length ? (
                    <p>No stored values at this path.</p>
                  ) : (
                    <ul>
                      {uses.map((use) => (
                        <li
                          key={use.path}
                          data-origin={
                            (mapped === active.semanticPath && field === use.path) || undefined
                          }
                        >
                          <Link
                            href={openContent(use.path)}
                            title={use.path}
                            aria-label={use.path}
                            onClick={remember}
                            prefetch={false}
                          >
                            <code dir="auto">{labels.get(use.path) ?? use.path}</code>
                            <ArrowUpRight size={14} aria-hidden="true" />
                          </Link>
                          {use.path === field && <small>Opened from here</small>}
                          {use.value !== undefined && (
                            <StateValueReader value={use.value} compact />
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </>
            ) : (
              <section>
                <h3>{selected || field ? 'No matching field' : 'Choose a field'}</h3>
                <code>{selected ?? field}</code>
              </section>
            )}
            <details className={s.metadata}>
              <summary>Definition details</summary>
              <dl>
                {Object.entries(binding.definition ?? {})
                  .filter(([key]) => !['nodes', 'relationTypes', 'rules'].includes(key))
                  .map(([key, v]) => (
                    <div key={key}>
                      <dt>{key}</dt>
                      <dd>
                        <StateValueReader value={v} compact />
                      </dd>
                    </div>
                  ))}
              </dl>
              <code>{binding.schemaHash}</code>
            </details>
          </aside>
        </div>
      )}
    </section>
  );
}
