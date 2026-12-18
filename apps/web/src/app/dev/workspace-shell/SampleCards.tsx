import { ArrowLeft, Check, Eye, ListChecks } from 'lucide-react';
import { useState } from 'react';
import { ToolCard } from '@/components/workspace-shell/ToolCard';
import { useReadingPosition } from '@/components/workspace-shell/useReadingPosition';
import { type Example, examples } from './examples';
import styles from './SampleCards.module.css';

export function SampleList() {
  const [selected, setSelected] = useState('offline');
  const scroll = useReadingPosition();
  return (
    <ToolCard>
      <div className={styles.listHeading}>
        <ListChecks size={21} data-tone="teal" />
        <h2>功能清单</h2>
        <span>{examples.length} 项</span>
      </div>
      <div className={styles.reading} ref={scroll}>
        <ul className={styles.list}>
          {examples.map(({ id, icon: Icon, tone, label, summary }) => (
            <li key={id}>
              <button type="button" aria-pressed={selected === id} onClick={() => setSelected(id)}>
                <span className={styles.icon} data-tone={tone}>
                  <Icon size={18} />
                </span>
                <span>
                  <strong>{label}</strong>
                  <span>{summary}</span>
                </span>
                {selected === id && <Check size={17} />}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </ToolCard>
  );
}

const fields = [
  { name: '目标用户', hint: '谁会使用这个功能？', rows: 1 },
  { name: '使用场景', hint: '用户在什么情况下需要它？', rows: 2 },
  { name: '预期行为', hint: '描述用户的操作和期望看到的结果', rows: 3 },
  { name: '限制条件', hint: '有哪些情况暂时不支持？', rows: 2 },
  { name: '验收方式', hint: '如何确认功能符合预期？', rows: 2 },
  { name: '负责人', hint: '输入姓名', rows: 1 },
  { name: '补充说明', hint: '其他需要记录的信息', rows: 2 },
];

export function SampleForm({
  example,
  onDirtyChange,
}: {
  example: Example;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState(false);
  const scroll = useReadingPosition();

  return (
    <ToolCard
      action={
        <button type="button" className={styles.primary} onClick={() => setPreview(!preview)}>
          {preview ? (
            <>
              <ArrowLeft size={16} />
              返回编辑
            </>
          ) : (
            <>
              <Eye size={16} />
              预览输入
            </>
          )}
        </button>
      }
    >
      <div className={styles.heading}>
        <span className={styles.icon} data-tone={example.tone}>
          <example.icon size={21} />
        </span>
        <div>
          <h2>{example.label}</h2>
          <p>{example.summary}</p>
        </div>
      </div>
      <div className={styles.reading} ref={scroll} hidden={preview}>
        <div className={styles.fields}>
          {fields.map(({ name, rows, hint }) => (
            <label key={name}>
              {name}
              <textarea
                rows={rows}
                placeholder={hint}
                value={values[name] ?? ''}
                onChange={(event) => {
                  const updated = { ...values, [name]: event.target.value };
                  setValues(updated);
                  onDirtyChange(Object.values(updated).some(Boolean));
                }}
              />
            </label>
          ))}
        </div>
      </div>
      {preview && (
        <section className={styles.reading} aria-label="输入预览">
          <dl className={styles.summary}>
            {fields.map(({ name }) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{values[name]?.trim() ? values[name] : <span>未填写</span>}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </ToolCard>
  );
}
