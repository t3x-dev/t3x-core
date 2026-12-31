'use client';

import { Copy, Link2 } from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';
import { JsonBlock } from '@/components/shared/JsonView';
import type { Drafted } from '@/domain/workspaces/draftNodes';
import { useClipboard } from '@/hooks/shared/useClipboard';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { DraftChange } from './EditValue';
import { type PlaceAction, PlaceButtons } from './PlaceFile';
import styles from './StateInspection.module.css';
import { StateValueReader } from './StateValueReader';

function FieldValue({ value, copy = true }: { value: unknown; copy?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const { value: raw, select: setRaw } = useViewPreference({
    key: 't3x.state.field-raw',
    options: [false, true],
    defaultValue: false,
  });
  const composite = value !== null && typeof value === 'object';
  const long = typeof value === 'string' && (value.length > 320 || value.split('\n', 7).length > 6);
  return (
    <div className={styles.fieldValue}>
      {composite ? (
        <button type="button" aria-pressed={raw} onClick={() => setRaw(!raw)}>
          {raw ? 'Fields' : 'JSON'}
        </button>
      ) : null}
      {raw ? (
        <JsonBlock value={value} copy={copy} />
      ) : long && !expanded ? (
        <span>
          {Array.from(value.slice(0, 480))
            .slice(0, 240)
            .join('')
            .split('\n')
            .slice(0, 5)
            .join('\n')}
          …
        </span>
      ) : (
        <StateValueReader value={value} compact />
      )}
      {long ? (
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Show less' : 'Show full text'}
        </button>
      ) : null}
    </div>
  );
}

export function StateFieldDetails({
  name,
  path,
  permanentHref,
  current,
  drafted,
  reviewHref,
  places = [],
  onPlace,
  children,
}: {
  name: string;
  path: string;
  /** An address that keeps opening this entry after it moves. */
  permanentHref?: string;
  current: unknown;
  /** What this person's draft holds here, when that is something else. */
  drafted?: Drafted;
  reviewHref?: string;
  /** What can be done with the place of this value. */
  places?: readonly PlaceAction[];
  onPlace?: (action: PlaceAction) => void;
  /** The story of the value. */
  children?: ReactNode;
}) {
  const { copy } = useClipboard();
  const [notice, setNotice] = useState('');
  const copySequence = useRef(0);
  const copyText = async (text: string, copied: string, failed: string) => {
    const sequence = ++copySequence.current;
    setNotice('');
    const success = await copy(text);
    if (sequence === copySequence.current) setNotice(success ? copied : failed);
  };
  const short = (typeof current !== 'string' || current.length <= 40) && !isObject(current);
  return (
    <div className={styles.fieldDetails}>
      <h3>{name}</h3>
      {drafted?.added ? null : (
        <section
          aria-label="Value at this Commit"
          className={styles.valueNow}
          data-short={short || undefined}
        >
          <FieldValue value={current} copy={false} />
        </section>
      )}
      {onPlace ? (
        <PlaceButtons
          places={drafted && drafted.after === undefined ? ['restore'] : places}
          onPlace={onPlace}
        />
      ) : null}
      {drafted ? (
        <div className={styles.big}>
          <DraftChange
            before={current}
            after={drafted.after}
            moved={drafted.moved}
            added={drafted.added}
            reviewHref={reviewHref}
          />
        </div>
      ) : null}
      {children}
      <details className={styles.address}>
        <summary>Address and copy</summary>
        <div className={styles.crumb}>
          <span>{path}</span>
          <button
            type="button"
            onClick={() =>
              copyText(path, 'Field path copied.', 'Could not copy. Select the path to copy it.')
            }
            aria-label="Copy field path"
          >
            <Copy aria-hidden="true" />
          </button>
        </div>
        {permanentHref ? (
          <button
            type="button"
            className={styles.copyValue}
            onClick={() =>
              copyText(
                new URL(permanentHref, window.location.origin).href,
                'Link copied. It keeps working if this moves.',
                'Could not copy the link.'
              )
            }
          >
            <Link2 aria-hidden="true" /> Copy permanent link
          </button>
        ) : null}
        {drafted?.added ? null : (
          <button
            type="button"
            className={styles.copyValue}
            onClick={() =>
              copyText(
                JSON.stringify(current, null, 2),
                'Field value copied as JSON.',
                'Could not copy the value.'
              )
            }
            aria-label="Copy field value as JSON"
          >
            <Copy aria-hidden="true" /> Copy JSON
          </button>
        )}
      </details>
      {notice ? <output>{notice}</output> : null}
    </div>
  );
}

const isObject = (value: unknown) => value !== null && typeof value === 'object';
