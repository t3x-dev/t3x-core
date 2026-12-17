import { ArrowRight, ArrowUpRight, Check, Save } from 'lucide-react';
import { useId, useState } from 'react';
import type { FieldChange } from '@/domain/workspace-shell/changeComparison';
import type { ContentSnapshot } from '@/domain/workspace-shell/content';
import { useShellCopy } from '../copy';
import { ToolCard } from '../ToolCard';
import { LocalChangeHeading } from './LocalChangeHeading';
import styles from './LocalChanges.module.css';
import { useLocalChangeFeedback } from './useLocalChangeFeedback';

interface SaveChangesProps {
  work: ContentSnapshot;
  revision: number;
  basis: string;
  changes: readonly FieldChange[];
  unapplied: boolean;
  result?: { fields: string[]; onDelta: () => void; onReceipt: () => void };
  onSave: (keys: string[]) => void;
  onBrowse: () => void;
  onEdit: () => void;
  onReview: () => void;
}

export function SaveChanges({
  work,
  revision,
  basis,
  changes,
  unapplied,
  result,
  onSave,
  onBrowse,
  onEdit,
  onReview,
}: SaveChangesProps) {
  const copy = useShellCopy();
  const { reading, feedback, run } = useLocalChangeFeedback();
  const prefix = useId();
  const [selection, setSelection] = useState({ basis, keys: [] as string[] });
  const selected = selection.basis === basis ? selection.keys : [];
  const stale = selection.keys.length > 0 && selection.basis !== basis;
  const all = changes.length === selected.length;
  function select(keys: string[]) {
    setSelection({ basis, keys });
  }
  function save() {
    if (!selected.length) return;
    run(() => onSave(selected));
    select([]);
  }
  return (
    <ToolCard
      action={
        changes.length > 0 && (
          <div className={styles.actions}>
            <span aria-live="polite">{copy.selectedFields(selected.length, changes.length)}</span>
            <button
              type="button"
              className={styles.primary}
              disabled={!selected.length}
              onClick={save}
            >
              {copy.saveSelected}
            </button>
          </div>
        )
      }
    >
      <div ref={reading} className={styles.reading}>
        <div>
          <LocalChangeHeading icon={Save} title={copy.saveChanges} work={work}>
            {copy.sampleDraft} · {copy.revision} {revision}
          </LocalChangeHeading>
          {result && (
            <div className={styles.receipt}>
              <output ref={feedback} tabIndex={-1}>
                <Check size={17} />
                <span>
                  {result.fields.length === 1
                    ? copy.savedField(result.fields[0])
                    : copy.savedFields(result.fields.length)}
                </span>
              </output>
              {result.fields.length > 1 && <p>{result.fields.join(copy.joiner)}</p>}
              <p>{changes.length ? copy.remainingChanges(changes.length) : copy.matchesDraft}</p>
              <div className={styles.links}>
                <button type="button" onClick={result.onDelta}>
                  {copy.stepDiff}
                  <ArrowUpRight size={14} />
                </button>
                <button type="button" onClick={result.onReceipt}>
                  {copy.receipt}
                  <ArrowUpRight size={14} />
                </button>
                <button type="button" onClick={onBrowse}>
                  {copy.viewDraft}
                  <ArrowUpRight size={14} />
                </button>
                <button type="button" onClick={onReview}>
                  {copy.review}
                  <ArrowUpRight size={14} />
                </button>
              </div>
            </div>
          )}
          {unapplied && <p className={styles.warning}>{copy.editsExcluded}</p>}
          {stale && changes.length > 0 && <p className={styles.warning}>{copy.selectionChanged}</p>}
          {changes.length > 0 ? (
            <fieldset className={styles.choices} aria-label={copy.localChanges}>
              <div className={styles.caption}>
                <h3>
                  {copy.localChanges}
                  {work.version.kind === 'local' ? ' · ' + work.version.id : ''}
                </h3>
                <button
                  type="button"
                  onClick={() => select(all ? [] : changes.map((item) => item.key))}
                >
                  {all ? copy.deselectAll : copy.selectAll}
                </button>
              </div>
              {changes.map(({ key, label, unit, before, after }) => {
                const checked = selected.includes(key);
                return (
                  <label key={key} className={styles.choice} data-selected={checked}>
                    <input
                      type="checkbox"
                      checked={checked}
                      aria-label={label}
                      aria-describedby={prefix + key}
                      onChange={(event) =>
                        select(
                          event.target.checked
                            ? [...selected, key]
                            : selected.filter((id) => id !== key)
                        )
                      }
                    />
                    <span>{label}</span>
                    <span id={prefix + key} className={styles.values}>
                      <span>
                        <span className="sr-only">{copy.draft}</span>
                        {String(before)} {unit}
                      </span>
                      <ArrowRight size={15} aria-label={copy.changeTo} />
                      <strong>
                        <span className="sr-only">{copy.workingCopy}</span>
                        {String(after)} {unit}
                      </strong>
                    </span>
                  </label>
                );
              })}
              <p>{copy.selectionHint}</p>
            </fieldset>
          ) : (
            !result && <output className={styles.status}>{copy.nothingToSave}</output>
          )}
          <div className={styles.links}>
            <button type="button" onClick={onEdit}>
              {copy.backToEdit}
              <ArrowUpRight size={14} />
            </button>
            {!result && (
              <button type="button" onClick={onBrowse}>
                {copy.viewDraft}
                <ArrowUpRight size={14} />
              </button>
            )}
          </div>
        </div>
      </div>
    </ToolCard>
  );
}
