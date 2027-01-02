'use client';

import { ruleDocs } from '@t3x-dev/yschema/docs';
import { type ComponentProps, useMemo, useState } from 'react';
import { ownFunctions } from '@/domain/schemas/conditionRules';
import {
  type BetweenRule,
  betweenRules,
  newBetweenRule,
  sharedRuleDoc,
} from '@/domain/schemas/ruleGuide';
import type { SchemaDefinition, SchemaFieldRow } from '@/domain/schemas/schemaFieldEditing';
import { replaceSharedRule, rulePaths, sharedRules } from '@/domain/schemas/schemaRules';
import { ConditionEditor } from './ConditionEditor';
import { RuleDisclosure } from './RuleAbout';
import s from './RuleAbout.module.css';
import type { RuleChoice } from './RulePicker';
import { SchemaFieldProperties } from './SchemaDefinitionStructure';

/** The rules between one field and others, to add and change beside the field's own rules. */
function useBetweenRules({
  row,
  rows,
  definition,
  onChange,
}: {
  row: SchemaFieldRow;
  rows: SchemaFieldRow[];
  definition: SchemaDefinition;
  onChange: (definition: SchemaDefinition) => void;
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
    onChange(replaceSharedRule(definition, rules.length, next));
  }
  const editors = rules.map((rule, index) => {
    const doc = sharedRuleDoc(rule, definition);
    if (!doc || !(names(rule) || shown.has(rule.id))) return null;
    return (
      <article key={String(rule.id)} className={s.between} aria-label={`Rule ${rule.id}`}>
        <header>
          {ruleDocs[doc].name}
          <button
            type="button"
            aria-label={`Remove rule ${rule.id}`}
            onClick={() => onChange(replaceSharedRule(definition, index))}
          >
            Remove
          </button>
        </header>
        <ConditionEditor
          rule={rule}
          rows={rows}
          functions={ownFunctions(definition)}
          here
          onChange={(next) => onChange(replaceSharedRule(definition, index, next))}
        />
        <RuleDisclosure rule={doc}>What this rule does</RuleDisclosure>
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
  onDefinitionChange,
  ...properties
}: Omit<ComponentProps<typeof SchemaFieldProperties>, 'between' | 'kind' | 'path' | 'value'> & {
  row: SchemaFieldRow;
  rows: SchemaFieldRow[];
  definition: SchemaDefinition;
  onDefinitionChange: (definition: SchemaDefinition) => void;
}) {
  const between = useBetweenRules({ row, rows, definition, onChange: onDefinitionChange });
  return (
    <SchemaFieldProperties
      {...properties}
      studio
      kind={row.kind}
      path={row.semanticPath}
      value={row.definition}
      between={row.kind === 'slot' ? between : undefined}
    />
  );
}
