import { dump } from 'js-yaml';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  FolderTree,
  Layers,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { ContentSnapshot, ContentValue } from '@/domain/workspace-shell/content';
import palette from '../palette.module.css';
import { ToolCard } from '../ToolCard';
import { useReadingPosition } from '../useReadingPosition';
import styles from './ContentBrowser.module.css';

interface Link {
  id: string;
  label: string;
}

interface ContentBrowserProps {
  snapshot: ContentSnapshot;
  current: Link;
  versions: Link[];
  compare?: Link;
  edit?: Link;
  newer?: Link;
  onOpen: (id: string) => void;
}

function VersionChoice({ snapshot, current, versions, onOpen }: ContentBrowserProps) {
  const opening = useRef(false);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={styles.version}
          aria-label={'切换内容版本，' + current.label}
        >
          {current.label}
          <ChevronDown size={15} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={5}
        collisionPadding={12}
        aria-label="内容版本"
        className={`${palette.scope} ${styles.options}`}
        onCloseAutoFocus={(event) => {
          // The shell focuses a newly opened tab. Escape stays with the trigger.
          if (opening.current) event.preventDefault();
          opening.current = false;
        }}
      >
        {versions.map(({ id, label }) => (
          <PopoverClose key={id} asChild>
            <button
              type="button"
              aria-current={id === current.id}
              onClick={() => {
                opening.current = id !== current.id;
                if (opening.current) onOpen(id);
              }}
            >
              {label}
              {id === current.id && <Check size={15} aria-label="正在查看" />}
            </button>
          </PopoverClose>
        ))}
        <dl>
          <dt>仓库</dt>
          <dd>{snapshot.project}</dd>
          <dt>分支</dt>
          <dd>{snapshot.branch}</dd>
          <dt>工作区</dt>
          <dd>{snapshot.workspace}</dd>
          <dt>对象</dt>
          <dd>{snapshot.objectId}</dd>
        </dl>
      </PopoverContent>
    </Popover>
  );
}

function displayValue(value: ContentValue, unit?: string): string {
  if (value === null) return '空值 (null)';
  if (value === '') return '空字符串';
  if (typeof value === 'boolean') return value ? '开启' : '关闭';
  if (typeof value === 'number' && unit) return `${value} ${unit}`;
  if (Array.isArray(value))
    return value.length ? value.map((child) => displayValue(child)).join('、') : '[]';
  if (typeof value === 'object')
    return (
      Object.entries(value)
        .map(([key, child]) => key + ' · ' + displayValue(child))
        .join('，') || '{}'
    );
  return String(value);
}

function TreeNode({
  name,
  value,
  root = false,
}: {
  name: string;
  value: ContentValue;
  root?: boolean;
}) {
  if (typeof value !== 'object' || value === null) {
    return (
      <li>
        <code>{name}</code>
        <code>{JSON.stringify(value)}</code>
      </li>
    );
  }
  const entries = Object.entries(value);
  const array = Array.isArray(value);
  return (
    <li>
      <details open={root}>
        <summary>
          <ChevronRight size={14} />
          <code>{name}</code>
          <span>{array ? `[${entries.length}]` : `{${entries.length}}`}</span>
        </summary>
        <ul>
          {entries.map(([key, child]) => (
            <TreeNode key={key} name={array ? `[${key}]` : key} value={child} />
          ))}
        </ul>
      </details>
    </li>
  );
}

const views = [
  { label: '阅读', icon: FileText },
  { label: '结构', icon: FolderTree },
  { label: 'YAML' },
] as const;

export function ContentBrowser(props: ContentBrowserProps) {
  const { snapshot, newer, compare, edit, onOpen } = props;
  const [view, setView] = useState<(typeof views)[number]['label']>('阅读');
  const reading = useReadingPosition();

  return (
    <ToolCard>
      <div className={styles.reading} ref={reading}>
        <div>
          <header>
            <div className={styles.title}>
              <Layers size={21} data-tone="blue" />
              <h2>{snapshot.name}</h2>
              <code>{snapshot.path}</code>
            </div>
            <div className={styles.versions}>
              <VersionChoice {...props} />
              {edit && (
                <button className={styles.link} type="button" onClick={() => onOpen(edit.id)}>
                  {edit.label}
                  <ArrowUpRight size={14} />
                </button>
              )}
              {newer && (
                <button className={styles.link} type="button" onClick={() => onOpen(newer.id)}>
                  {newer.label}
                  <ArrowUpRight size={14} />
                </button>
              )}
            </div>
          </header>
          <div className={styles.toolbar}>
            <fieldset aria-label="内容视图">
              {views.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  aria-pressed={view === item.label}
                  onClick={() => setView(item.label)}
                >
                  {'icon' in item && <item.icon size={14} />}
                  {item.label}
                </button>
              ))}
            </fieldset>
            {compare && (
              <button type="button" className={styles.link} onClick={() => onOpen(compare.id)}>
                {compare.label}
                <ArrowUpRight size={15} />
              </button>
            )}
          </div>
          {view === '阅读' &&
            Object.entries(snapshot.data).map(([key, value]) => {
              const meta = snapshot.fields[key];
              return (
                <dl key={key} className={styles.row}>
                  <dt>{meta?.label ?? key}</dt>
                  <dd data-muted={value === null || value === ''}>
                    {displayValue(value, meta?.unit)}
                  </dd>
                </dl>
              );
            })}
          <ul hidden={view !== '结构'} className={styles.tree}>
            <TreeNode name={snapshot.path} value={snapshot.data} root />
          </ul>
          {view === 'YAML' && <pre>{dump(snapshot.data, { lineWidth: -1, noRefs: true })}</pre>}
        </div>
      </div>
    </ToolCard>
  );
}
