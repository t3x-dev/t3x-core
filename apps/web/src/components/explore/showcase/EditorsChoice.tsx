import type { ShowcaseItem } from '@t3x-dev/api-client';
import { ArrowRight, Check, CloudRain, Star, Sun } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useEffect, useState } from 'react';
import { at, dayAndMonth, type Look, lookOf, words } from '@/domain/explore/showcase';
import { Like, type Likes } from './Like';
import styles from './Showcase.module.css';

interface PartProps {
  item: ShowcaseItem;
  still: boolean;
  about: ReactNode;
}

/** What the editors like most, each with something to try. */
export function EditorsChoice({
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
  const chosen = items.filter((item) => item.choice && PARTS[lookOf(item)]);
  if (!chosen.length) return null;
  return (
    <section className={styles.section} aria-labelledby="choice-title">
      <header>
        <h2 id="choice-title">Editor’s choice</h2>
        <p>Try the best part right here.</p>
      </header>
      <div className={styles.choices}>
        {chosen.map((item) => {
          const Part = PARTS[lookOf(item)]!;
          return (
            <Part
              key={item.id}
              item={item}
              still={still}
              about={
                <div className={styles.about}>
                  <h3>{item.title}</h3>
                  <p className={styles.why}>
                    <Star size={18} aria-hidden="true" /> {item.strengths[0]}
                  </p>
                  <div className={styles.actions}>
                    <Link href={item.path} prefetch={false} className={styles.open}>
                      Open {item.title} <ArrowRight size={16} aria-hidden="true" />
                    </Link>
                    <Like item={item} likes={likes} guest={guest} />
                  </div>
                </div>
              }
            />
          );
        })}
      </div>
    </section>
  );
}

const PARTS: Partial<Record<Look, (props: PartProps) => ReactNode>> = {
  trip: Trip,
  week: Weeks,
  skill: Skill,
};
const record = (value: unknown) => (value && typeof value === 'object' ? value : {});

function Trip({ item, about }: PartProps) {
  const [rain, setRain] = useState(false);
  const days = Object.values(record(at(item.example, 'days')));
  return (
    <article className={styles.choice} data-look="trip" data-wide="" data-rain={rain}>
      {about}
      <div className={styles.try}>
        <fieldset className={styles.switch} aria-label="Weather">
          <button type="button" aria-pressed={!rain} onClick={() => setRain(false)}>
            <Sun size={16} aria-hidden="true" /> Sunny
          </button>
          <button type="button" aria-pressed={rain} onClick={() => setRain(true)}>
            <CloudRain size={16} aria-hidden="true" /> What if it rains?
          </button>
        </fieldset>
        <ol className={styles.days} aria-live="polite">
          {days.map((day, index) => {
            const plan = words(at(day, 'rain_plan'));
            const changed = rain && !!plan;
            return (
              <li key={words(at(day, 'date'))} data-changed={changed}>
                <span className={styles.label}>Day {index + 1}</span>
                <strong>{changed ? plan : words(at(day, 'title'))}</strong>
                <span>{changed ? 'The rain plan' : words(at(day, 'plan', 0))}</span>
              </li>
            );
          })}
        </ol>
      </div>
    </article>
  );
}

function Weeks({ item, about }: PartProps) {
  const weeks = Object.values(record(at(item.example, 'weeks')));
  const [shown, setShown] = useState(weeks.length - 1);
  const week = weeks[shown];
  const actions = (at(week, 'actions') as unknown[] | undefined) ?? [];
  return (
    <article className={styles.choice} data-look="week">
      <div className={styles.try}>
        <fieldset className={styles.switch} aria-label="Week">
          {weeks.map((one, index) => (
            <button
              key={words(at(one, 'date'))}
              type="button"
              aria-pressed={index === shown}
              onClick={() => setShown(index)}
            >
              Week {index + 1}
            </button>
          ))}
        </fieldset>
        <div className={styles.sheet} key={shown} aria-live="polite">
          <span className={styles.label}>Decided on {dayAndMonth(at(week, 'date'))}</span>
          <strong>{words(at(week, 'decisions', 0))}</strong>
          <ul>
            {actions.slice(0, 2).map((action) => (
              <li key={words(at(action, 'task'))}>
                <Check size={15} aria-hidden="true" />
                <span>
                  {words(at(action, 'task'))}
                  <small>
                    {words(at(action, 'owner'))}, by {dayAndMonth(at(action, 'due'))}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {about}
    </article>
  );
}

function Skill({ item, still, about }: PartProps) {
  const steps = Object.values(record(at(item.example, 'steps.yaml')));
  const last = steps.length - 1;
  const [done, setDone] = useState(0);
  const [allowed, setAllowed] = useState(false);
  const now = still ? Math.max(done, last) : done;
  useEffect(() => {
    if (still || done >= last) return;
    const timer = setTimeout(() => setDone(done + 1), 1100);
    return () => clearTimeout(timer);
  }, [done, last, still]);
  return (
    <article className={styles.choice} data-look="skill">
      <div className={styles.try}>
        <p className={styles.ask}>{words(at(item.example, 'use-when.yaml', 'yes', 0))}</p>
        <ol className={styles.steps}>
          {steps.map((step, index) => (
            <li
              key={words(at(step, 'do'))}
              data-state={index < now || allowed ? 'done' : index === now ? 'now' : 'next'}
            >
              <i aria-hidden="true">{index < now || allowed ? <Check size={15} /> : index + 1}</i>
              <span>{words(at(step, 'do'))}</span>
              {index === last && now === last && (
                <button
                  type="button"
                  onClick={() => {
                    setAllowed(!allowed);
                    if (allowed) setDone(0);
                  }}
                >
                  {allowed ? 'Play again' : 'Yes, publish'}
                </button>
              )}
            </li>
          ))}
        </ol>
      </div>
      {about}
    </article>
  );
}
