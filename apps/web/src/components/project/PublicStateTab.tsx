'use client';

import type { PublicRepository } from '@t3x-dev/api-client';
import { BookOpen, Braces, ListTree, Search, X } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PublicProjectWorks } from '@/components/explore/PublicProjectWorks';
import {
  fieldText,
  findPublicFields,
  type PublicField,
  publicDocument,
  publicFields,
} from '@/domain/project/publicFields';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import type { ApiCommit } from '@/types/api';
import {
  DocumentContents,
  FieldDetail,
  FieldList,
  highlighted,
  PublicArticle,
  PublicCode,
} from './PublicFieldReader';
import styles from './PublicFieldReader.module.css';
import { StateOverviewView } from './StateOverviewView';

function revealParents(target: HTMLElement) {
  for (
    let parent = target.closest('details');
    parent;
    parent = parent.parentElement?.closest('details') ?? null
  )
    parent.open = true;
}

function FieldSearch({
  fields,
  headings,
  jump,
}: {
  fields: PublicField[];
  headings: Map<PublicField, string>;
  jump: (field: PublicField, term: string) => void;
}) {
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const matches = useMemo(() => findPublicFields(fields, query), [fields, query]);
  const [limit, setLimit] = useState(8);
  function choose(field: PublicField) {
    jump(field, query.trim());
    setQuery('');
  }
  function clear() {
    setQuery('');
    input.current?.focus();
  }
  return (
    <search
      className={styles.search}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setQuery('');
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (matches[0]) choose(matches[0]);
        }}
      >
        <Search aria-hidden />
        <input
          ref={input}
          type="search"
          aria-label="Find public fields"
          placeholder="Find a field, path or value"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setLimit(8);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && query) {
              event.preventDefault();
              event.stopPropagation();
              clear();
            }
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && matches[0]) {
              event.preventDefault();
              choose(matches[0]);
            }
          }}
        />
        {query && (
          <button className={styles.action} type="button" aria-label="Clear search" onClick={clear}>
            <X aria-hidden />
          </button>
        )}
      </form>
      {query.trim() && (
        <div className={styles.results}>
          <output>
            {matches.length === 0
              ? 'No matching fields'
              : `${matches.length} matching field${matches.length === 1 ? '' : 's'}`}
          </output>
          {matches.slice(0, limit).map((field) => {
            const value = fieldText(field.value);
            const start = value.toLowerCase().indexOf(query.trim().toLowerCase());
            return (
              <button type="button" key={field.line} onClick={() => choose(field)}>
                <strong>{headings.get(field) ?? field.name}</strong>
                <span>
                  {start > 24 ? '…' : ''}
                  {highlighted(
                    value.slice(
                      Math.max(0, start - 24),
                      start < 0 ? 80 : start + query.trim().length + 48
                    ),
                    query.trim()
                  )}
                  {value.length > (start < 0 ? 80 : start + query.trim().length + 48) ? '…' : ''}
                </span>
                <code>{field.path}</code>
              </button>
            );
          })}
          {matches.length > limit && (
            <button type="button" className={styles.more} onClick={() => setLimit(limit + 24)}>
              Show more matches
            </button>
          )}
        </div>
      )}
    </search>
  );
}

export function PublicStateTab({
  data,
  preview = false,
}: {
  data: PublicRepository;
  preview?: boolean;
}) {
  const { project, readme, values } = data;
  const head = values?.commits[0];
  const model = useMemo(
    () => (values?.content ? publicFields(values.content) : null),
    [values?.content]
  );
  const article = useMemo(
    () => (model && values ? publicDocument(model.roots, values.schema) : null),
    [model, values]
  );
  const headings = useMemo(() => {
    const names = new Map<PublicField, string>();
    for (const { heading, body } of article?.chapters ?? []) {
      names.set(body, heading.value);
      names.set(heading, heading.value);
    }
    return names;
  }, [article]);
  const view = useViewPreference({
    key: 't3x.public.state',
    options: ['overview', 'structure'],
    defaultValue: 'overview',
    initialValue: preview ? 'overview' : undefined,
  });
  const format = useViewPreference({
    key: 't3x.public.structure',
    options: ['tree', 'code'],
    defaultValue: 'tree',
    initialValue: preview ? 'tree' : undefined,
  });
  const structure = view.value === 'structure';
  const code = structure && format.value === 'code';
  const [location, setLocation] = useState<{ field: PublicField; term?: string }>();
  const selected = location?.field;
  const reader = useRef<HTMLDivElement>(null);
  const contents = article && !structure && (
    <DocumentContents
      article={article}
      selected={selected}
      jump={(field) => setLocation({ field })}
    />
  );
  const showField = (field: PublicField) => {
    if (field !== selected) setLocation({ field });
    view.show('structure');
    format.show('tree');
  };
  const back = (field: PublicField) => {
    if (field !== selected) setLocation({ field });
    view.show('overview');
  };

  useLayoutEffect(() => {
    const root = reader.current;
    if (!root || !location) return;
    const target = root.querySelector<HTMLElement>(
      code ? '[data-selected]' : `[data-field="${location.field.line}"]`
    );
    if (!target) return;
    revealParents(target);
    if (code) target.tabIndex = -1;
    target.focus({ preventScroll: true });
    const hit = target.querySelector('mark');
    // Keep the chapter or field header with the hit when it fits under the sticky controls.
    const viewport = root.closest('[data-public-reader]');
    const section = target.closest<HTMLElement>('article section') ?? target;
    const fits = viewport && section.offsetHeight + 136 <= viewport.clientHeight;
    if (fits) section.scrollIntoView?.({ block: 'center' });
    else if (hit) hit.scrollIntoView?.({ block: 'center' });
    else target.scrollIntoView?.({ block: 'start' });
    if (!structure || code) return;
    const tree = root.querySelector<HTMLElement>('nav');
    const row = tree?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (tree && row) {
      revealParents(row);
      const offset = row.getBoundingClientRect().top - tree.getBoundingClientRect().top;
      if (offset < 0 || offset + row.offsetHeight > tree.clientHeight) tree.scrollTop += offset;
    }
  }, [location, code, structure]);

  const navigation =
    model && model.leaves.length > 0 ? (
      <div className={styles.toolbar}>
        <fieldset aria-label="State view" className={styles.views}>
          <button
            type="button"
            aria-pressed={!structure}
            onClick={() => {
              if (preview) view.show('overview');
              else view.select('overview');
            }}
          >
            <BookOpen aria-hidden />
            Overview
          </button>
          <button
            type="button"
            aria-pressed={structure}
            onClick={() => {
              if (preview) view.show('structure');
              else view.select('structure');
            }}
          >
            <ListTree aria-hidden />
            Structure
          </button>
        </fieldset>
        {structure && (
          <fieldset className={styles.formats} aria-label="Structure format">
            <button
              type="button"
              aria-pressed={!code}
              onClick={() => (preview ? format.show('tree') : format.select('tree'))}
            >
              <ListTree aria-hidden />
              Tree
            </button>
            <button
              type="button"
              aria-pressed={code}
              onClick={() => (preview ? format.show('code') : format.select('code'))}
            >
              <Braces aria-hidden />
              Code
            </button>
          </fieldset>
        )}
        <FieldSearch
          headings={headings}
          fields={model.leaves}
          jump={(field, term) => setLocation({ field, term })}
        />
      </div>
    ) : null;
  const detail = selected ?? model?.leaves[0];
  const fields = model && (
    <div ref={reader} className={styles.reader}>
      {!detail ? (
        <p className={styles.blank}>No public fields in this commit.</p>
      ) : structure ? (
        code ? (
          <PublicCode value={model.value} selected={selected} term={location?.term} />
        ) : (
          <div className={styles.split}>
            <nav className={styles.tree} aria-label="Public fields">
              <FieldList
                tree
                fields={model.roots}
                selected={detail}
                pick={(field) => setLocation({ field })}
              />
            </nav>
            <FieldDetail field={detail} back={back} term={location?.term} />
          </div>
        )
      ) : article ? (
        <>
          <details className={styles.mobileContents}>
            <summary>Contents · {article.chapters.length} sections</summary>
            {contents}
          </details>
          <PublicArticle
            article={article}
            inspect={showField}
            selected={selected}
            term={location?.term}
          />
        </>
      ) : (
        <FieldList
          tree={false}
          fields={model.roots}
          term={location?.term}
          selected={selected}
          pick={showField}
        />
      )}
    </div>
  );
  const commit = useMemo<ApiCommit | null>(
    () =>
      head && values?.content
        ? {
            hash: head.hash,
            schema: 't3x/commit/v2',
            project_id: project.projectId,
            parents: [],
            branch: 'main',
            sources: null,
            provenance: null,
            message: head.message,
            operation_count: head.operations,
            committed_at: head.at,
            author: { type: 'human', name: head.who ?? 'Author not recorded' },
            content: { ...values.content, relations: [] } as ApiCommit['content'],
          }
        : null,
    [head, values, project.projectId]
  );
  return (
    <StateOverviewView
      projectId={project.projectId}
      projectName={project.name}
      projectDescription={project.description ?? undefined}
      projectOwner={project.namespace ?? undefined}
      projectVisibility="public"
      repositoryProfile={{ readme, tags: project.tags, icon: project.icon }}
      commit={commit}
      commitDigest={commit?.hash ?? null}
      schemaName={values?.schema ? (values.schema.name ?? 'Schema') : undefined}
      schemaHref={
        !preview && values?.schema && project.path ? `${project.path}/schemas` : undefined
      }
      hideHeader
      navigation={navigation}
      visitor={{
        fields,
        contents,
        count: project.fields ?? model?.leaves.length,
        times: values?.commits.map(({ at }) => at) ?? [],
        moreTimes: values?.moreCommits ?? false,
        empty: values ? 'Nothing here yet' : 'The owner shares only the introduction',
        works:
          data.use?.kind === 'template' ? null : (
            <PublicProjectWorks projectId={project.projectId} />
          ),
      }}
    />
  );
}
