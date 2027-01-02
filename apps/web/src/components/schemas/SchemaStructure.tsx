'use client';

import type { WorkspaceSchemaDefinitionSnapshot } from '@t3x-dev/api-client';
import { dump } from 'js-yaml';
import { ArrowUpRight, ChevronRight, Copy, Search, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { NodeRows } from '@/components/changes/NodeRow';
import { StoryUnread } from '@/components/changes/SidesStory';
import { StoryCard, StoryRow, ValueStory } from '@/components/changes/ValueStory';
import { Skeleton } from '@/components/ui/skeleton';
import { changeCrumbs } from '@/domain/changes/changePresentation';
import { stateVersionHref } from '@/domain/project/objectLocation';
import { workspaceShellLocation } from '@/domain/project/repoPath';
import type { StateTreeContent } from '@/domain/project/stateViewModel';
import { placeRules, relatedRules, valueRow, wholeRules } from '@/domain/schemas/placeRules';
import type { SchemaFieldRow } from '@/domain/schemas/schemaFieldEditing';
import type { bindingFields } from '@/domain/schemas/schemaReading';
import { schemaLevels, schemaMode } from '@/domain/schemas/schemaRestrictions';
import { readingIdentity } from '@/domain/schemas/schemaSections';
import { schemaUsage, usageLabels, visibleSchemaRows } from '@/domain/schemas/schemaUsage';
import { useRuleOrigin } from '@/hooks/schemas/useRuleOrigin';
import { useCompactViewport } from '@/hooks/shared/useChatCompactViewport';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import type { ApiCommit } from '@/types/api';
import { buildReturnTo, withReturnTo } from '@/utils/navigationReturn';
import { FieldRules, OtherFacts, RuleFrame, RuleGroups } from './RuleCard';
import rules from './RuleCard.module.css';
import { Fact } from './SchemaFieldFacts';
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
  const definition = binding.definition ?? {};
  const levels = useMemo(() => schemaLevels(definition, rows), [definition, rows]);
  const wide = !useCompactViewport('(max-width: 999px)');
  const visible = useMemo(
    () => visibleSchemaRows(rows, query, collapsed),
    [rows, query, collapsed]
  );
  const usage = useMemo(() => (content ? schemaUsage(fields, content) : null), [fields, content]);
  const active = selected ? rows.find((row) => row.semanticPath === selected) : undefined;
  const origin = useRuleOrigin(commit, active?.semanticPath);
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
  const level = (active && levels.get(active.path)) ?? schemaMode(definition);
  const lines = active && (
    <>
      {field && mapped === active.semanticPath && (
        <StoryRow name="Opened from">
          <code>{field}</code>
        </StoryRow>
      )}
      <OtherFacts story row={active} />
      <StoryRow name={usage && uses.length ? `Values · ${uses.length}` : 'Values'} label="Values">
        {!usage ? (
          <p>
            {pending ? 'Reading the values…' : 'The values could not be read.'}{' '}
            {retry && (
              <button type="button" onClick={retry}>
                Try again
              </button>
            )}
          </p>
        ) : !uses.length ? (
          <p>No values yet</p>
        ) : (
          <ul className={s.uses}>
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
                  <span dir="auto">
                    {labels.get(use.path) ?? changeCrumbs(use.path).join(' › ')}
                  </span>
                  <ArrowUpRight size={14} aria-hidden="true" />
                </Link>
                {use.path === field && <small>Opened from here</small>}
                {use.value !== undefined && <Fact value={use.value} />}
              </li>
            ))}
          </ul>
        )}
      </StoryRow>
    </>
  );
  const related = active ? relatedRules(definition, rows, active.semanticPath) : [];
  const story =
    active && commit && origin.data ? (
      <ValueStory
        flush
        aboutRule
        projectId={commit.project_id}
        repositoryPath={base.startsWith('/project/') ? undefined : base}
        returnTo={backToDefinition()}
        origin={origin.data}
        rows={lines}
      />
    ) : (
      <StoryCard flush>
        {commit &&
          (origin.error ? (
            <StoryUnread onRetry={origin.refetch} />
          ) : (
            <Skeleton className="my-3 h-5 bg-[var(--surface-panel)]" aria-busy="true" />
          ))}
        {lines}
      </StoryCard>
    );
  const details = active && (
    <RuleFrame
      over={active.parentPath ? active.semanticPath.slice(0, -active.name.length - 1) : 'Section'}
      title={active.name}
      onClose={wide ? () => choose(active) : undefined}
    >
      {valueRow(active).kind === 'node' ? (
        <RuleGroups
          key={`rules ${active.path}`}
          rules={[...placeRules(active, level), ...related]}
        />
      ) : (
        <FieldRules
          key={`rules ${active.path}`}
          row={valueRow(active)}
          level={level}
          more={related}
        />
      )}
      {onShowRules && related.length > 0 && (
        <button
          type="button"
          className={rules.link}
          onClick={() => onShowRules(active.semanticPath)}
        >
          View related rules
        </button>
      )}
      <details key={active.path} className={rules.story} open={!!field}>
        <summary>
          <ChevronRight size={16} aria-hidden="true" />
          Who set this, and its values
        </summary>
        {story}
      </details>
    </RuleFrame>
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
      <div className={yaml ? undefined : rules.split}>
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
                      level={levels.get(row.path) ?? 'guided'}
                      beside={wide}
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
                      {row === active && !wide && details}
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
        {!yaml &&
          ((wide && details) || (
            <RuleFrame over="Schema" title="Whole schema">
              <RuleGroups rules={wholeRules(definition, rows)} />
            </RuleFrame>
          ))}
      </div>
      {(selected || field) && !active && !yaml && (
        <output className={s.empty}>
          No matching field <code>{selected ?? field}</code>
        </output>
      )}
    </section>
  );
}
