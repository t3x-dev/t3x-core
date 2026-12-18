import { ArrowLeft, Check, ChevronRight, Grid2X2, Search, X } from 'lucide-react';
import { type RefObject, useRef, useState } from 'react';
import { useShellCopy } from './copy';
import type { Tool } from './shell';
import { ToolCard } from './ToolCard';
import picker from './ToolPicker.module.css';

function normalize(text: string) {
  return text.normalize('NFKC').toLowerCase();
}

function matches(text: string, terms: string[]) {
  // Single-character identifiers must not match an arbitrary letter in a field name.
  const tokens = text.split(/[^a-z0-9]+/);
  const compact = text.replace(/\s+/g, '');
  return terms.every((term) =>
    /^[a-z0-9]$/.test(term) ? tokens.includes(term) : compact.includes(term)
  );
}

function menuItems(tools: Tool[]) {
  return tools.flatMap((tool) =>
    (tool.entries ?? []).map(({ section, label = tool.label, keywords }) => ({
      tool,
      section,
      label,
      text: normalize([label, tool.label, keywords].join(' ')),
    }))
  );
}

type Item = ReturnType<typeof menuItems>[number];

export function ToolPicker({
  tools,
  tabs,
  search,
  select,
  cancel,
}: {
  tools: Tool[];
  tabs: string[];
  search: RefObject<HTMLInputElement | null>;
  select: (id: string) => void;
  cancel: () => void;
}) {
  const copy = useShellCopy();
  const [value, setValue] = useState('');
  const [more, setMore] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const terms = value.trim().split(/\s+/).map(normalize).filter(Boolean);
  const items = menuItems(tools);
  const results = terms.length
    ? Array.from(
        new Map(
          items.filter((item) => matches(item.text, terms)).map((item) => [item.tool.id, item])
        ).values()
      )
    : [];
  const extras = items.filter((item) => item.section === 'more');

  function choice({ tool, label }: Item) {
    return (
      <button
        key={JSON.stringify([tool.id, label])}
        type="button"
        onClick={() => select(tool.id)}
        onKeyDown={(event) => {
          if (!terms.length || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
          event.preventDefault();
          const next =
            event.key === 'ArrowDown'
              ? event.currentTarget.nextElementSibling
              : event.currentTarget.previousElementSibling;
          if (next instanceof HTMLButtonElement) next.focus();
          else search.current?.focus();
        }}
      >
        <tool.icon size={17} data-tone={tool.tone} />
        <span>
          {label}
          {tool.label !== label && <small>{tool.label}</small>}
        </span>
        {tabs.includes(tool.id) && <Check size={15} aria-label={copy.alreadyOpen} />}
      </button>
    );
  }

  function group(section: Item['section'], title: string) {
    const options = items.filter((item) => item.section === section);
    return options.length ? (
      <section>
        <h3>{title}</h3>
        <div className={picker.grid}>{options.map(choice)}</div>
      </section>
    ) : null;
  }

  function showMore(next: boolean) {
    setMore(next);
    search.current?.focus();
  }

  return (
    <ToolCard>
      <fieldset
        className={picker.menu}
        aria-label={copy.catalog}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            cancel();
          }
        }}
      >
        <h2>
          <Grid2X2 size={21} data-tone="blue" />
          {copy.chooseTool}
        </h2>
        <div className={picker.search}>
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            ref={search}
            aria-label={copy.search}
            placeholder={`${copy.search}…`}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || !results.length) return;
              if (event.key !== 'Enter' && event.key !== 'ArrowDown') return;
              event.preventDefault();
              if (event.key === 'Enter' && results.length === 1) select(results[0].tool.id);
              else list.current?.querySelector('button')?.focus();
            }}
          />
          {value && (
            <button
              type="button"
              aria-label={copy.clearSearch}
              onClick={() => {
                setValue('');
                search.current?.focus();
              }}
            >
              <X size={15} />
            </button>
          )}
        </div>
        <div ref={list} className={picker.list} key={terms.length ? value : more ? 'more' : 'main'}>
          {terms.length ? (
            <>
              <h3 aria-live="polite">
                {results.length ? copy.resultCount(results.length) : copy.noTools}
              </h3>
              {results.map(choice)}
            </>
          ) : more ? (
            <>
              <button type="button" onClick={() => showMore(false)}>
                <ArrowLeft size={16} />
                {copy.backToTools}
              </button>
              <h3>{copy.examples}</h3>
              <div className={picker.grid}>{extras.map(choice)}</div>
            </>
          ) : (
            <>
              {group('common', copy.common)}
              {group('current', copy.current)}
              <div className={`${picker.grid} ${picker.footer}`}>
                {items.filter((item) => item.section === 'settings').map(choice)}
                {extras.length > 0 && (
                  <button type="button" onClick={() => showMore(true)}>
                    <Grid2X2 size={16} />
                    {copy.more}
                    <ChevronRight size={15} />
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </fieldset>
    </ToolCard>
  );
}
