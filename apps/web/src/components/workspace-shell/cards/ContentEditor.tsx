import { ArrowUpRight, Check, PencilLine } from 'lucide-react';
import { useId } from 'react';
import type { ContentSnapshot } from '@/domain/workspace-shell/content';
import { useShellCopy } from '../copy';
import { ToolCard } from '../ToolCard';
import { LocalChangeHeading } from './LocalChangeHeading';
import styles from './LocalChanges.module.css';
import { useLocalChangeFeedback } from './useLocalChangeFeedback';

interface EditField {
  key: string;
  input: string;
  error?: string;
  changed: boolean;
  onInput: (value: string) => void;
}

interface ContentEditorProps {
  work: ContentSnapshot;
  saved: ContentSnapshot;
  revision: number;
  fields: EditField[];
  applied: boolean;
  onApply: () => void;
  onBrowse: () => void;
  onCompare?: () => void;
  onChoose?: () => void;
}

export function ContentEditor({
  work,
  saved,
  revision,
  fields,
  applied,
  onApply,
  onBrowse,
  onCompare,
  onChoose,
}: ContentEditorProps) {
  const copy = useShellCopy();
  const { reading, feedback, run } = useLocalChangeFeedback();
  const prefix = useId();
  const dirty = fields.some((field) => field.changed);
  const invalid = fields.some((field) => !!field.error);
  return (
    <ToolCard
      action={
        <button
          className={styles.primary}
          type="button"
          disabled={!dirty || invalid}
          onClick={() => run(onApply)}
        >
          {copy.applyToCopy}
        </button>
      }
    >
      <div className={styles.reading} ref={reading}>
        <div>
          <LocalChangeHeading icon={PencilLine} title={copy.editContent} work={work}>
            {work.version.kind === 'local' ? copy.dirtyCopy(work.version.id) : copy.matchesDraft} ·{' '}
            {copy.revision} {revision}
          </LocalChangeHeading>
          {fields.map(({ key, error, changed, input, onInput }) => {
            const { label, unit } = work.fields[key];
            const id = prefix + key;
            return (
              <div className={styles.row} key={key}>
                <div>
                  <label htmlFor={id}>{label}</label>
                  <p id={id + '-basis'}>
                    {copy.workingCopy} {String(work.data[key])} · {copy.draft}{' '}
                    {String(saved.data[key])}
                  </p>
                </div>
                <div className={styles.control}>
                  <input
                    id={id}
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={input}
                    onChange={(event) => onInput(event.target.value)}
                    aria-invalid={!!error}
                    data-modified={changed}
                    aria-describedby={
                      id + '-basis ' + id + '-unit' + (error ? ' ' + id + '-error' : '')
                    }
                  />
                  <span id={id + '-unit'}>{unit}</span>
                </div>
                {error && (
                  <p className={styles.error} id={id + '-error'}>
                    {error}
                  </p>
                )}
              </div>
            );
          })}
          <output ref={feedback} tabIndex={-1} className={styles.status}>
            {dirty ? (
              invalid ? (
                copy.fixInput
              ) : (
                copy.unapplied
              )
            ) : applied ? (
              <>
                <Check size={16} />
                {copy.appliedCopy(revision)}
              </>
            ) : (
              copy.applyHint
            )}
          </output>
          <div className={styles.links}>
            <button type="button" onClick={onBrowse}>
              {copy.viewCopy}
              <ArrowUpRight size={14} />
            </button>
            {onChoose && !dirty && (
              <button type="button" onClick={onChoose}>
                {copy.chooseSave}
                <ArrowUpRight size={14} />
              </button>
            )}
            {onCompare && (
              <button type="button" onClick={onCompare}>
                {copy.viewLocal}
                <ArrowUpRight size={14} />
              </button>
            )}
          </div>
        </div>
      </div>
    </ToolCard>
  );
}
