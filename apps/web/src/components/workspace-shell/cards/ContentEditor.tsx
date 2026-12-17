import { ArrowUpRight, Check, PencilLine } from 'lucide-react';
import { useId } from 'react';
import type { ContentSnapshot } from '@/domain/workspace-shell/content';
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
          应用到工作副本
        </button>
      }
    >
      <div className={styles.reading} ref={reading}>
        <div>
          <LocalChangeHeading icon={PencilLine} title="编辑内容" work={work}>
            {work.version.kind === 'local'
              ? '工作副本 ' + work.version.id + ' · 有未保存修改'
              : '工作副本与草稿一致'}{' '}
            · 工作区修订 {revision}
          </LocalChangeHeading>
          {fields.map(({ key, error, changed, input, onInput }) => {
            const { label, unit } = work.fields[key];
            const id = prefix + key;
            return (
              <div className={styles.row} key={key}>
                <div>
                  <label htmlFor={id}>{label}</label>
                  <p id={id + '-basis'}>
                    工作副本 {String(work.data[key])} · 草稿 {String(saved.data[key])}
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
                '请先修正标出的输入。'
              ) : (
                '输入尚未应用，工作副本和草稿保持原值。'
              )
            ) : applied ? (
              <>
                <Check size={16} />
                已应用到工作副本，草稿仍为修订 {revision}。
              </>
            ) : (
              '应用后可从本地修改中单独选择要保存的字段。'
            )}
          </output>
          <div className={styles.links}>
            <button type="button" onClick={onBrowse}>
              查看工作副本
              <ArrowUpRight size={14} />
            </button>
            {onChoose && !dirty && (
              <button type="button" onClick={onChoose}>
                选择保存
                <ArrowUpRight size={14} />
              </button>
            )}
            {onCompare && (
              <button type="button" onClick={onCompare}>
                查看本地差异
                <ArrowUpRight size={14} />
              </button>
            )}
          </div>
        </div>
      </div>
    </ToolCard>
  );
}
