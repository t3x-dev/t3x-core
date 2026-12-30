'use client';

import type { WorkspaceSchemaDefinitionSnapshot } from '@t3x-dev/api-client';
import { dump } from 'js-yaml';
import { ArrowUpRight, Copy, Search, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { NodeRows } from '@/components/changes/NodeRow';
import { StateValueReader } from '@/components/project/StateValueReader';
import { stateVersionHref } from '@/domain/project/objectLocation';
import { workspaceShellLocation } from '@/domain/project/repoPath';
import type { StateTreeContent } from '@/domain/project/stateViewModel';
import { fieldConstraintLabels } from '@/domain/schemas/fieldValidation';
import type { SchemaFieldRow } from '@/domain/schemas/schemaFieldEditing';
import type { bindingFields } from '@/domain/schemas/schemaReading';
import { readingIdentity } from '@/domain/schemas/schemaSections';
import { schemaUsage, usageLabels, visibleSchemaRows } from '@/domain/schemas/schemaUsage';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import type { ApiCommit } from '@/types/api';
import { buildReturnTo, withReturnTo } from '@/utils/navigationReturn';
import { SchemaRow } from './SchemaRow';
import s from './SchemaStructure.module.css';

type Reading = {
  address: string;
  query: string;
  collapsed: Set<string>;
  top: number;
  yaml: boolean;
};
// Only restore the immediately preceding same-tab handoff. Keep content out of the address.
let returning: Reading | undefined;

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
  const list = useRef<HTMLElement>(null);
  const { rows } = fields;
  const visible = useMemo(
    () => visibleSchemaRows(rows, query, collapsed),
    [rows, query, collapsed]
  );
  const usage = useMemo(() => (content ? schemaUsage(fields, content) : null), [fields, content]);
  const active = selected ? rows.find((row) => row.semanticPath === selected) : undefined;
  const uses = active ? (usage?.get(active.path) ?? []) : [];
  const labels = usageLabels(uses);
  const selecting = !!query.trim();
  const current = active?.path;
  const scroller = () => list.current?.closest<HTMLElement>('[data-page-scroll]');
  const lastShown = useRef<string | undefined>(undefined);
  const pressed = useRef(false);
  const reveal = useRef(false);
  useLayoutEffect(() => {
    if (yaml) {
      lastShown.current = undefined;
      return;
    }
    if (!shown || pending) return;
    if (lastShown.current === current && lastShown.current !== undefined) return;
    const page = scroller();
    if (restored && lastShown.current === undefined) {
      if (page) page.scrollTop = restored.top;
    } else if (!pressed.current)
      list.current
        ?.querySelector<HTMLElement>('[role=treeitem][aria-selected=true]')
        ?.scrollIntoView?.({ block: 'center' });
    pressed.current = false;
    lastShown.current = current;
  }, [current, yaml, restored, pending, shown]);
  useLayoutEffect(() => {
    if (!shown || !reveal.current || !active || !visible.includes(active)) return;
    reveal.current = false;
    list.current?.querySelector<HTMLElement>('[role=treeitem][aria-selected=true]')?.focus();
  }, [active, visible, shown]);
  useEffect(() => {
    returning = undefined;
  }, []);
  function choose(row: SchemaFieldRow) {
    const next = new URLSearchParams(params);
    if (row === active) {
      next.delete('definitionField');
      next.delete('schemaField');
    } else next.set('definitionField', row.semanticPath);
    pressed.current = true;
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
      top: (shown && scroller()?.scrollTop) || 0,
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
  // The row already says the type, whether it is required, and the rules in plain words.
  const properties = Object.entries(active?.definition ?? {}).filter(
    ([key, value]) =>
      !['slots', 'requiredSlots', 'required', 'type', 'repeated', 'provenanceRequired'].includes(
        key
      ) &&
      (!(key in fieldConstraintLabels) ||
        key === 'pattern' ||
        (key === 'minLength' && value === 1)) &&
      (key !== 'children' || value === 'any')
  );
  const details = active && (
    <div className={s.details}>
      {field && mapped === active.semanticPath && (
        <p className={s.origin}>
          From <code>{field}</code>
        </p>
      )}
      {properties.length > 0 && (
        <dl>
          {properties.map(([key, value]) => (
            <div key={key}>
              <dt>{fieldConstraintLabels[key] ?? key}</dt>
              <dd>
                <StateValueReader value={value} compact />
              </dd>
            </div>
          ))}
        </dl>
      )}
      <section aria-label="Values">
        <h3>Values {usage && <span>{uses.length}</span>}</h3>
        {!usage ? (
          <p>
            {pending ? 'Reading the values…' : 'The values could not be read.'}{' '}
            {retry && (
              <button type="button" onClick={retry}>
                Retry
              </button>
            )}
          </p>
        ) : !uses.length ? (
          <p>No values yet</p>
        ) : (
          <ul>
            {uses.map((use) => (
              <li
                key={use.path}
                data-origin={(mapped === active.semanticPath && field === use.path) || undefined}
              >
                <Link
                  href={openContent(use.path)}
                  title={use.path}
                  aria-label={use.path}
                  onClick={remember}
                  prefetch={false}
                >
                  <span dir="auto">{labels.get(use.path) ?? use.path}</span>
                  <ArrowUpRight size={14} aria-hidden="true" />
                </Link>
                {use.path === field && <small>Opened from here</small>}
                {use.value !== undefined && <StateValueReader value={use.value} compact />}
              </li>
            ))}
          </ul>
        )}
      </section>
      {onShowRules && (
        <button type="button" onClick={() => onShowRules(active.semanticPath)}>
          View related rules
        </button>
      )}
    </div>
  );
  return (
    <section aria-label="Schema fields" ref={list}>
      <div className={s.toolbar}>
        {!yaml && (
          <label>
            <Search size={16} aria-hidden="true" />
            <input
              value={query}
              type="search"
              aria-label="Find a section or field"
              placeholder="Find a section or field…"
              onChange={(event) => setQuery(event.target.value)}
            />
            {query && (
              <button type="button" aria-label="Clear search" onClick={() => setQuery('')}>
                <X size={14} />
              </button>
            )}
          </label>
        )}
        <fieldset className={s.modes} aria-label="Schema format">
          <button type="button" aria-pressed={!yaml} onClick={() => chooseYaml(false)}>
            List
          </button>
          <button type="button" aria-pressed={yaml} onClick={() => chooseYaml(true)}>
            YAML
          </button>
        </fieldset>
      </div>
      <div className={s.list}>
        {yaml ? (
          <DefinitionYaml definition={binding.definition!} />
        ) : (
          <NodeRows value="Rule" aside="Values">
            <div role="tree" aria-label="Schema fields">
              {visible.map((row) => {
                const closed = collapsed.has(row.path) && !selecting;
                const count = usage?.get(row.path)?.length;
                return (
                  <SchemaRow
                    key={row.path}
                    row={row}
                    open={row === active}
                    expanded={row.expandable ? !closed : undefined}
                    aside={count || undefined}
                    onOpen={() => choose(row)}
                    onToggle={
                      selecting
                        ? undefined
                        : () => {
                            const next = new Set(collapsed);
                            if (closed) next.delete(row.path);
                            else next.add(row.path);
                            setCollapsed(next);
                          }
                    }
                  >
                    {row === active && details}
                  </SchemaRow>
                );
              })}
            </div>
            {!visible.length && (
              <output className={s.empty}>
                {selecting ? 'No matching fields' : 'No sections yet'}
              </output>
            )}
          </NodeRows>
        )}
      </div>
      {(selected || field) && !active && !yaml && (
        <output className={s.empty}>
          No matching field <code>{selected ?? field}</code>
        </output>
      )}
    </section>
  );
}
