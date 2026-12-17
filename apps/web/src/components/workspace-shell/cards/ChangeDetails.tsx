import { ArrowRight, ArrowUpRight, ChevronDown, Diff } from 'lucide-react';
import { useState } from 'react';
import type {
  ChangeComparison,
  FieldChange,
  FieldValue,
} from '@/domain/workspace-shell/changeComparison';
import { ToolCard } from '../ToolCard';
import { useReadingPosition } from '../useReadingPosition';
import styles from './ChangeDetails.module.css';

interface ChangeDetailsProps {
  comparison: ChangeComparison;
  historicalLocal?: boolean;
  newer?: { label: string; open: () => void };
  related?: { note?: string; links: { label: string; open: () => void }[] };
}

function versionName(comparison: ChangeComparison, side: 'from' | 'to', historicalLocal = false) {
  const version = comparison[side];
  switch (version.kind) {
    case 'commit':
      return comparison.to.kind === 'commit' ? `提交 ${version.id}` : `基线提交 ${version.id}`;
    case 'draft':
      return `已保存草稿 · 工作区修订 ${version.revision}`;
    case 'local':
      return historicalLocal
        ? `打开时的本地副本 ${version.id}`
        : `本地副本 ${version.id}（未保存）`;
  }
}

function VersionHeading({ comparison, historicalLocal }: ChangeDetailsProps) {
  const [expanded, setExpanded] = useState(false);
  const { name, path, project, workspace, branch, objectId, result } = comparison;
  const from = versionName(comparison, 'from');
  const to = versionName(comparison, 'to', historicalLocal);
  return (
    <header className={styles.heading}>
      <div className={styles.title}>
        <Diff size={22} data-tone="teal" aria-hidden="true" />
        <h2>{name}</h2>
        <code>{path}</code>
        {result.status === 'ready' && <span>{result.changes.length} 个字段</span>}
      </div>
      <div className={styles.range}>
        <span>{from}</span>
        <span>
          <ArrowRight size={17} aria-label="到" />
          {to}
        </span>
      </div>
      <button
        type="button"
        className={styles.versions}
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        版本详情 <ChevronDown size={16} />
      </button>
      {expanded && (
        <dl>
          <dt>项目</dt>
          <dd>{project}</dd>
          <dt>分支</dt>
          <dd>
            <code>{branch}</code>
          </dd>
          <dt>工作区</dt>
          <dd>{workspace}</dd>
          <dt>对象标识</dt>
          <dd>
            <code>{objectId}</code>
          </dd>
          <dt>对象路径</dt>
          <dd>
            <code>{path}</code>
          </dd>
          <dt>比较起点</dt>
          <dd>{from}</dd>
          <dt>比较终点</dt>
          <dd>{to}</dd>
        </dl>
      )}
    </header>
  );
}

function formatValue(value: FieldValue | undefined, unit?: string) {
  if (value === undefined) return '无此字段';
  if (value === null) return '空值 (null)';
  if (value === '') return '空字符串';
  if (typeof value === 'string') return JSON.stringify(value);
  return typeof value === 'number' && unit ? `${value} ${unit}` : String(value);
}

const marks = {
  added: { symbol: '+', label: '新增' },
  removed: { symbol: '−', label: '删除' },
  modified: { symbol: '∼', label: '修改' },
};

function ChangeRow({ field, path }: { field: FieldChange; path: string }) {
  const { before, after, label, unit } = field;
  const kind = before === undefined ? 'added' : after === undefined ? 'removed' : 'modified';
  const { symbol, label: action } = marks[kind];
  return (
    <details className={styles.row}>
      <summary className={styles.columns}>
        <span className={styles.field}>
          <span>
            {label}
            <ChevronDown size={14} />
          </span>
          <code>{field.key}</code>
        </span>
        <span data-kind={kind}>
          <span aria-hidden="true">{symbol}</span>
          {action}
        </span>
        <span className={styles.before}>
          <span className="sr-only">变更前</span>
          {formatValue(before, unit)}
        </span>
        <ArrowRight size={16} aria-hidden="true" />
        <span className={styles.after} data-absent={after === undefined}>
          <span className="sr-only">变更后</span>
          {formatValue(after, unit)}
        </span>
      </summary>
      <dl>
        <dt>完整路径</dt>
        <dd>
          <code>
            {path}.{field.key}
          </code>
        </dd>
        <dt>变更前</dt>
        <dd>
          <code>{JSON.stringify(before) ?? '无此字段'}</code>
        </dd>
        <dt>变更后</dt>
        <dd>
          <code>{JSON.stringify(after) ?? '无此字段'}</code>
        </dd>
      </dl>
    </details>
  );
}

export function ChangeFields({ changes, path }: { changes: readonly FieldChange[]; path: string }) {
  return (
    <>
      <div className={`${styles.columns} ${styles.labels}`} aria-hidden="true">
        <span>字段</span>
        <span>类型</span>
        <span>变更前</span>
        <span>变更后</span>
      </div>
      {changes.map((field) => (
        <ChangeRow key={field.key} field={field} path={path} />
      ))}
    </>
  );
}

export function ChangeDetails({ comparison, historicalLocal, newer, related }: ChangeDetailsProps) {
  const reading = useReadingPosition();
  const { result, path } = comparison;
  return (
    <ToolCard>
      <div className={styles.reading} ref={reading}>
        <div>
          <VersionHeading comparison={comparison} historicalLocal={historicalLocal} />
          {newer && (
            <div className={styles.notice} aria-live="polite">
              有更新的草稿
              <button type="button" onClick={newer.open}>
                {newer.label}
                <ArrowUpRight size={15} />
              </button>
            </div>
          )}
          {result.status === 'loading' && <output>正在读取比较内容…</output>}
          {result.status === 'unavailable' && (
            <output>
              无法读取{versionName(comparison, result.missing, historicalLocal)}，暂时无法比较。
            </output>
          )}
          {result.status === 'ready' && result.changes.length === 0 && (
            <output>这两个版本之间没有字段变化。</output>
          )}
          {result.status === 'ready' && result.changes.length > 0 && (
            <ChangeFields changes={result.changes} path={path} />
          )}
          {related && (
            <div className={styles.related}>
              {related.note}
              {related.links.map((link) => (
                <button type="button" key={link.label} onClick={link.open}>
                  {link.label}
                  <ArrowUpRight size={15} />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </ToolCard>
  );
}
