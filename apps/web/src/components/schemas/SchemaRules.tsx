'use client';

import { ArrowUpRight, ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import {
  type SchemaDefinition,
  schemaFieldRows,
  schemaRecord,
} from '@/domain/schemas/schemaFieldEditing';
import { relationEndpoints } from '@/domain/schemas/schemaRelations';
import {
  fieldChecks,
  nextRuleId,
  replaceSharedRule,
  rulePaths,
  ruleSummary,
  sharedRules,
} from '@/domain/schemas/schemaRules';
import { RuleEditor } from './SchemaDefinitionStructure';
import s from './SchemaRules.module.css';

export type RuleNavigation = {
  ruleField?: string;
  onRuleField?: (path?: string) => void;
  onInspectField?: (path: string) => void;
};

export function SchemaRules({
  definition,
  onChange,
  ruleField,
  onRuleField,
  onInspectField,
  invalid,
}: RuleNavigation & {
  invalid?: boolean;
  definition: SchemaDefinition;
  onChange?: (schema: SchemaDefinition) => void;
}) {
  const rows = useMemo(() => schemaFieldRows(definition), [definition]);
  const endpoints = useMemo(() => relationEndpoints(definition), [definition]);
  const types = schemaRecord(definition.relationTypes);
  const rules = sharedRules(definition);
  const [editing, setEditing] = useState<number>();
  const [editScope, setEditScope] = useState(ruleField);
  const parents = useMemo(
    () => new Map(rows.filter((r) => r.kind === 'node').map((r) => [r.path, r])),
    [rows]
  );
  const fieldList = rows
    .map((row) => ({
      row,
      checks: fieldChecks(row, row.parentPath ? parents.get(row.parentPath) : undefined),
    }))
    .filter(({ row, checks }) => checks.length && (!ruleField || ruleField === row.semanticPath));
  const shared = rules
    .map((rule, index) => ({ rule, index, paths: rulePaths(rule, rows) }))
    .filter(
      ({ index, paths }) =>
        !ruleField ||
        paths.includes(ruleField) ||
        (index === editing && (invalid || ruleField === editScope))
    );
  const current = useRef<HTMLDivElement>(null);

  function field(path: string) {
    return onInspectField ? (
      <button
        className={s.path}
        type="button"
        key={path}
        onClick={() => onInspectField(path)}
        aria-label={'Open ' + path + ' in Structure'}
      >
        <code>{path}</code>
        <ArrowUpRight aria-hidden="true" size={13} />
      </button>
    ) : (
      <code key={path}>{path}</code>
    );
  }

  function edit(index: number | undefined) {
    setEditScope(ruleField);
    setEditing(index);
    if (index !== undefined)
      requestAnimationFrame(() => {
        const input = current.current?.querySelector<HTMLInputElement>('input');
        input?.scrollIntoView?.({ block: 'nearest' });
        input?.focus();
      });
  }

  function add() {
    onRuleField?.();
    edit(rules.length);
    onChange?.(replaceSharedRule(definition, rules.length, { id: nextRuleId(rules) }));
  }

  return (
    <section aria-label="Rules and constraints" className={s.rules}>
      <header>
        <h2>Rules</h2>
        {ruleField && (
          <>
            <span>
              For <code>{ruleField}</code>
            </span>
            <button className={s.all} type="button" onClick={() => onRuleField?.()}>
              Show all rules
            </button>
          </>
        )}
        {onChange && (
          <button className={s.add} disabled={invalid} type="button" onClick={add}>
            <Plus size={14} aria-hidden="true" />
            Add rule
          </button>
        )}
      </header>
      <section aria-label="Shared rules">
        <div className={s.sectionTitle}>
          <h3>Shared rules</h3>
          <span>{shared.length}</span>
        </div>
        {!shared.length ? (
          <p>
            {ruleField
              ? 'No shared rules refer to this path.'
              : onChange
                ? 'No shared rules yet. Add a written guideline or require a relationship.'
                : 'This version has no shared rules.'}
          </p>
        ) : null}
        {shared.map(({ rule, index, paths }) => {
          const checked = rule.kind === 'required_relation';
          const id = String(rule.id ?? 'Missing ID');
          const expanded = editing === index && !!onChange;
          const type = String(rule.relationType ?? '');
          const missing =
            checked &&
            (!Object.hasOwn(types, type) ||
              !endpoints.includes(String(rule.from)) ||
              !endpoints.includes(String(rule.to)));
          const description = typeof rule.description === 'string' ? rule.description : '';
          const replace = (next?: SchemaDefinition) =>
            onChange?.(replaceSharedRule(definition, index, next));
          return (
            <div className={s.entry} key={index} data-active={expanded || undefined}>
              <div className={s.row}>
                <div>
                  <strong>
                    <code>{id}</code>
                  </strong>
                  <span>
                    {checked ? 'Required relationship · automatic' : 'Guideline · manual review'}
                  </span>
                </div>
                <div>
                  <p>{ruleSummary(rule)}</p>
                  {checked && description && <span>{description}</span>}
                  {missing && (
                    <span role="alert">
                      Check the relationship type and both endpoints in Relations.
                    </span>
                  )}
                </div>
                <div className={s.links}>{paths.map(field)}</div>
                {onChange && (
                  <button
                    type="button"
                    disabled={invalid}
                    aria-expanded={expanded}
                    aria-label={expanded ? 'Close rule ' + id : 'Edit rule ' + id}
                    onClick={() => edit(expanded ? undefined : index)}
                  >
                    {expanded ? (
                      <ChevronDown aria-hidden="true" size={14} />
                    ) : (
                      <ChevronRight aria-hidden="true" size={14} />
                    )}
                    {expanded ? 'Close' : 'Edit'}
                  </button>
                )}
              </div>
              {expanded && (
                <div ref={current} className={s.form}>
                  <RuleEditor
                    rule={rule}
                    rules={rules}
                    relations={types}
                    endpoints={endpoints}
                    friendly
                    onChange={replace}
                    onRemove={() => {
                      edit(undefined);
                      replace();
                    }}
                  />
                  {!checked && (
                    <div className={s.guidance}>
                      <label>
                        Reference a field
                        <select
                          aria-label={'Insert a field path in ' + id}
                          value=""
                          onChange={(e) => {
                            if (e.target.value)
                              replace({
                                ...rule,
                                description: [description.trimEnd(), e.target.value]
                                  .filter(Boolean)
                                  .join(' '),
                              });
                          }}
                        >
                          <option value="">Insert path into description…</option>
                          {rows
                            .filter((r) => r.kind === 'slot')
                            .map((row) => (
                              <option key={row.path} value={row.semanticPath}>
                                {row.semanticPath}
                              </option>
                            ))}
                        </select>
                      </label>
                      <span>Guidelines are read by people. They do not block a change.</span>
                    </div>
                  )}
                  {!Object.keys(types).length && (
                    <p>Define a type in Relations before requiring a connection.</p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </section>
      <section aria-label="Field constraints">
        <div className={s.sectionTitle}>
          <h3>Constraints</h3>
          <span>
            {fieldList.length} {fieldList.length === 1 ? 'path' : 'paths'}
          </span>
          <span>Open a field in Structure to {onChange ? 'edit' : 'inspect'} its constraints.</span>
        </div>
        {fieldList.length ? (
          fieldList.map(({ row, checks }) => (
            <div key={row.path} className={s.check}>
              {field(row.semanticPath)}
              <span>{checks.join(' · ')}</span>
            </div>
          ))
        ) : (
          <p>
            {ruleField
              ? 'No additional constraints on this path.'
              : 'No required fields or additional value constraints.'}
          </p>
        )}
      </section>
    </section>
  );
}
