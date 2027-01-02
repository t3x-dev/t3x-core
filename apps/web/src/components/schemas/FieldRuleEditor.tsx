'use client';

import { ruleDocs } from '@t3x-dev/yschema/docs';
import {
  type BetweenRule,
  betweenRules,
  newBetweenRule,
  ownFunctions,
  type SchemaAction,
  sharedRules,
} from '@t3x-dev/yschema/edit';
import { X } from 'lucide-react';
import { type ComponentProps, useMemo, useState } from 'react';
import { sharedRuleDoc } from '@/domain/schemas/ruleGuide';
import type { SchemaDefinition, SchemaFieldRow } from '@/domain/schemas/schemaFieldEditing';
import { rulePaths } from '@/domain/schemas/schemaRules';
import { ConditionEditor } from './ConditionEditor';
import s from './RuleBox.module.css';
import type { RuleChoice } from './RulePicker';
import { SchemaFieldProperties } from './SchemaDefinitionStructure';
import { LevelSwitch } from './SchemaLevel';

/** The rules between one field and others, to add and change beside the field's own rules. */
function useBetweenRules({
  row,
  rows,
  definition,
  onAction,
}: {
  row: SchemaFieldRow;
  rows: SchemaFieldRow[];
  definition: SchemaDefinition;
  onAction: (action: SchemaAction) => void;
}) {
  const rules = sharedRules(definition);
  const names = (rule: SchemaDefinition) => {
    const doc = sharedRuleDoc(rule, definition);
    return (betweenRules as readonly unknown[]).includes(doc) &&
      rulePaths(rule, rows).includes(row.semanticPath)
      ? doc
      : undefined;
  };
  // A rule that now names other fields stays here until the field is closed.
  const [shown, setShown] = useState(() => new Set(rules.filter(names).map(({ id }) => id)));
  const made = useMemo(
    () => new Map(betweenRules.map((kind) => [kind, newBetweenRule(kind, row, rows, definition)])),
    [row, rows, definition]
  );
  const choices = betweenRules.map((key): RuleChoice => {
    const next = made.get(key);
    return {
      key,
      name: ruleDocs[key].name,
      missing: typeof next === 'string' ? next : undefined,
    };
  });
  function add(key: string) {
    const next = made.get(key as BetweenRule);
    if (!next || typeof next === 'string') return;
    setShown((current) => new Set(current).add(next.id));
    onAction({ action: 'add_between', rule: next });
  }
  const editors = rules.map((rule, index) => {
    const doc = sharedRuleDoc(rule, definition);
    if (!doc || !(names(rule) || shown.has(rule.id))) return null;
    return (
      <article
        key={String(rule.id)}
        className={s.edit}
        data-level={rule.level === 'warn' ? 'warn' : 'error'}
        aria-label={`Rule ${rule.id}`}
      >
        <header>
          <span>{ruleDocs[doc].name}</span>
          <LevelSwitch
            of={`${ruleDocs[doc].name} ${rule.id}`}
            level={rule.level === 'warn' ? 'warn' : 'error'}
            onChange={(level) => onAction({ action: 'set_level', id: index, level })}
          />
          <button
            type="button"
            className={s.remove}
            aria-label={`Remove rule ${rule.id}`}
            onClick={() => onAction({ action: 'remove_between', id: index })}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </header>
        <ConditionEditor
          rule={rule}
          rows={rows}
          functions={ownFunctions(definition)}
          here
          onAction={(action) => onAction({ ...action, id: index })}
        />
      </article>
    );
  });
  return { choices, add, editors };
}

/** Every rule of one field as inputs: its own rules, then the ones between it and other fields. */
export function FieldRuleEditor({
  row,
  rows,
  definition,
  onAction,
  ...properties
}: Omit<
  ComponentProps<typeof SchemaFieldProperties>,
  'between' | 'kind' | 'path' | 'value' | 'onAction'
> & {
  row: SchemaFieldRow;
  rows: SchemaFieldRow[];
  definition: SchemaDefinition;
  onAction: (action: SchemaAction) => void;
}) {
  const between = useBetweenRules({ row, rows, definition, onAction });
  return (
    <SchemaFieldProperties
      {...properties}
      studio
      kind={row.kind}
      path={row.semanticPath}
      value={row.definition}
      onAction={(action) => onAction({ ...action, at: row.semanticPath, kind: row.kind })}
      between={row.kind === 'slot' ? between : undefined}
    />
  );
}
