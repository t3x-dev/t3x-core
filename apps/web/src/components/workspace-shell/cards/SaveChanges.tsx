import { ArrowRight, ArrowUpRight, Check, Save } from 'lucide-react';
import { useId, useState } from 'react';
import type { FieldChange } from '@/domain/workspace-shell/changeComparison';
import type { ContentSnapshot } from '@/domain/workspace-shell/content';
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
            <span aria-live="polite">
              已选 {selected.length} / {changes.length}
            </span>
            <button
              type="button"
              className={styles.primary}
              disabled={!selected.length}
              onClick={save}
            >
              保存选中项
            </button>
          </div>
        )
      }
    >
      <div ref={reading} className={styles.reading}>
        <div>
          <LocalChangeHeading icon={Save} title="保存修改" work={work}>
            模拟草稿 · 工作区修订 {revision}
          </LocalChangeHeading>
          {result && (
            <div className={styles.receipt}>
              <output ref={feedback} tabIndex={-1}>
                <Check size={17} />
                <span>
                  {result.fields.length === 1
                    ? '已保存 · ' + result.fields[0]
                    : '已保存 ' + result.fields.length + ' 个字段'}
                </span>
              </output>
              {result.fields.length > 1 && <p>{result.fields.join('、')}</p>}
              <p>
                {changes.length ? '剩余 ' + changes.length + ' 项未保存。' : '工作副本与草稿一致。'}
              </p>
              <div className={styles.links}>
                <button type="button" onClick={result.onDelta}>
                  本次差异
                  <ArrowUpRight size={14} />
                </button>
                <button type="button" onClick={result.onReceipt}>
                  保存回执
                  <ArrowUpRight size={14} />
                </button>
                <button type="button" onClick={onBrowse}>
                  查看草稿
                  <ArrowUpRight size={14} />
                </button>
                <button type="button" onClick={onReview}>
                  审阅与提交
                  <ArrowUpRight size={14} />
                </button>
              </div>
            </div>
          )}
          {unapplied && <p className={styles.warning}>未应用的输入仍留在编辑卡，本次不会保存。</p>}
          {stale && changes.length > 0 && (
            <p className={styles.warning}>工作副本已更新，请重新选择要保存的字段。</p>
          )}
          {changes.length > 0 ? (
            <fieldset className={styles.choices} aria-label="本地修改">
              <div className={styles.caption}>
                <h3>本地修改{work.version.kind === 'local' ? ' · ' + work.version.id : ''}</h3>
                <button
                  type="button"
                  onClick={() => select(all ? [] : changes.map((item) => item.key))}
                >
                  {all ? '取消全选' : '全选'}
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
                        <span className="sr-only">草稿</span>
                        {String(before)} {unit}
                      </span>
                      <ArrowRight size={15} aria-label="改为" />
                      <strong>
                        <span className="sr-only">工作副本</span>
                        {String(after)} {unit}
                      </strong>
                    </span>
                  </label>
                );
              })}
              <p>勾选要保存的字段，未选项留在工作副本。</p>
            </fieldset>
          ) : (
            !result && <output className={styles.status}>当前没有可保存的本地修改。</output>
          )}
          <div className={styles.links}>
            <button type="button" onClick={onEdit}>
              返回编辑
              <ArrowUpRight size={14} />
            </button>
            {!result && (
              <button type="button" onClick={onBrowse}>
                查看草稿
                <ArrowUpRight size={14} />
              </button>
            )}
          </div>
        </div>
      </div>
    </ToolCard>
  );
}
