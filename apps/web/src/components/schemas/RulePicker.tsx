'use client';

import { Plus } from 'lucide-react';
import { useRef } from 'react';
import s from './RuleBox.module.css';

export interface RuleChoice {
  key: string;
  name: string;
  /** Why it cannot be added yet. */
  missing?: string;
}

/** Every rule that can be added, by name. */
export function RulePicker({
  groups,
  onAdd,
}: {
  groups: { name: string; choices: RuleChoice[] }[];
  onAdd: (key: string) => void;
}) {
  const box = useRef<HTMLDetailsElement>(null);
  return (
    <details className={s.picker} ref={box}>
      <summary>
        <Plus size={14} aria-hidden="true" />
        Add rule
      </summary>
      <div>
        {groups
          .filter(({ choices }) => choices.length)
          .map(({ name, choices }) => (
            <section key={name} aria-label={name}>
              <h4>{name}</h4>
              {choices.map(({ key, name: rule, missing }) => (
                <button
                  key={key}
                  type="button"
                  disabled={!!missing}
                  title={missing}
                  onClick={() => {
                    if (box.current) box.current.open = false;
                    onAdd(key);
                  }}
                >
                  {rule}
                </button>
              ))}
            </section>
          ))}
      </div>
    </details>
  );
}
