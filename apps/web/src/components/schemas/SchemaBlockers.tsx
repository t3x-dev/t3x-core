import { ChevronRight } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { changeCrumbs } from '@/domain/changes/changePresentation';
import type { ReviewBlocker } from '@/domain/schemas/reviewBlockers';
import s from './SchemaBlockers.module.css';

/** What stops a review, above the fields it is about. */
export function SchemaBlockers({
  items,
  fields,
  onOpen,
  live = false,
}: {
  items: readonly ReviewBlocker[];
  /** The paths that have a row on this page. */
  fields: ReadonlySet<string>;
  onOpen: (path: string) => void;
  /** Found while a person is still typing, so the focus stays where it is. */
  live?: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (items.length && !live) heading.current?.focus();
  }, [items, live]);
  return (
    <section
      className={s.box}
      aria-labelledby="schema-blockers"
      aria-live={live ? 'polite' : undefined}
    >
      <h2 id="schema-blockers" ref={heading} tabIndex={-1}>
        {items.length === 1
          ? '1 thing to fix before the review'
          : `${items.length} things to fix before the review`}
      </h2>
      <ul>
        {items.map(({ path, message }) => {
          const place = path && changeCrumbs(path).join(' › ');
          return (
            <li key={`${path}:${message}`}>
              {path && fields.has(path) ? (
                <button type="button" onClick={() => onOpen(path)}>
                  <strong>{place}</strong>
                  <span>{message}</span>
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              ) : (
                <div>
                  {place && <strong>{place}</strong>}
                  <span>{message}</span>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
