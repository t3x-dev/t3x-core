'use client';

import type { YValue } from '@t3x-dev/yops';
import type { RuleFunction } from '@t3x-dev/yschema';
import { useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';
import {
  conditionFields,
  conditionSections,
  conditionSentence,
  conditionWords,
  type FieldChoice,
  pointsTo,
} from '@/domain/schemas/conditionRules';
import { typedValue } from '@/domain/schemas/ruleLines';
import type { SchemaDefinition, SchemaFieldRow } from '@/domain/schemas/schemaFieldEditing';
import styles from './SchemaDefinitionStructure.module.css';
import { WarnChoice } from './SchemaLevel';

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
  onChange,
}: {
  row?: SchemaFieldRow;
  values: unknown[];
  onChange: (values: YValue[]) => void;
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
              onChange={(event) =>
                onChange(
                  choices.filter((item) =>
                    item === choice ? event.target.checked : values.includes(item)
                  )
                )
              }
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
        onChange(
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
  onChange: save,
}: {
  rule: SchemaDefinition;
  rows?: SchemaFieldRow[];
  functions?: Record<string, RuleFunction>;
  /** It stands beside a field, so its section is known. */
  here?: boolean;
  onChange: (rule: SchemaDefinition) => void;
}) {
  /** A part without a value is left out of what is saved. */
  const onChange = (next: SchemaDefinition) =>
    save(Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined)));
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

  function write(check: string, [first = '', second = '', ...more]: string[], at = rule.at) {
    const base = {
      id: rule.id,
      ...(at ? { at } : {}),
      ...(rule.level === 'warn' ? { level: 'warn' } : {}),
      ...(rule.description === undefined ? {} : { description: rule.description }),
    };
    if (check === 'needed_when')
      return onChange({ ...base, kind: check, field: first, when: second });
    onChange({ ...base, kind: 'condition', check, fields: [first, second, ...more] });
  }
  /** Another question keeps the fields that still make sense in it. */
  function ask(next: string) {
    const taken = Object.hasOwn(functions, next) ? functions[next].takes.length : 2;
    const free = (fields?.inside ?? []).map(({ value }) => value);
    const kept = names.filter((name) => !needed || name);
    if (next === 'points_to') return write(next, pointsTo(kept[0] ?? '', fields?.lists[0]));
    const filled = [...kept.slice(0, taken), ...free.filter((name) => !kept.includes(name))];
    const local = next === 'needed_when' ? filled.filter((name) => !name.startsWith('/')) : filled;
    if (!Object.hasOwn(functions, next)) return write(next, local.slice(0, 2));
    onChange({
      ...rule,
      kind: 'condition',
      check: next,
      fields: Array.from({ length: taken }, (_, index) => filled[index] ?? ''),
      field: undefined,
      when: undefined,
      is: undefined,
    });
  }
  const setName = (index: number, name: string) => {
    if (needed)
      return onChange({
        ...rule,
        [index ? 'when' : 'field']: name,
        ...(index && { is: undefined }),
      });
    if (check === 'points_to' && index === 1)
      return write(
        check,
        pointsTo(
          names[0] ?? '',
          fields?.lists.find(({ value }) => value === name)
        )
      );
    onChange({ ...rule, fields: names.map((item, i) => (i === index ? name : item)) });
  };
  const when = fields?.inside.find(({ value }) => value === names[1])?.row;
  const question = (
    <select
      aria-label={`Question for rule ${id}`}
      value={check}
      onChange={(event) => ask(event.target.value)}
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
            onChange={(event) => {
              const at = event.target.value;
              const local = conditionFields(rows, at).inside.map(({ value }) => value);
              // Fields of the old section mean nothing in the new one.
              const next = names.map((name, i) =>
                name.startsWith('/') || i > 1
                  ? name
                  : (local[check === 'on_or_after' ? 1 - i : i] ?? '')
              );
              if (needed || !own) write(check, next, at);
              else onChange({ ...rule, at, fields: next });
            }}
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
              onChange={(is) => onChange({ ...rule, is: is.length ? is : undefined })}
            />
          )}
        </div>
      )}
      <label>
        {!here && <span>If it is broken</span>}
        <WarnChoice
          of={conditionSentence(rule, functions)}
          level={rule.level === 'warn' ? 'warn' : 'error'}
          onChange={(level) => onChange({ ...rule, level: level === 'warn' ? level : undefined })}
        />
      </label>
    </div>
  );
}
