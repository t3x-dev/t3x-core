'use client';

import { ArrowUpRight, GitCompare, Plus, ScrollText, Waypoints } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { NodeRow, NodeRows } from '@/components/changes/NodeRow';
import { conditionScope, isCondition, ownFunctions } from '@/domain/schemas/conditionRules';
import { typeWords } from '@/domain/schemas/fieldWords';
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
import { EditButton } from './EditButton';
import { OwnFunctions } from './OwnFunctions';
import { RuleEditor } from './SchemaDefinitionStructure';
import { SchemaFieldFacts } from './SchemaFieldFacts';
import { Slot } from './SchemaLevel';
import { SchemaRowIcon } from './SchemaRow';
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
  const functions = useMemo(() => ownFunctions(definition), [definition]);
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
  const [opened, setOpened] = useState<string>();
  const current = useRef<HTMLDivElement>(null);

  function field(path: string) {
    return onInspectField ? (
      <button
        className={s.path}
        type="button"
        key={path}
        onClick={() => onInspectField(path)}
        aria-label={'Open ' + path + ' in the fields'}
      >
        <code>{path}</code>
        <ArrowUpRight aria-hidden="true" size={13} />
      </button>
    ) : (
      <code key={path}>{path}</code>
    );
  }

  function toggle(key: string) {
    if (invalid) return;
    setOpened(opened === key ? undefined : key);
    setEditing(undefined);
  }

  function edit(index: number | undefined) {
    setEditScope(ruleField);
    setEditing(index);
  }

  function add() {
    onRuleField?.();
    edit(rules.length);
    setOpened(`rule ${rules.length}`);
    onChange?.(replaceSharedRule(definition, rules.length, { id: nextRuleId(rules) }));
    requestAnimationFrame(() => {
      const input = current.current?.querySelector<HTMLInputElement>('input');
      input?.scrollIntoView?.({ block: 'nearest' });
      input?.focus();
    });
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
                ? 'No shared rules yet. Add a condition between fields or a written guideline.'
                : 'This version has no shared rules.'}
          </p>
        ) : null}
        {!!shared.length && (
          <NodeRows value="Rule" aside="Kind">
            <div role="tree" aria-label="Shared rules">
              {shared.map(({ rule, index, paths }) => {
                const condition = isCondition(rule);
                const connection = rule.kind === 'required_relation';
                const checked = condition || connection;
                const id = String(rule.id ?? 'Missing ID');
                const open = opened === `rule ${index}`;
                const editable = open && editing === index && !!onChange;
                const type = String(rule.relationType ?? '');
                const missing =
                  connection &&
                  (!Object.hasOwn(types, type) ||
                    !endpoints.includes(String(rule.from)) ||
                    !endpoints.includes(String(rule.to)));
                const description = typeof rule.description === 'string' ? rule.description : '';
                const replace = (next?: SchemaDefinition) =>
                  onChange?.(replaceSharedRule(definition, index, next));
                const Icon = condition ? GitCompare : checked ? Waypoints : ScrollText;
                return (
                  <NodeRow
                    key={index}
                    name={id}
                    path={id}
                    icon={<Icon size={16} aria-hidden="true" />}
                    value={
                      <>
                        {checked ? (
                          <Slot level={rule.level === 'warn' ? 'warn' : 'error'}>
                            {ruleSummary(rule, definition)}
                          </Slot>
                        ) : (
                          ruleSummary(rule)
                        )}
                        {missing && (
                          <span role="alert" className={s.missing}>
                            Check the relationship type and both endpoints in Relations.
                          </span>
                        )}
                      </>
                    }
                    aside={
                      condition
                        ? conditionScope(rule) || 'Condition'
                        : checked
                          ? 'Required relation'
                          : 'Guideline'
                    }
                    open={open}
                    onOpen={() => toggle(`rule ${index}`)}
                  >
                    <div ref={open ? current : undefined} className={s.details}>
                      {!editable && (
                        <>
                          {checked && description && <p>{description}</p>}
                          {paths.length ? (
                            <div className={s.links}>{paths.map(field)}</div>
                          ) : (
                            !onChange && <p>This rule names no field.</p>
                          )}
                        </>
                      )}
                      {onChange && (
                        <EditButton
                          what={`rule ${id}`}
                          editing={editable}
                          disabled={invalid}
                          onChange={(next) => edit(next ? index : undefined)}
                        />
                      )}
                      {editable && (
                        <div className={s.form}>
                          <RuleEditor
                            rule={rule}
                            rules={rules}
                            relations={types}
                            endpoints={endpoints}
                            rows={rows}
                            functions={functions}
                            friendly
                            onChange={replace}
                            onRemove={() => {
                              edit(undefined);
                              setOpened(undefined);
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
                              <span>
                                Guidelines are read by people. They do not block a change.
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </NodeRow>
                );
              })}
            </div>
          </NodeRows>
        )}
      </section>
      {!ruleField && (
        <OwnFunctions
          definition={definition}
          rules={rules}
          disabled={invalid}
          onChange={onChange}
        />
      )}
      <section aria-label="Field constraints">
        <div className={s.sectionTitle}>
          <h3>Rules on fields</h3>
          <span>{fieldList.length}</span>
        </div>
        {fieldList.length ? (
          <NodeRows value="Rule" aside="Type">
            <div role="tree" aria-label="Rules on fields">
              {fieldList.map(({ row, checks }) => (
                <NodeRow
                  key={row.path}
                  name={row.semanticPath}
                  path={row.semanticPath}
                  icon={<SchemaRowIcon row={row} />}
                  value={checks.join(' · ')}
                  aside={typeWords(row)}
                  open={opened === row.path}
                  onOpen={() => toggle(row.path)}
                >
                  <div className={s.details}>
                    <SchemaFieldFacts definition={row.definition} />
                    {field(row.semanticPath)}
                  </div>
                </NodeRow>
              ))}
            </div>
          </NodeRows>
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
