import type { ShowcaseItem } from '@t3x-dev/api-client';
import { ArrowRight, Pause, Play, Search } from 'lucide-react';
import Link from 'next/link';
import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';
import { ideaOf, lookOf, matching, peeks, titleSize } from '@/domain/explore/showcase';
import styles from './Showcase.module.css';
import { ShowcaseMark } from './ShowcaseMark';

const NEXT_AFTER = 5200;
const LEAVE_FOR = 200;
const SHOWN_MATCHES = 5;

export interface StageSearch {
  input: RefObject<HTMLInputElement | null>;
  text: string;
  onText: (text: string) => void;
  onSubmit: () => void;
}

export function Stage({
  items,
  search,
  welcome,
  still,
  onStill,
}: {
  items: ShowcaseItem[];
  search: StageSearch;
  welcome?: { text: string; href: string; name: string };
  still: boolean;
  onStill?: (still: boolean) => void;
}) {
  const starts = items.filter((item) => item.example);
  const [chosen, setChosen] = useState<string>();
  const [leaving, setLeaving] = useState(false);
  /** Someone who chose one wants to look at it, so the others stop coming. */
  const [stay, setStay] = useState(false);
  const stage = useRef<HTMLElement>(null);
  const shown = starts.find((item) => item.id === chosen) ?? starts[0];
  const next = shown && starts[(starts.indexOf(shown) + 1) % starts.length]?.id;

  function deal(id: string) {
    if (id === shown?.id) return;
    if (still) {
      setChosen(id);
      return;
    }
    setLeaving(true);
    setTimeout(() => {
      setChosen(id);
      setLeaving(false);
    }, LEAVE_FOR);
  }
  const dealNext = useRef(deal);
  dealNext.current = deal;
  const typing = search.text !== '';
  useEffect(() => {
    if (still || stay || typing || !next) return;
    const timer = setInterval(() => {
      const element = stage.current;
      const away = !element || element.getBoundingClientRect().bottom < 160;
      if (!document.hidden && !away && !element.matches(':hover, :focus-within'))
        dealNext.current(next);
    }, NEXT_AFTER);
    return () => clearInterval(timer);
  }, [still, stay, typing, next]);

  function follow(event: PointerEvent) {
    if (still || event.pointerType !== 'mouse' || !stage.current) return;
    const box = stage.current.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    const y = (event.clientY - box.top) / box.height;
    for (const [name, value] of Object.entries({
      '--px': String(x - 0.5),
      '--py': String(y - 0.5),
      '--mx': `${x * 100}%`,
      '--my': `${y * 100}%`,
    }))
      stage.current.style.setProperty(name, value);
  }

  return (
    <section
      ref={stage}
      aria-label="Start here"
      className={styles.stage}
      data-look={shown ? lookOf(shown) : 'compose'}
      onPointerMove={follow}
    >
      <Blocks />
      {welcome && (
        <p className={styles.welcome}>
          <span>{welcome.text}</span>
          <Link href={welcome.href} prefetch={false}>
            Open {welcome.name} <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </p>
      )}
      <h1>What are you starting?</h1>
      <Finder items={items} search={search} idea={shown && ideaOf(shown)} still={still} />
      <ul
        className={styles.fan}
        data-leaving={leaving}
        aria-label={shown && `Inside ${shown.title}`}
      >
        {shown &&
          peeks(shown).map((peek, index) => (
            <li
              key={`${shown.id}:${peek.label}:${peek.title}`}
              data-front={index === 2}
              style={{ '--n': index - 2, '--i': index } as CSSProperties}
            >
              <Link href={shown.path} prefetch={false} draggable={false} title={peek.title}>
                <span className={styles.label}>{peek.label}</span>
                <strong data-size={titleSize(peek.title)}>{peek.title}</strong>
                <span className={styles.note}>{peek.note}</span>
                {peek.shares && (
                  <span className={styles.shares} aria-hidden="true">
                    {peek.shares.map((share, part) => (
                      <i
                        // biome-ignore lint/suspicious/noArrayIndexKey: The parts never change places.
                        key={part}
                        style={{ width: `${share * 100}%` }}
                      />
                    ))}
                  </span>
                )}
              </Link>
            </li>
          ))}
      </ul>
      <fieldset className={styles.dock} aria-label="Ready to use">
        {starts.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={item === shown}
            onClick={() => {
              setStay(true);
              deal(item.id);
            }}
          >
            <ShowcaseMark item={item} />
            <span>{item.title}</span>
          </button>
        ))}
      </fieldset>
      {onStill && (
        <button
          type="button"
          className={styles.pause}
          aria-pressed={still}
          onClick={() => onStill(!still)}
        >
          {still ? <Play size={15} aria-hidden="true" /> : <Pause size={15} aria-hidden="true" />}
          Pause motion
        </button>
      )}
    </section>
  );
}

function Finder({
  items,
  search,
  idea,
  still,
}: {
  items: ShowcaseItem[];
  search: StageSearch;
  idea?: string;
  still: boolean;
}) {
  const { input, text, onText, onSubmit } = search;
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const found = open ? matching(items, text) : [];
  const asked = open && !!text.trim();

  // The idea types itself, letter by letter. It never touches what a person wrote.
  useEffect(() => {
    const box = input.current;
    if (!box) return;
    const whole = idea ?? 'Search projects, Schemas and content';
    if (still || !idea) {
      box.placeholder = whole;
      return;
    }
    let letters = 0;
    const timer = setInterval(() => {
      letters += 1;
      box.placeholder = whole.slice(0, letters);
      if (letters >= whole.length) clearInterval(timer);
    }, 34);
    return () => clearInterval(timer);
  }, [idea, still, input]);

  function move(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      setOpen(false);
      input.current?.focus();
      return;
    }
    if ((event.key !== 'ArrowDown' && event.key !== 'ArrowUp') || !asked) return;
    event.preventDefault();
    const stops = [
      input.current,
      ...(list.current?.querySelectorAll<HTMLElement>('a, button') ?? []),
    ];
    const now = stops.indexOf(document.activeElement as HTMLElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    stops[(now + step + stops.length) % stops.length]?.focus();
  }

  return (
    <div
      className={styles.finder}
      onKeyDown={move}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <Search size={23} aria-hidden="true" />
        <input
          ref={input}
          type="search"
          autoComplete="off"
          aria-keyshortcuts="/"
          aria-label="Search everything public"
          value={text}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setOpen(true);
            onText(event.target.value);
          }}
        />
      </form>
      {asked && (
        <ul ref={list} className={styles.found} aria-label="Matches">
          {found.slice(0, SHOWN_MATCHES).map((item) => (
            <li key={item.id}>
              <Link href={item.path} prefetch={false}>
                <ShowcaseMark item={item} />
                <span>
                  <strong>{item.title}</strong>
                  <span>{item.description}</span>
                </span>
              </Link>
            </li>
          ))}
          <li>
            <button type="button" onClick={onSubmit}>
              Search everything for “{text.trim()}” <ArrowRight size={16} aria-hidden="true" />
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}

/** The four blocks of the logo, large and quiet behind the words. */
function Blocks() {
  return (
    <svg className={styles.blocks} viewBox="0 0 14 14" aria-hidden="true">
      <rect x="0.1" y="3.1" width="5.8" height="4.8" rx="0.14" />
      <rect x="0.1" y="8.1" width="5.8" height="5.8" rx="0.14" />
      <rect x="6.1" y="8.1" width="4.8" height="5.8" rx="0.14" />
      <rect x="8.6" y="0.6" width="4.8" height="4.8" rx="0.14" data-bright="" />
    </svg>
  );
}
