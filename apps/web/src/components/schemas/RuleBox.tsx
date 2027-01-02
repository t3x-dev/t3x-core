'use client';

import { ruleDocs } from '@t3x-dev/yschema/docs';
import { ArrowUpRight, Check, ChevronRight, TriangleAlert, X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { PlaceRule } from '@/domain/schemas/placeRules';
import { type RuleRow, ruleExample } from '@/domain/schemas/ruleFrame';
import { ruleDocHref } from '@/domain/schemas/ruleGuide';
import s from './RuleBox.module.css';

/** What a rule holds: each value in its own slot. */
function RuleRows({ rows }: { rows: RuleRow[] }) {
  return rows.map(({ label, parts }, index) => (
    <div key={`${index} ${label}`} className={s.row}>
      {label && <span className={s.label}>{label}</span>}
      {parts.map(({ text, joins }, i) =>
        joins ? (
          <span key={`${i} ${text}`}>{text}</span>
        ) : (
          <code key={`${i} ${text}`} className={s.value}>
            {text || <span className="sr-only">Empty</span>}
          </code>
        )
      )}
    </div>
  ));
}

/** Every rule has this one frame: its name, and after a click its values and a small example.
 * Nothing here describes the rule. The docs do. */
export function RuleBox({
  rule: { key = '', name, rows = [], held, level },
  fits,
  result,
}: {
  rule: PlaceRule;
  /** Whether the value that a person tries passes. */
  fits?: boolean;
  /** The sign for it. */
  result?: ReactNode;
}) {
  const example = ruleExample(key, held);
  return (
    <details data-rule className={s.rule} data-level={level} data-fits={fits}>
      <summary>
        {level === 'warn' && <TriangleAlert size={13} role="img" aria-label="Only warns" />}
        <span>{name}</span>
        {result}
        <ChevronRight size={14} aria-hidden="true" />
      </summary>
      <div className={s.body}>
        <RuleRows rows={rows} />
        {example && (
          <section aria-label="Example">
            <h4>Example</h4>
            <RuleRows rows={example.rows} />
            <div className={s.try} data-fits="true">
              <Check size={14} role="img" aria-label="Fits" />
              <div>
                <RuleRows rows={example.fits} />
              </div>
            </div>
            <div className={s.try} data-fits="false">
              <X size={14} role="img" aria-label="Does not fit" />
              <div>
                <RuleRows rows={example.breaks} />
              </div>
            </div>
          </section>
        )}
        <a href={ruleDocHref(ruleDocs[key])} target="_blank" rel="noreferrer">
          Docs
          <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      </div>
    </details>
  );
}
