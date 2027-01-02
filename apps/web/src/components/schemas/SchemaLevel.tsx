import { TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import type { PlaceRule } from '@/domain/schemas/placeRules';
import type { RuleLevel } from '@/domain/schemas/schemaRestrictions';
import s from './SchemaLevel.module.css';

/** One thing that a schema says. An error is a closed dark line, a warning is a
 * gray broken line with a sign, and what a part means is plain text without a frame. */
export function Slot({
  level = 'error',
  fits,
  children,
}: {
  level?: PlaceRule['level'];
  /** Whether the value inside passes. Leave it out when nothing was checked. */
  fits?: boolean;
  children: ReactNode;
}) {
  return (
    <span className={s.slot} data-level={level} data-fits={fits}>
      {level === 'warn' && <TriangleAlert size={13} role="img" aria-label="Warning" />}
      {children}
    </span>
  );
}

export const levelLabels: Record<RuleLevel, string> = { error: 'Error', warn: 'Warning' };

/** Whether a broken rule is an error or a warning. It stands at the top right of the rule. */
export function LevelSwitch({
  of,
  level,
  blocked,
  onChange,
}: {
  /** The rule, for a person who cannot see the page. */
  of: string;
  level: RuleLevel;
  /** The other level has this rule already. */
  blocked?: boolean;
  onChange: (level: RuleLevel) => void;
}) {
  return (
    <fieldset className={s.switch} aria-label={`Level of ${of}`}>
      {(['error', 'warn'] as const).map((item) => (
        <button
          key={item}
          type="button"
          aria-pressed={item === level}
          disabled={blocked && item !== level}
          onClick={() => item !== level && onChange(item)}
        >
          {levelLabels[item]}
        </button>
      ))}
    </fieldset>
  );
}
