'use client';

import { type RuleDoc, ruleDocs, shortYaml } from '@t3x-dev/yschema/docs';
import { ArrowUpRight, Check, ChevronRight, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { ruleDocHref, ruleExamples } from '@/domain/schemas/ruleGuide';
import s from './RuleAbout.module.css';

/** The card is narrow. */
const yaml = (value: unknown) => shortYaml(value, 40);

/** What a rule does, an example, and what is good to know. */
export function RuleAbout({ doc, source }: { doc: RuleDoc; source?: unknown }) {
  const { fits, breaks } = ruleExamples(doc);
  return (
    <div className={s.about}>
      <p>{doc.says}</p>
      {source !== undefined && (
        <section>
          <h4>In this schema</h4>
          <pre>
            <code>{yaml(source)}</code>
          </pre>
        </section>
      )}
      <section>
        <h4>Example</h4>
        <pre>
          <code>{yaml(doc.example.schema)}</code>
        </pre>
        <ul className={s.examples}>
          {fits.map((value) => (
            <li key={yaml(value)} data-fits="true">
              <Check size={14} role="img" aria-label="Fits" />
              <code>{yaml(value)}</code>
            </li>
          ))}
          {breaks.map((value, index) => (
            <li key={yaml(value)} data-fits="false">
              <X size={14} role="img" aria-label="Does not fit" />
              <span>
                <code>{yaml(value)}</code>
                {index === 0 && <small>{doc.example.because}</small>}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h4>Good to know</h4>
        <ul className={s.details}>
          {doc.details.map((line) => (
            <li key={line}>
              {line.split('`').map((part, index) =>
                // Every second part stood between two marks.
                index % 2 ? <code key={`${index} ${part}`}>{part}</code> : part
              )}
            </li>
          ))}
        </ul>
      </section>
      <a href={ruleDocHref(doc)} target="_blank" rel="noreferrer">
        {doc.name} in the docs
        <ArrowUpRight size={14} aria-hidden="true" />
      </a>
    </div>
  );
}

/** One rule as a card. A click opens what it does, and changes nothing. */
export function RuleDisclosure({
  rule,
  source,
  children,
  className = '',
  ...state
}: {
  /** The name of the rule in the guide. */
  rule: string;
  source?: unknown;
  children: ReactNode;
  className?: string;
  'data-level'?: string;
  'data-fits'?: boolean;
}) {
  return (
    <details data-rule className={`${s.rule} ${className}`} {...state}>
      <summary>
        <span>{children}</span>
        <ChevronRight size={14} aria-hidden="true" />
      </summary>
      <RuleAbout doc={ruleDocs[rule]} source={source} />
    </details>
  );
}
