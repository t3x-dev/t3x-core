'use client';

import type { TransitionProtocolValue } from '@t3x-dev/api-client';
import { Copy, FolderInput, Link2, Pencil, Plus, Trash2, Undo2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { ChangeValue } from '@/components/changes/ChangeValue';
import { JsonBlock } from '@/components/shared/JsonView';
import { Button } from '@/components/ui/button';
import { stateValueType } from '@/domain/project/stateFieldTable';
import { composeValuesEqual } from '@/domain/workspaces/composeObjectChanges';
import type { Drafted } from '@/domain/workspaces/draftNodes';
import { useClipboard } from '@/hooks/shared/useClipboard';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { DraftChange } from './EditValue';
import type { PlaceAction } from './PlaceFile';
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

const placeButtons = {
  add: [Plus, 'Add field'],
  move: [FolderInput, 'Move or rename'],
  delete: [Trash2, 'Delete'],
  restore: [Undo2, 'Put it back'],
} as const;

export function StateFieldDetails({
  name,
  path,
  permanentHref,
  revision,
  current,
  previous,
  genesis,
  comparisonUnavailable,
  drafted,
  reviewHref,
  onEdit,
  places = [],
  onPlace,
}: {
  name: string;
  path: string;
  /** An address that keeps opening this entry after it moves. */
  permanentHref?: string;
  revision: string;
  current: unknown;
  previous: unknown;
  genesis: boolean;
  comparisonUnavailable: boolean;
  /** What this person's draft holds here, when that is something else. */
  drafted?: Drafted;
  reviewHref?: string;
  onEdit?: () => void;
  /** What can be done with the place of this value. */
  places?: readonly PlaceAction[];
  onPlace?: (action: PlaceAction) => void;
}) {
  const { copy } = useClipboard();
  const [notice, setNotice] = useState('');
  const copySequence = useRef(0);
  const copyField = async (part: 'value' | 'path') => {
    const sequence = ++copySequence.current;
    setNotice('');
    const success = await copy(part === 'value' ? JSON.stringify(current, null, 2) : path);
    if (sequence !== copySequence.current) return;
    if (part === 'value') {
      setNotice(success ? 'Field value copied as JSON.' : 'Could not copy the value.');
    } else {
      setNotice(success ? 'Field path copied.' : 'Could not copy. Select the path to copy it.');
    }
  };
  const copyLink = async () => {
    const sequence = ++copySequence.current;
    setNotice('');
    const success = await copy(new URL(permanentHref!, window.location.origin).href);
    if (sequence !== copySequence.current) return;
    setNotice(
      success ? 'Link copied. It keeps working if this moves.' : 'Could not copy the link.'
    );
  };
  const unchanged =
    !comparisonUnavailable &&
    composeValuesEqual(
      previous as TransitionProtocolValue | undefined,
      current as TransitionProtocolValue | undefined
    );
  return (
    <div className={styles.fieldDetails}>
      <div className={styles.fieldLine}>
        <h3>{name}</h3>
        {onEdit ? (
          <Button size="sm" onClick={onEdit}>
            <Pencil aria-hidden="true" />
            Edit
          </Button>
        ) : onPlace ? null : (
          <span>Commit {revision} · Read-only</span>
        )}
      </div>
      <div className={styles.crumb}>
        <span title={path}>{path}</span>
        <button type="button" onClick={() => copyField('path')} aria-label="Copy field path">
          <Copy aria-hidden="true" />
        </button>
      </div>
      {permanentHref ? (
        <button type="button" className={styles.copyValue} onClick={copyLink}>
          <Link2 aria-hidden="true" /> Copy permanent link
        </button>
      ) : null}
      {onPlace && places.length ? (
        <div className={styles.placeActions}>
          {drafted && drafted.after === undefined ? (
            <button type="button" className={styles.copyValue} onClick={() => onPlace('restore')}>
              <Undo2 aria-hidden="true" /> Put it back
            </button>
          ) : (
            places.map((action) => {
              const [Icon, label] = placeButtons[action];
              return (
                <button
                  key={action}
                  type="button"
                  className={styles.copyValue}
                  onClick={() => onPlace(action)}
                >
                  <Icon aria-hidden="true" /> {label}
                </button>
              );
            })
          )}
        </div>
      ) : null}
      {notice ? <output>{notice}</output> : null}
      {drafted?.added ? null : (
        <section aria-label="Value at this Commit" className={styles.big}>
          <div className={styles.fieldLine}>
            <h4>Value at this Commit</h4>
            <code>{stateValueType(current)}</code>
            <button
              type="button"
              className={styles.copyValue}
              onClick={() => copyField('value')}
              aria-label="Copy field value as JSON"
              title="Copy field value as JSON"
            >
              <Copy aria-hidden="true" /> Copy JSON
            </button>
          </div>
          <FieldValue value={current} copy={false} />
        </section>
      )}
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
      {drafted?.added ? null : (
        <section className={styles.big}>
          <h4>{genesis ? 'Genesis → Result' : 'Parent → Result'}</h4>
          {comparisonUnavailable ? (
            <p>Parent value unavailable.</p>
          ) : unchanged ? (
            <p>Matches Base · no change</p>
          ) : previous === undefined ? (
            <p>Added in this commit</p>
          ) : (
            <ChangeValue kind="edited" before={previous} after={current} />
          )}
        </section>
      )}
    </div>
  );
}
