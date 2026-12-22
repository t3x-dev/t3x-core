import { ArrowUpRight, Check, Grid2X2, Search, X } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, type RefObject, useRef, useState } from 'react';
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

export type PickerLink = { href: string; label: string; icon: Tool['icon']; keywords: string };
export type SearchChanges = (query: string, select: (tool: Tool) => void) => ReactNode;

export function ToolPicker({
  tools,
  tabs,
  search,
  select,
  cancel,
  leave,
  searchChanges,
  links = [],
}: {
  tools: Tool[];
  tabs: string[];
  search: RefObject<HTMLInputElement | null>;
  select: (id: string | Tool) => void;
  searchChanges?: SearchChanges;
  links?: PickerLink[];
  cancel: () => void;
  leave: () => void;
}) {
  const copy = useShellCopy();
  const [value, setValue] = useState('');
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
  const destinations = links.filter((link) =>
    matches(normalize(link.label + ' ' + link.keywords), terms)
  );
  const count = results.length + destinations.length;
  function destination({ href, icon: Icon, label }: PickerLink) {
    return (
      <Link href={href} key={label} prefetch={false} onNavigate={leave}>
        <Icon size={17} />
        {label}
        <ArrowUpRight size={14} />
      </Link>
    );
  }
  function choices() {
    return Array.from(
      list.current?.querySelectorAll<HTMLButtonElement | HTMLAnchorElement>(
        'button:not(:disabled), a[href]'
      ) ?? []
    );
  }

  function choice({ tool, label }: Item) {
    const split = tool.fieldTab?.path === label ? label.lastIndexOf('/') + 1 : 0;
    const version =
      terms.length && !tool.fieldTab && tool.tabLabel?.startsWith(label + ' · ')
        ? tool.tabLabel.slice(label.length)
        : '';
    return (
      <button
        key={JSON.stringify([tool.id, label])}
        type="button"
        aria-label={split ? label : undefined}
        onClick={() => select(tool.id)}
      >
        <tool.icon size={17} data-tone={tool.tone} />
        <span>
          {split > 0 && <span className={picker.path}>{label.slice(0, split)}</span>}
          {label.slice(split)}
          {version}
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

  return (
    <ToolCard>
      <fieldset
        className={picker.menu}
        aria-label={copy.catalog}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            cancel();
            return;
          }
          if (!terms.length || event.defaultPrevented || event.nativeEvent.isComposing) return;
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
          const hits = choices();
          if (
            !(event.target instanceof HTMLButtonElement) &&
            !(event.target instanceof HTMLAnchorElement)
          )
            return;
          const index = hits.indexOf(event.target);
          if (index < 0) return;
          event.preventDefault();
          const next = hits[index + (event.key === 'ArrowDown' ? 1 : -1)];
          (next ?? search.current)?.focus();
        }}
      >
        <h2>
          <Grid2X2 size={20} data-tone="blue" />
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
              if (event.nativeEvent.isComposing || !terms.length) return;
              if (event.key !== 'Enter' && event.key !== 'ArrowDown' && event.key !== 'ArrowUp')
                return;
              const hits = choices();
              if (!hits.length) return;
              event.preventDefault();
              if (event.key === 'Enter' && hits.length === 1) hits[0].click();
              else hits.at(event.key === 'ArrowUp' ? -1 : 0)?.focus();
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
        <div ref={list} className={picker.list}>
          {terms.length ? (
            <>
              <h3 aria-live="polite">
                {searchChanges
                  ? count
                    ? 'Tools and current content · ' + count
                    : 'No matching tools or current content.'
                  : count
                    ? copy.resultCount(count)
                    : copy.noTools}
              </h3>
              {results.map(choice)}
              {destinations.map(destination)}
              {searchChanges?.(value.trim(), select)}
            </>
          ) : (
            <>
              {group('common', copy.common)}
              {group('current', copy.current)}
              {group('more', copy.more)}
              <div className={[picker.grid, picker.footer].join(' ')}>
                {items.filter((item) => item.section === 'settings').map(choice)}
                {destinations.map(destination)}
              </div>
            </>
          )}
        </div>
      </fieldset>
    </ToolCard>
  );
}
