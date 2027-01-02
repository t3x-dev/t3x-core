import { TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import type { PlaceRule } from '@/domain/schemas/placeRules';
import type { RuleLevel } from '@/domain/schemas/schemaRestrictions';
import s from './SchemaLevel.module.css';

/** One thing that a schema says. A rule that stops a commit is a closed line, a rule that only
 * warns is a broken line with a sign, and what a part means is plain text without a frame. */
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
      {level === 'warn' && <TriangleAlert size={13} role="img" aria-label="Only warns" />}
      {children}
    </span>
  );
}

export const levelLabels: Record<RuleLevel, string> = {
  error: 'Stops a commit',
  warn: 'Only warns',
};

/** What a broken rule does. People choose it for each rule, only while they edit. */
export function WarnChoice({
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
    <select
      className={s.choice}
      aria-label={`If ${of} is broken`}
      value={level}
      onChange={(event) => onChange(event.target.value as RuleLevel)}
    >
      {(['error', 'warn'] as const).map((item) => (
        <option key={item} value={item} disabled={blocked && item !== level}>
          {levelLabels[item]}
        </option>
      ))}
    </select>
  );
}
