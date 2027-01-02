'use client';

import type { SchemaMode } from '@t3x-dev/yschema';
import { Check, X } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { fieldFormat } from '@/domain/schemas/fieldTypes';
import { type PlaceRule, placeRules } from '@/domain/schemas/placeRules';
import { fitsWords, tryValue, typedValue } from '@/domain/schemas/ruleLines';
import type { SchemaFieldRow } from '@/domain/schemas/schemaFieldEditing';
import { schemaModeEffects, schemaModeLabels } from '@/domain/schemas/schemaRestrictions';
import s from './RuleCard.module.css';
import { SchemaFieldFacts } from './SchemaFieldFacts';
import { LevelScale, Slot } from './SchemaLevel';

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

const levels: SchemaMode[] = ['strict', 'guided', 'free'];

/** What a place asks, in the order that matters: what is checked, what is advice, what is open.
 * A level without a rule is left out, and nothing here explains the levels. */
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
      {levels.map((level) => {
        const held = rules.filter((rule) => rule.level === level);
        if (!held.length) return null;
        return (
          <section key={level} aria-label={`${schemaModeLabels[level].name} rules`}>
            <h3>{schemaModeLabels[level].name}</h3>
            <ul>
              {held.map(({ words, exact, line }) => {
                const passed = line === undefined ? undefined : results[line];
                return (
                  <li key={`${line} ${words}`} data-passed={passed}>
                    <Slot level={level} fits={passed}>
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
                    </Slot>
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

const result = {
  strict: 'Does not fit. Fix it, or commit with a reason.',
  guided: 'Does not fit. Fix it, or commit with a reason.',
  free: 'Does not fit. Allowed, with a note.',
};

/** Every rule of one field, then a place to try a value against them. Where the rules are inputs
 * already, only the ones that a value breaks are listed again. */
export function FieldRules({
  row,
  level,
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
  const fits = tried?.fits;
  const rules = placeRules(row, level).filter(
    ({ line }) => !editing || (line !== undefined && tried?.results[line] === false)
  );
  return (
    <div className={s.gate} data-fits={fits} data-level={level}>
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
        {fits === undefined ? null : fits ? fitsWords(row) : result[level]}
        {tried?.reason && <small>{tried.reason}</small>}
      </output>
    </div>
  );
}

/** Where a person sets the level of a section. The effect of the chosen one stands below. */
export function LevelChoice({
  level,
  around,
  own,
  onChange,
}: {
  level: SchemaMode;
  /** The place that a section follows without a level of its own. */
  around: string;
  own: boolean;
  /** Without a level, the section follows the place around it again. */
  onChange: (level?: SchemaMode) => void;
}) {
  return (
    <div className={s.choice}>
      <LevelScale level={level} onChange={onChange} />
      <p className={s.note}>
        {schemaModeEffects[level]}
        {!own && ` Same as ${around}.`}
      </p>
      {own && (
        <button type="button" className={s.link} onClick={() => onChange()}>
          Follow {around}
        </button>
      )}
    </div>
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
