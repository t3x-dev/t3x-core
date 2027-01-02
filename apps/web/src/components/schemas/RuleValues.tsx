'use client';

import { X } from 'lucide-react';
import { useState } from 'react';
import s from './RuleBox.module.css';

/** The values of a rule, each in its own slot, and an empty slot for the next one. */
export function RuleValues({
  id,
  label,
  values,
  onChange,
}: {
  id: string;
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
}) {
  const [text, setText] = useState('');
  function add() {
    const next = text.trim();
    setText('');
    if (next && !values.includes(next)) onChange([...values, next]);
  }
  return (
    <div className={s.values}>
      {values.map((value) => (
        <span key={value} className={s.value}>
          {value}
          <button
            type="button"
            aria-label={`Remove ${value}`}
            onClick={() => onChange(values.filter((item) => item !== value))}
          >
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
