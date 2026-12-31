'use client';

import type { SchemaMode } from '@t3x-dev/yschema';
import { Check, X } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { fitsWords, ruleLines, tryValue, typedValue } from '@/domain/schemas/ruleLines';
import type { SchemaFieldRow } from '@/domain/schemas/schemaFieldEditing';
import s from './RuleCard.module.css';
import { SchemaFieldFacts } from './SchemaFieldFacts';
import { LevelMark, LevelScale } from './SchemaLevel';

/** The card at the side of the fields: the rules that hold one place. */
export function RuleFrame({
  level,
  over,
  title,
  about,
  action,
  onClose,
  children,
}: {
  level: SchemaMode;
  /** Where the place stands, such as its section. */
  over: ReactNode;
  title: ReactNode;
  about?: unknown;
  action?: ReactNode;
  onClose?: () => void;
  children: ReactNode;
}) {
  return (
    <aside className={s.card} data-level={level} aria-label="Rules">
      <header>
        <div>
          <p>{over}</p>
          <h2>{title}</h2>
        </div>
        {action}
        {onClose && (
          <button type="button" className={s.close} aria-label="Close" onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </header>
      {typeof about === 'string' && <p className={s.about}>{about}</p>}
      {children}
    </aside>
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
  editing = false,
}: {
  row: SchemaFieldRow;
  level: SchemaMode;
  editing?: boolean;
}) {
  const [text, setText] = useState('');
  useEffect(() => setText(''), [row.path]);
  const tried = text === '' ? undefined : tryValue(row, typedValue(row.definition, text));
  const fits = tried?.fits;
  return (
    <div className={s.gate} data-fits={fits} data-level={level}>
      <ul className={s.rules}>
        {ruleLines(row).map((line, index) => {
          const passed = tried?.results[index];
          if (editing && passed !== false) return null;
          return (
            <li key={line.words} data-passed={passed} title={line.exact}>
              <span
                className={s.box}
                role="img"
                data-idle={passed === undefined || undefined}
                aria-label={passed ? 'Fits' : passed === false ? 'Does not fit' : 'Rule'}
              >
                {passed === true && <Check size={12} strokeWidth={3} aria-hidden="true" />}
                {passed === false && <X size={12} strokeWidth={3} aria-hidden="true" />}
              </span>
              {line.words}
            </li>
          );
        })}
      </ul>
      <label className={s.try}>
        <span>Try a value</span>
        <input
          value={text}
          maxLength={LONGEST}
          placeholder={String([row.definition.examples].flat()[0] ?? '')}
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

/** The level of a section or of the whole schema. */
export function LevelRules({
  level,
  around,
  own,
  onChange,
}: {
  level: SchemaMode;
  /** The place that a section follows without a level of its own. */
  around?: string;
  own?: boolean;
  /** Without a level, the section follows the place around it again. */
  onChange?: (level?: SchemaMode) => void;
}) {
  return (
    <>
      <LevelScale level={level} onChange={onChange} />
      {around && !own && <p className={s.note}>Same as {around}.</p>}
      {around && own && onChange && (
        <button type="button" className={s.link} onClick={() => onChange()}>
          Follow {around}
        </button>
      )}
    </>
  );
}

export function levelLine(level: SchemaMode, where: string) {
  return (
    <span className={s.level}>
      <LevelMark level={level} size={14} />
      {where}
    </span>
  );
}

/** What a place says beyond its rules, such as its default value or more examples. */
export function OtherFacts({ row, story }: { row: SchemaFieldRow; story?: boolean }) {
  const {
    description: _description,
    mode: _mode,
    pattern,
    minLength: _length,
    items: _items,
    examples,
    ...rest
  } = row.definition;
  // One example stands in the line of the format.
  const shown = Array.isArray(examples) && (examples.length > 1 || pattern === undefined);
  return <SchemaFieldFacts story={story} definition={shown ? { examples, ...rest } : rest} />;
}
