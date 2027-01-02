'use client';

import type { RuleFunction } from '@t3x-dev/yschema';
import {
  conditionFields,
  conditionSections,
  type FieldChoice,
  pointsTo,
  type RuleAction,
} from '@t3x-dev/yschema/edit';
import { useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';
import { conditionSentence, conditionWords } from '@/domain/schemas/conditionRules';
import { typedValue } from '@/domain/schemas/ruleLines';
import type { SchemaDefinition, SchemaFieldRow } from '@/domain/schemas/schemaFieldEditing';
import styles from './SchemaDefinitionStructure.module.css';
import { LevelSwitch } from './SchemaLevel';

type Choices = { inside: FieldChoice[]; elsewhere: FieldChoice[] };
const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** One field of the sentence. A name that the schema does not have stays visible. */
function FieldSelect({
  label,
  value,
  choices,
  onChange,
}: {
  label: string;
  value: string;
  choices?: Choices;
  onChange: (value: string) => void;
}) {
  if (!choices)
    return (
      <Input
        aria-label={label}
        className="text-xs"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  const all = [...choices.inside, ...choices.elsewhere];
  const options = (fields: FieldChoice[]) =>
    fields.map((field) => (
      <option key={field.value} value={field.value}>
        {field.label}
      </option>
    ));
  return (
    <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      {!all.some((field) => field.value === value) && (
        <option value={value}>{value ? `${value} · not in the schema` : 'Choose a field…'}</option>
      )}
      {options(choices.inside)}
      {choices.elsewhere.length > 0 && (
        <optgroup label="Somewhere else">{options(choices.elsewhere)}</optgroup>
      )}
    </select>
  );
}

/** The values that make a field needed: a tick for each choice, or one line of text. */
function NeededValues({
  row,
  values,
  onValue,
  onValues,
}: {
  row?: SchemaFieldRow;
  values: unknown[];
  onValue: (value: unknown, held: boolean) => void;
  onValues: (values: unknown[]) => void;
}) {
  const written = values.map((value) =>
    typeof value === 'string' ? value : JSON.stringify(value)
  );
  const [draft, setDraft] = useState(written.join(', '));
  const saved = written.join(', ');
  useEffect(() => {
    setDraft((current) => (current.replace(/,\s*$/, '') === saved ? current : saved));
  }, [saved]);
  const choices = row?.definition.enum;
  if (Array.isArray(choices))
    return (
      <fieldset className={styles.values} aria-label="Values that make it needed">
        {choices.map((choice) => (
          <label key={String(choice)}>
            <input
              type="checkbox"
              checked={values.includes(choice)}
              onChange={(event) => onValue(choice, event.target.checked)}
            />
            {String(choice)}
          </label>
        ))}
      </fieldset>
    );
  return (
    <Input
      aria-label="Values that make it needed"
      placeholder="Any value, or write some: paid, booked"
      className="text-xs"
      value={draft}
      onChange={(event) => {
        setDraft(event.target.value);
        onValues(
          event.target.value
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean)
            .map((item) => typedValue(row?.definition ?? { type: 'string' }, item))
        );
      }}
    />
  );
}

/** A condition between fields, filled in as a sentence. Nobody has to know how it is saved. */
export function ConditionEditor({
  rule,
  rows,
  functions = {},
  here = false,
  onAction,
}: {
  rule: SchemaDefinition;
  rows?: SchemaFieldRow[];
  functions?: Record<string, RuleFunction>;
  /** It stands beside a field, so its section is known, and the card has its level. */
  here?: boolean;
  onAction: (action: RuleAction) => void;
}) {
  const id = text(rule.id);
  const needed = rule.kind === 'needed_when';
  const check = needed ? 'needed_when' : text(rule.check);
  const own = Object.hasOwn(functions, check) ? functions[check] : undefined;
  const fields = rows && conditionFields(rows, rule.at);
  const names = needed
    ? [text(rule.field), text(rule.when)]
    : Array.isArray(rule.fields)
      ? rule.fields.map(text)
      : [];
  const inside = fields && { inside: fields.inside, elsewhere: [] };
  const lists = fields && { inside: fields.lists, elsewhere: [] };
  const sections = rows && conditionSections(rows);

  const setName = (position: number, field: string) =>
    onAction({ action: 'set_field', position, field });
  const when = fields?.inside.find(({ value }) => value === names[1])?.row;
  const question = (
    <select
      aria-label={`Question for rule ${id}`}
      value={check}
      onChange={(event) => onAction({ action: 'set_check', check: event.target.value })}
    >
      {!conditionWords[check] && !own && <option value={check}>{check || 'Choose…'}</option>}
      {Object.entries(conditionWords).map(([name, words]) => (
        <option
          key={name}
          value={name}
          disabled={name === 'points_to' && lists?.inside.length === 0}
        >
          {words}
        </option>
      ))}
      {Object.keys(functions).length > 0 && (
        <optgroup label="Own functions">
          {Object.entries(functions).map(([name, { says }]) => (
            <option key={name} value={name}>
              {says}
            </option>
          ))}
        </optgroup>
      )}
    </select>
  );
  return (
    <div className={styles.condition}>
      {sections && !here && (
        <label>
          <span>Where</span>
          <select
            aria-label={`Section for rule ${id}`}
            value={text(rule.at)}
            onChange={(event) => onAction({ action: 'set_section', section: event.target.value })}
          >
            {!sections.some(({ value }) => value === text(rule.at)) && (
              <option value={text(rule.at)}>{text(rule.at) || 'Whole schema'}</option>
            )}
            {sections.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      )}
      {own || (!needed && !conditionWords[check]) ? (
        <>
          <label>
            <span>Rule</span>
            {question}
          </label>
          {names.map((name, index) => (
            <label key={own?.takes[index] ?? index}>
              <span>{own?.takes[index] ?? `Field ${index + 1}`}</span>
              <FieldSelect
                label={`${own?.takes[index] ?? `Field ${index + 1}`} for rule ${id}`}
                value={name}
                choices={fields}
                onChange={(next) => setName(index, next)}
              />
            </label>
          ))}
        </>
      ) : (
        <div className={styles.sentence}>
          <FieldSelect
            label={`First field for rule ${id}`}
            value={names[0] ?? ''}
            choices={needed ? inside : fields}
            onChange={(next) => setName(0, next)}
          />
          {question}
          <FieldSelect
            label={`Second field for rule ${id}`}
            value={names[1] ?? ''}
            choices={needed ? inside : check === 'points_to' ? lists : fields}
            onChange={(next) => setName(1, next)}
          />
          {needed && (
            <NeededValues
              key={names[1]}
              row={when}
              values={Array.isArray(rule.is) ? rule.is : []}
              onValue={(value, held) =>
                onAction({ action: held ? 'add_value' : 'remove_value', value })
              }
              onValues={(values) => onAction({ action: 'set_values', values })}
            />
          )}
        </div>
      )}
      {!here && (
        <LevelSwitch
          of={conditionSentence(rule, functions)}
          level={rule.level === 'warn' ? 'warn' : 'error'}
          onChange={(level) => onAction({ action: 'set_level', level })}
        />
      )}
    </div>
  );
}
