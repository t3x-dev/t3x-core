'use client';

import { X } from 'lucide-react';
import { useState } from 'react';
import s from './RuleBox.module.css';

/** The values of a rule, each in its own slot, and an empty slot for the next one. */
export function RuleValues({
  id,
  label,
  values,
  onAdd,
  onRemove,
}: {
  id: string;
  label: string;
  values: unknown[];
  /** False when the text is no value for this rule, so it stays to be corrected. */
  onAdd: (text: string) => boolean;
  onRemove: (value: unknown) => void;
}) {
  const [text, setText] = useState('');
  function add() {
    const next = text.trim();
    if (!next || onAdd(next)) setText('');
  }
  return (
    <div className={s.values}>
      {values.map((value) => (
        <span key={String(value)} className={s.value}>
          {String(value)}
          <button type="button" aria-label={`Remove ${value}`} onClick={() => onRemove(value)}>
            <X size={12} aria-hidden="true" />
          </button>
        </span>
      ))}
      <input
        id={id}
        aria-label={label}
        placeholder="Add a value"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={add}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          // Enter would send the form around it.
          event.preventDefault();
          add();
        }}
      />
    </div>
  );
}
