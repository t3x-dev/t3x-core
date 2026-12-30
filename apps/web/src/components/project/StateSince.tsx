'use client';

import { Check } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ChangeRow, ChangeRows } from '@/components/changes/ChangeRow';
import { VersionStory } from '@/components/diff/VersionStory';
import { Button } from '@/components/ui/button';
import { relativeTime } from '@/domain/format/formatters';
import { useActorName } from '@/hooks/accounts/useActorLabel';
import { useStateSince } from '@/hooks/commits/useStateSince';
import type { ApiCommit } from '@/types/api';
import styles from './StateSince.module.css';

const SHOWN = 5;

/** What changed since this person last looked, each place once, until they say they have seen it. */
export function StateSince({
  projectId,
  branch,
  head,
  commitHref,
  repositoryPath,
}: {
  projectId: string;
  branch: string;
  head: ApiCommit;
  commitHref: (digest: string) => string;
  repositoryPath?: string;
}) {
  const { list, error, markSeen } = useStateSince(projectId, branch, head);
  const [all, setAll] = useState(false);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const changes = list?.changes ?? [];
  const actors = changes.map(({ commit }) => commit?.decided_by ?? commit?.committed_by);
  const actorName = useActorName(
    actors.map((actor) => actor?.id),
    projectId
  );
  if (!list) return null;
  const shown = all ? changes : changes.slice(0, SHOWN);
  const who = (id: string) =>
    id === list.personId ? 'You' : (actorName(id) ?? id.replace(/^\w+:/, ''));

  return (
    <section aria-label="Since you were last here" className={styles.since}>
      <header>
        <div>
          <h2>Since you were last here</h2>
          <p>
            {changes.length} {changes.length === 1 ? 'change' : 'changes'} · last here{' '}
            <time dateTime={list.lastSeenAt} title={new Date(list.lastSeenAt).toLocaleString()}>
              {relativeTime(list.lastSeenAt)}
            </time>
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={() => void markSeen()}>
          <Check aria-hidden="true" /> Got it
        </Button>
      </header>
      {error ? <p role="alert">Could not save that. Try again.</p> : null}
      <ChangeRows label="Changes since you were last here">
        {shown.map(({ id, path, beforePath, kind, crumbs, before, after, commit }) => {
          const actor = commit?.decided_by ?? commit?.committed_by;
          return (
            <ChangeRow
              key={id}
              changeId={id}
              kind={kind}
              crumbs={crumbs}
              before={before}
              after={after}
              expanded={opened.has(id)}
              toggleLabel={crumbs.join(', ')}
              onToggle={() =>
                setOpened((current) => {
                  const next = new Set(current);
                  if (!next.delete(id)) next.add(id);
                  return next;
                })
              }
              aside={
                commit ? (
                  <Link href={commitHref(commit.digest)} prefetch={false} className={styles.who}>
                    {actor ? `${who(actor.id)} · ` : null}
                    {relativeTime(commit.committed_at)}
                  </Link>
                ) : null
              }
            >
              {path !== undefined && (
                <VersionStory
                  before={list.baseline}
                  after={head}
                  path={path}
                  beforePath={beforePath}
                  kind={kind === 'added' || kind === 'removed' ? kind : 'edited'}
                  repositoryPath={repositoryPath}
                />
              )}
            </ChangeRow>
          );
        })}
      </ChangeRows>
      {changes.length > SHOWN ? (
        <button type="button" className={styles.more} onClick={() => setAll((value) => !value)}>
          {all ? 'Show fewer' : `Show all ${changes.length}`}
        </button>
      ) : null}
    </section>
  );
}
