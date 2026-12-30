import type { ShowcaseItem } from '@t3x-dev/api-client';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import { T3XArt } from '@/components/art/T3XArt';
import { accountAccessHref } from '@/domain/authCallback';
import { lookOf, plainName } from '@/domain/explore/showcase';
import { DEFAULT_OWNER_SLUG } from '@/domain/project/repoPath';
import { useNamespaceAccounts } from '@/hooks/accounts/useNamespaceAccounts';
import { useExploreLikes } from '@/hooks/explore/useExploreShowcase';
import { useReducedMotion } from '@/hooks/shared/useReducedMotion';
import { Board } from './Board';
import { EditorsChoice } from './EditorsChoice';
import styles from './Showcase.module.css';
import { ShowcaseMark } from './ShowcaseMark';
import { Stage, type StageSearch } from './Stage';

/** The front of Discover: something to start, to try, to compare and to learn from. */
export function Showcase({
  items,
  sessionScope,
  guest,
  search,
  welcome,
  own,
  children,
}: {
  items: ShowcaseItem[];
  sessionScope: string;
  guest: boolean;
  search: StageSearch;
  welcome?: { text: string; href: string; name: string };
  /** A person's own projects, right after the opening. */
  own?: ReactNode;
  /** The lists of everything public. */
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const [paused, setPaused] = useState(false);
  const still = reduced || paused;
  const likes = useExploreLikes(sessionScope, !guest);
  const shared = { items, likes, guest, still };
  return (
    <div className={styles.front} data-still={still}>
      <Stage
        items={items}
        search={search}
        welcome={welcome}
        still={still}
        onStill={reduced ? undefined : setPaused}
      />
      <div data-page-frame>
        {own}
        <EditorsChoice {...shared} />
        <Board {...shared} />
        <Theirs items={items} />
        <div className={styles.lists}>{children}</div>
      </div>
      <Closing guest={guest} />
    </div>
  );
}

/** What people changed after they started from something. Only real projects, so often none. */
function Theirs({ items }: { items: ShowcaseItem[] }) {
  const made = items.filter(({ madeFrom }) => madeFrom?.changed || madeFrom?.added.length);
  if (!made.length) return null;
  return (
    <section className={styles.section} aria-labelledby="theirs-title">
      <header>
        <h2 id="theirs-title">See how others made it theirs</h2>
      </header>
      <ul className={styles.theirs}>
        {made.map((item) => {
          const { id, title, owner, path, madeFrom } = item;
          return (
            <li key={id} data-look={lookOf(item)}>
              <Link href={path} prefetch={false}>
                <ShowcaseMark item={item} />
                <strong>{title}</strong>
                <span>
                  {owner} started from {madeFrom!.title}
                </span>
                {madeFrom!.changed && (
                  <span className={styles.change}>
                    <span className={styles.label}>
                      {plainName(madeFrom!.changed.path.at(-1) ?? '')}
                    </span>
                    <del>{madeFrom!.changed.before}</del>
                    <ins>{madeFrom!.changed.after}</ins>
                  </span>
                )}
                {madeFrom!.added.length > 0 && (
                  <span className={styles.change}>
                    <span className={styles.label}>Added</span>
                    <ins>{madeFrom!.added.map(plainName).join(', ')}</ins>
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Closing({ guest }: { guest: boolean }) {
  const [home, setHome] = useState(false);
  return (
    <section className={styles.closing} aria-labelledby="closing-title">
      <T3XArt complete={home} />
      <div>
        <h2 id="closing-title">Yours is the missing piece</h2>
        <p>Start with a blank page, and keep every change and its reason.</p>
        <span
          onPointerEnter={() => setHome(true)}
          onPointerLeave={() => setHome(false)}
          onFocus={() => setHome(true)}
          onBlur={() => setHome(false)}
        >
          {guest ? (
            <Start href={accountAccessHref('register', '/explore')} label="Create an account" />
          ) : (
            <NewProject />
          )}
        </span>
      </div>
    </section>
  );
}

function NewProject() {
  const { activeAccount, accounts } = useNamespaceAccounts();
  const owner = activeAccount?.namespace.slug ?? accounts[0]?.namespace.slug ?? DEFAULT_OWNER_SLUG;
  return <Start href={`/${encodeURIComponent(owner)}/new`} label="Start a new project" />;
}

function Start({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} prefetch={false} className={styles.open}>
      {label} <ArrowRight size={16} aria-hidden="true" />
    </Link>
  );
}
