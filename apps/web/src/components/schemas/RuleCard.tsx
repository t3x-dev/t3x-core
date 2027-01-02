'use client';

import type { SchemaMode } from '@t3x-dev/yschema';
import { Check, X } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { fieldFormat } from '@/domain/schemas/fieldTypes';
import { type PlaceRule, placeRules } from '@/domain/schemas/placeRules';
import { fitsWords, tryValue, typedValue } from '@/domain/schemas/ruleLines';
import type { SchemaFieldRow } from '@/domain/schemas/schemaFieldEditing';
import { otherFieldWords, ruleLevel } from '@/domain/schemas/schemaRestrictions';
import s from './RuleCard.module.css';
import { SchemaFieldFacts } from './SchemaFieldFacts';
import { RuleSlot, Slot } from './SchemaLevel';

/** The card at the side of the fields: the rules that hold one place. */
export function RuleFrame({
  over,
  title,
  onClose,
  children,
}: {
  /** Where the place stands, such as its section. */
  over: ReactNode;
  title: ReactNode;
  onClose?: () => void;
  children: ReactNode;
}) {
  return (
    <aside className={s.card} aria-label="Rules">
      <header>
        <div>
          <p>{over}</p>
          <h2>{title}</h2>
        </div>
        {onClose && (
          <button type="button" className={s.close} aria-label="Close" onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </header>
      {children}
    </aside>
  );
}

const groups: { level: PlaceRule['level']; name: string }[] = [
  { level: 'error', name: 'Rules' },
  { level: 'warn', name: 'Only warns' },
  { level: 'meaning', name: 'Meaning' },
];

/** What a place asks, in the order that matters: what stops a commit, what only warns, and then
 * what it means for people and AI. A group without a line is left out. */
export function RuleGroups({
  rules,
  results = [],
}: {
  rules: PlaceRule[];
  /** How a tried value does, for each line of `ruleLines`. */
  results?: (boolean | undefined)[];
}) {
  return (
    <div className={s.groups}>
      {groups.map(({ level, name }) => {
        const held = rules.filter((rule) => rule.level === level);
        if (!held.length) return null;
        return (
          <section key={level} aria-label={name} data-level={level}>
            <h3>{name}</h3>
            <ul>
              {held.map(({ key, source, words, exact, line }) => {
                const passed = line === undefined ? undefined : results[line];
                const text = (
                  <>
                    <span>{words}</span>
                    {exact && <code>{exact}</code>}
                    {passed !== undefined && (
                      <span role="img" aria-label={passed ? 'Fits' : 'Does not fit'}>
                        {passed ? (
                          <Check size={14} aria-hidden="true" />
                        ) : (
                          <X size={14} aria-hidden="true" />
                        )}
                      </span>
                    )}
                  </>
                );
                return (
                  <li key={`${line} ${words}`} data-passed={passed}>
                    {key ? (
                      <RuleSlot rule={key} source={source} level={level} fits={passed}>
                        {text}
                      </RuleSlot>
                    ) : (
                      <Slot level={level} fits={passed}>
                        {text}
                      </Slot>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** Longer values belong in a file. */
const LONGEST = 20_000;

/** Every rule of one field, then a place to try a value against them. Where the rules are inputs
 * already, only the ones that a value breaks are listed again. */
export function FieldRules({
  row,
  level: mode,
  more = [],
  editing = false,
}: {
  row: SchemaFieldRow;
  level: SchemaMode;
  /** Rules between places that name this field. */
  more?: PlaceRule[];
  editing?: boolean;
}) {
  const [text, setText] = useState('');
  useEffect(() => setText(''), [row.path]);
  const tried = text === '' ? undefined : tryValue(row, typedValue(row.definition, text));
  const level = ruleLevel(mode);
  const fits = tried?.fits;
  // A broken rule that only warns is no mistake.
  const warns = tried?.warns || (fits === false && level === 'warn');
  const rules = placeRules(row, mode).filter(
    ({ line }) => !editing || (line !== undefined && tried?.results[line] === false)
  );
  return (
    <div className={s.gate} data-fits={warns ? 'warns' : fits}>
      {rules.length + more.length > 0 && (
        <RuleGroups rules={[...rules, ...more]} results={tried?.results} />
      )}
      <label className={s.try}>
        <span>Try a value</span>
        <input
          value={text}
          maxLength={LONGEST}
          placeholder={String(
            [row.definition.examples].flat()[0] ?? fieldFormat(row.definition)?.example ?? ''
          )}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <output className={s.result}>
        {warns
          ? 'Gives a warning. It can be committed.'
          : fits === undefined
            ? null
            : fits
              ? fitsWords(row)
              : 'Does not fit. Fix the value or change the rule.'}
        {tried?.reason && <small>{tried.reason}</small>}
      </output>
    </div>
  );
}

/** Whether a section takes fields that the schema does not name. */
export function OtherFields({
  mode,
  around,
  own,
  onChange,
}: {
  mode: SchemaMode;
  /** The place that a section follows without a choice of its own. */
  around: string;
  own: boolean;
  /** Without a choice, the section follows the place around it again. */
  onChange: (mode?: SchemaMode) => void;
}) {
  return (
    <label className={s.others}>
      <span>Fields that the schema does not name</span>
      <select
        value={own ? mode : ''}
        onChange={(event) => onChange((event.target.value || undefined) as SchemaMode | undefined)}
      >
        <option value="">
          Same as {around}
          {own
            ? ''
            : ` (${{ guided: 'allowed', strict: 'not allowed', free: 'only warns' }[mode]})`}
        </option>
        <option value="guided">Allowed</option>
        <option value="strict">Not allowed</option>
        {own && mode === 'free' && <option value="free">{otherFieldWords.free}</option>}
      </select>
    </label>
  );
}

/** What a place says beyond its rules, such as its default value. */
export function OtherFacts({ row, story }: { row: SchemaFieldRow; story?: boolean }) {
  const {
    description: _description,
    contentGuidance: _guidance,
    format: _format,
    examples: _examples,
    mode: _mode,
    warn: _warn,
    synonyms: _synonyms,
    mentioned: _mentioned,
    choices: _choices,
    gapQuestion: _ask,
    pattern: _pattern,
    minLength: _length,
    items: _items,
    itemKey: _itemKey,
    properties: _properties,
    requiredProperties: _requiredProperties,
    value: _value,
    ...rest
  } = row.definition;
  return <SchemaFieldFacts story={story} definition={rest} />;
}
