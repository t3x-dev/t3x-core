'use client';

import { ArrowLeft, Check, ChevronRight, Copy, FileText, ListTree } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { JsonCodeView } from '@/components/shared/JsonView';
import { fieldText, type PublicField, type publicDocument } from '@/domain/project/publicFields';
import { stateValueType } from '@/domain/project/stateFieldTable';
import { useClipboard } from '@/hooks/shared/useClipboard';
import styles from './PublicFieldReader.module.css';
import { StateValueReader } from './StateValueReader';

type Article = NonNullable<ReturnType<typeof publicDocument>>;
type Select = (field: PublicField) => void;

function CopyValue({
  value,
  label,
  showLabel = false,
}: {
  value: unknown;
  label: string;
  showLabel?: boolean;
}) {
  const { copy } = useClipboard();
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const latest = useRef(0);
  useEffect(() => {
    if (status !== 'copied') return;
    const timer = window.setTimeout(() => setStatus('idle'), 2000);
    return () => window.clearTimeout(timer);
  }, [status]);
  return (
    <>
      <button
        type="button"
        className={styles.action}
        aria-label={label}
        title={label}
        onClick={async () => {
          const request = ++latest.current;
          const ok = await copy(fieldText(value));
          if (request === latest.current) setStatus(ok ? 'copied' : 'failed');
        }}
      >
        {status === 'copied' ? <Check aria-hidden /> : <Copy aria-hidden />}
        {showLabel && (status === 'copied' ? 'Copied' : label)}
        <output className="sr-only">{status === 'copied' ? 'Copied' : ''}</output>
      </button>
      {status === 'failed' && <span role="alert">Copy failed. Select the text to copy it.</span>}
    </>
  );
}

function FieldActions({ field, inspect }: { field: PublicField; inspect: Select }) {
  return (
    <div className={styles.actions}>
      <CopyValue value={field.value} label={`Copy ${field.path}`} />
      <button
        className={styles.action}
        type="button"
        onClick={() => inspect(field)}
        title="Show in structure"
        aria-label={`Show ${field.path} in structure`}
      >
        <ListTree aria-hidden />
      </button>
    </div>
  );
}

export function highlighted(value: string, term?: string) {
  if (!term) return value;
  const start = value.toLowerCase().indexOf(term.toLowerCase());
  if (start < 0) return value;
  const end = start + term.length;
  return (
    <>
      {value.slice(0, start)}
      <mark>{value.slice(start, end)}</mark>
      {value.slice(end)}
    </>
  );
}

function OriginalValue({ field, term }: { field: PublicField; term?: string }) {
  if (typeof field.value !== 'string') return <StateValueReader value={field.value} compact />;
  if (field.value === '') return <span className={styles.meta}>Empty text</span>;
  return <span className={styles.text}>{highlighted(field.value, term)}</span>;
}

export function DocumentContents({
  article,
  selected,
  jump,
}: {
  article: Article;
  selected?: PublicField;
  jump: Select;
}) {
  return (
    <nav aria-label="Contents" className={styles.contents}>
      <h2>Contents</h2>
      {article.chapters.map(({ heading, body }, index) => (
        <button
          key={heading.line}
          type="button"
          aria-current={selected === body || selected === heading ? 'location' : undefined}
          onClick={(event) => {
            const menu = event.currentTarget.closest('details');
            if (menu) menu.open = false;
            jump(body);
          }}
        >
          <span>{String(index + 1).padStart(2, '0')}</span>
          {heading.value}
        </button>
      ))}
    </nav>
  );
}

export function PublicArticle({
  article,
  inspect,
  selected,
  term,
}: {
  article: Article;
  inspect: Select;
  selected?: PublicField;
  term?: string;
}) {
  function paragraph(field: PublicField & { value: string }, Tag: 'h2' | 'h3' | 'p') {
    return (
      <div className={styles.paragraph} tabIndex={-1} data-field={field.line}>
        <Tag className={styles.text}>
          {highlighted(field.value, field === selected ? term : undefined)}
        </Tag>
        <FieldActions field={field} inspect={inspect} />
      </div>
    );
  }
  return (
    <article className={styles.article}>
      <header>
        {paragraph(article.title, 'h2')}
        {paragraph(article.summary, 'p')}
      </header>
      {article.chapters.map(({ heading, body }) => (
        <section key={heading.line}>
          {paragraph(heading, 'h3')}
          {paragraph(body, 'p')}
        </section>
      ))}
    </article>
  );
}

const FIRST = 8;

type FieldListProps = {
  fields: PublicField[];
  selected?: PublicField;
  tree: boolean;
  pick: Select;
  depth?: number;
  term?: string;
};

export function FieldList({ fields, selected, tree, pick, term, depth = 0 }: FieldListProps) {
  const [all, setAll] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    if (all)
      list.current?.children[FIRST]
        ?.querySelector<HTMLElement>(
          ':scope > details > summary, :scope > [data-field], :scope > button'
        )
        ?.focus();
  }, [all]);
  const showAll =
    all ||
    (selected &&
      fields[FIRST] &&
      selected.line >= fields[FIRST].line &&
      selected.line <= fields[fields.length - 1].end);
  const rows = showAll ? fields : fields.slice(0, FIRST);
  return (
    <ul ref={list} className={styles.fields} data-tree={tree || undefined}>
      {rows.map((field) => {
        const active = selected && selected.line >= field.line && selected.line <= field.end;
        return (
          <li key={field.line}>
            {!tree && field.children.length > 0 && (
              <div className={styles.groupCopy}>
                <CopyValue value={field.value} label={`Copy ${field.path} as JSON`} />
              </div>
            )}
            {field.children.length ? (
              <details open={!!active || depth < 1}>
                <summary>
                  <ChevronRight aria-hidden />
                  <span>{field.name}</span>
                  <span className={styles.meta}>
                    {Array.isArray(field.value) ? 'List' : 'Object'} · {field.children.length}
                  </span>
                </summary>
                <FieldList
                  fields={field.children}
                  tree={tree}
                  pick={pick}
                  depth={depth + 1}
                  term={term}
                  selected={active ? selected : undefined}
                />
              </details>
            ) : tree ? (
              <button
                type="button"
                className={styles.leaf}
                aria-pressed={!!active}
                title={field.path}
                onClick={() => pick(field)}
              >
                <FileText aria-hidden />
                {field.name}
              </button>
            ) : (
              <div data-field={field.line} tabIndex={-1} className={styles.row}>
                <span className={styles.key}>
                  {field.name}
                  <small>{stateValueType(field.value)}</small>
                </span>
                <OriginalValue field={field} term={active ? term : undefined} />
                <FieldActions field={field} inspect={pick} />
              </div>
            )}
          </li>
        );
      })}
      {rows.length < fields.length && (
        <li>
          <button className={styles.more} type="button" onClick={() => setAll(true)}>
            Show {fields.length - rows.length} more
          </button>
        </li>
      )}
    </ul>
  );
}

export function FieldDetail({
  field,
  back,
  term,
}: {
  field: PublicField;
  back: Select;
  term?: string;
}) {
  return (
    <section
      key={field.line}
      className={styles.detail}
      aria-label="Selected field"
      tabIndex={-1}
      data-field={field.line}
    >
      <code>{field.path}</code>
      <div className={styles.detailBar}>
        <h3>{field.name}</h3>
        <span className={styles.meta}>{stateValueType(field.value)}</span>
        <CopyValue value={field.value} label="Copy value" showLabel />
      </div>
      <OriginalValue field={field} term={term} />
      <button className={styles.more} type="button" onClick={() => back(field)}>
        <ArrowLeft aria-hidden /> Back to overview
      </button>
    </section>
  );
}

export function PublicCode({
  value,
  selected,
  term,
}: {
  value: object;
  selected?: PublicField;
  term?: string;
}) {
  const text = useMemo(() => JSON.stringify(value, null, 2), [value]);
  const lines = useMemo(() => text.split('\n'), [text]);
  return (
    <section className={styles.code} aria-label="Public fields JSON" tabIndex={-1}>
      <div className={styles.codeBar}>
        <strong>Public fields</strong>
        <span className={styles.meta}>JSON</span>
        <CopyValue value={text} label="Copy JSON" showLabel />
      </div>
      <JsonCodeView
        text={text}
        lines={lines}
        selectedLine={selected?.line}
        search={term?.toLowerCase()}
      />
    </section>
  );
}
