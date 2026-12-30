import type { ExploreTopic, ShowcaseItem } from '@t3x-dev/api-client';
import { ArrowRight, Check, Trophy } from 'lucide-react';
import Link from 'next/link';
import { useLayoutEffect, useRef, useState } from 'react';
import { UseThis } from '@/components/project/UseThis';
import { accountAccessHref } from '@/domain/authCallback';
import {
  firstOrder,
  lookOf,
  MEASURES,
  ORDERS,
  type Order,
  ranked,
  strongest,
  sumOf,
  TOPICS,
  thisWeek,
  weekOf,
  winOf,
} from '@/domain/explore/showcase';
import { Like, type Likes } from './Like';
import styles from './Showcase.module.css';
import { ShowcaseMark } from './ShowcaseMark';

const ROWS = 6;
const count = (value: number, one: string) =>
  `${value.toLocaleString('en')} ${one}${value === 1 ? '' : 's'}`;

function reason(item: ShowcaseItem, order: Order): string {
  const fresh = thisWeek(item);
  if (order === 'week') return fresh ? `${fresh.toLocaleString('en')} new this week` : '';
  if (order === 'all') return item.uses.total ? count(item.uses.total, 'use') : '';
  if (order === 'new')
    return new Date(item.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return '';
}

/** A ranking that says why: what each one is best at, and how strong it is. */
export function Board({
  items,
  likes,
  guest,
  still,
}: {
  items: ShowcaseItem[];
  likes: Likes;
  guest: boolean;
  still: boolean;
}) {
  const [topic, setTopic] = useState<ExploreTopic | 'all'>('all');
  const [picked, setPicked] = useState<Order>();
  const order = picked ?? firstOrder(items);
  const rows = ranked(items, order, topic).slice(0, ROWS);
  const [pointed, setPointed] = useState<string>();
  const shown = rows.find((item) => item.id === pointed) ?? rows[0];
  const topics = TOPICS.filter(([id]) => id === 'all' || items.some((item) => item.topic === id));
  const list = useRef<HTMLOListElement>(null);
  const show = useRef<HTMLDivElement>(null);
  const places = useRef(new Map<string, number>());

  // Rows glide to their new places, so that a change of order can be followed.
  const arrangement = rows.map(({ id }) => id).join();
  useLayoutEffect(() => {
    const now = new Map<string, number>();
    for (const row of list.current?.children ?? []) {
      const id = (row as HTMLElement).dataset.id!;
      const top = (row as HTMLElement).offsetTop;
      const before = places.current.get(id);
      now.set(id, top);
      if (!still && before !== undefined && before !== top)
        row.animate?.([{ transform: `translateY(${before - top}px)` }, { transform: 'none' }], {
          duration: 520,
          easing: 'cubic-bezier(.16,1,.3,1)',
        });
    }
    places.current = now;
  }, [arrangement]);

  if (!shown) return null;
  return (
    <section className={styles.section} aria-labelledby="board-title">
      <header>
        <div>
          <h2 id="board-title">
            {items.some((item) => thisWeek(item)) ? 'What’s taking off' : 'What stands out'}
          </h2>
          <p>{ORDERS.find(([id]) => id === order)![2]}</p>
        </div>
        <fieldset className={styles.orders} aria-label="Order">
          {ORDERS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === order}
              onClick={() => setPicked(id)}
            >
              {label}
            </button>
          ))}
        </fieldset>
      </header>
      <fieldset className={styles.topics} aria-label="Topic">
        {topics.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={id === topic} onClick={() => setTopic(id)}>
            {label}
          </button>
        ))}
      </fieldset>
      <div className={styles.board}>
        <ol ref={list} className={styles.rank}>
          {rows.map((item, index) => {
            const win = winOf(item, items);
            return (
              <li
                key={item.id}
                data-id={item.id}
                data-look={lookOf(item)}
                data-on={item === shown}
                onPointerEnter={(event) => event.pointerType === 'mouse' && setPointed(item.id)}
              >
                <span className={styles.place}>{index + 1}</span>
                <ShowcaseMark item={item} />
                <span className={styles.name}>
                  <button
                    type="button"
                    aria-pressed={item === shown}
                    aria-describedby={`why-${index}`}
                    onFocus={() => setPointed(item.id)}
                    onClick={() => {
                      setPointed(item.id);
                      show.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
                    }}
                  >
                    {item.title}
                  </button>
                  <span id={`why-${index}`}>{item.strengths[0]}</span>
                  <span className={styles.facts}>
                    {win && (
                      <em>
                        <Trophy size={12} aria-hidden="true" /> {win}
                      </em>
                    )}
                    <span>
                      {[
                        reason(item, order),
                        count(item.rules, 'rule'),
                        count(item.values, 'value'),
                        count(item.parts, 'part'),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                </span>
                {order === 'week' && thisWeek(item) > 0 && <Week days={weekOf(item)} />}
                <Like item={item} likes={likes} guest={guest} />
              </li>
            );
          })}
        </ol>
        <div ref={show} className={styles.show} data-look={lookOf(shown)}>
          <Strengths key={shown.id} item={shown} items={items} guest={guest} />
        </div>
      </div>
    </section>
  );
}

function Strengths({
  item,
  items,
  guest,
}: {
  item: ShowcaseItem;
  items: ShowcaseItem[];
  guest: boolean;
}) {
  const most = strongest(items);
  // While everything has one version, that says nothing.
  const measures = MEASURES.filter(([key]) => key !== 'versions' || most.versions > 1);
  return (
    <>
      <span className={styles.label}>
        By {item.kind === 'template' ? 'T3X' : item.owner}
        {item.uses.total > 0 && ` · ${count(item.uses.total, 'use')}`}
      </span>
      <h3>{item.title}</h3>
      <p>{item.description}</p>
      <h4>Where it wins</h4>
      <ul className={styles.wins}>
        {item.strengths.map((strength) => (
          <li key={strength}>
            <Check size={17} aria-hidden="true" /> {strength}
          </li>
        ))}
      </ul>
      <h4>How strong it is</h4>
      <dl className={styles.measures}>
        {measures.map(([key, label]) => {
          const best = items.length > 1 && item[key] > 1 && item[key] === most[key];
          return (
            <div key={key}>
              <dt>{label}</dt>
              <dd>
                <i aria-hidden="true">
                  <b style={{ width: `${(item[key] / most[key]) * 100}%` }} />
                </i>
                <strong>{item[key].toLocaleString('en')}</strong>
                {best && <span>the most here</span>}
              </dd>
            </div>
          );
        })}
      </dl>
      <div className={styles.actions}>
        {item.use && (
          <UseThis
            source={item.use}
            title={item.title}
            signInHref={guest ? accountAccessHref('login', item.path) : undefined}
          />
        )}
        <Link href={item.path} prefetch={false} className={styles.quiet}>
          Look inside <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
    </>
  );
}

function Week({ days }: { days: number[] }) {
  const top = Math.max(1, ...days);
  const points = days.map((day, index) => [3 + index * 13, 29 - (day / top) * 25] as const);
  const [x, y] = points.at(-1)!;
  return (
    <svg
      className={styles.week}
      viewBox="0 0 84 32"
      role="img"
      aria-label={`${sumOf(days)} uses and likes in seven days`}
    >
      <path pathLength="1" d={`M${points.map((point) => point.join(' ')).join('L')}`} />
      <circle cx={x} cy={y} r="3.5" />
    </svg>
  );
}
