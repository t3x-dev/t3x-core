import {
  ArrowLeft,
  Check,
  ChevronRight,
  Grid2X2,
  PanelRightOpen,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { type Ref, useRef, useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import palette from './palette.module.css';
import styles from './Shell.module.css';
import type { Tool } from './shell';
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

function Choices({
  tools,
  tabs,
  select,
}: {
  tools: Tool[];
  tabs: string[];
  select: (id: string) => void;
}) {
  const [value, setValue] = useState('');
  const [more, setMore] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const terms = value.trim().split(/\s+/).map(normalize).filter(Boolean);
  const items = menuItems(tools);
  const results = terms.length ? items.filter((item) => matches(item.text, terms)) : [];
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
        {tabs.includes(tool.id) && <Check size={15} aria-label="已打开" />}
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
    <>
      <div className={picker.search}>
        <Search size={16} aria-hidden="true" />
        <input
          type="search"
          ref={search}
          aria-label="搜索内容、变更、版本"
          placeholder="搜索内容、变更、版本…"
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
            aria-label="清空搜索"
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
              {results.length ? `${results.length} 个结果` : '没有匹配的内容，试试其他关键词'}
            </h3>
            {results.map(choice)}
          </>
        ) : more ? (
          <>
            <button type="button" onClick={() => showMore(false)}>
              <ArrowLeft size={16} />
              返回常用工具
            </button>
            <h3>示例工具</h3>
            <div className={picker.grid}>{extras.map(choice)}</div>
          </>
        ) : (
          <>
            {group('common', '常用')}
            {group('current', '当前工作')}
            <div className={`${picker.grid} ${picker.footer}`}>
              {items.filter((item) => item.section === 'settings').map(choice)}
              {extras.length > 0 && (
                <button type="button" onClick={() => showMore(true)}>
                  <Grid2X2 size={16} />
                  更多工具
                  <ChevronRight size={15} />
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}

export function ToolPicker({
  tools,
  tabs,
  onSelect,
  resume,
  triggerRef,
  compact = false,
}: {
  tools: Tool[];
  tabs: string[];
  onSelect: (id: string) => void;
  resume?: () => void;
  triggerRef?: Ref<HTMLButtonElement>;
  compact?: boolean;
}) {
  const selected = useRef(false);
  const [open, setOpen] = useState(false);
  const label = compact ? '添加工具' : '打开工具';
  const trigger = (
    <button
      type="button"
      ref={triggerRef}
      className={compact ? styles.iconButton : styles.open}
      title={label}
      aria-label={label}
      onClick={resume}
    >
      {compact ? (
        <Plus size={18} />
      ) : (
        <>
          <PanelRightOpen size={16} />
          {label}
        </>
      )}
    </button>
  );
  if (resume) return trigger;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        className={`${palette.scope} ${picker.menu}`}
        aria-label="选择工具"
        collisionPadding={12}
        sideOffset={6}
        align="end"
        onCloseAutoFocus={(event) => {
          if (selected.current) event.preventDefault();
          selected.current = false;
        }}
      >
        <Choices
          tools={tools}
          tabs={tabs}
          select={(id) => {
            selected.current = true;
            setOpen(false);
            onSelect(id);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
