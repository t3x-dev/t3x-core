'use client';

import { ArrowDown, ArrowRight, ArrowUp, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { JsonBlock } from '@/components/shared/JsonView';
import { Person } from '@/components/shared/Person';
import { When } from '@/components/shared/When';
import { shortHash } from '@/domain/format/formatters';
import {
  type ActivityVersion,
  activityFacts,
  type PullRequestActivity,
} from '@/domain/project/pullRequestActivity';
import {
  getProjectIdHistoryPath,
  getProjectIdRepoPath,
  pullRequestsHref,
} from '@/domain/project/repoPath';
import { useActorName } from '@/hooks/accounts/useActorLabel';
import styles from './PullRequestActivityPanel.module.css';

interface Location {
  projectId?: string;
  repositoryPath?: string;
  number: number;
}

function eventAnchor(id: string) {
  return 'pr-event-' + encodeURIComponent(id);
}
function showEvent(row: HTMLElement | null) {
  row?.scrollIntoView?.({ block: 'nearest' });
  row?.focus({ preventScroll: true });
}

function Revision({
  version,
  location,
  anchor,
}: {
  version: ActivityVersion;
  location: Location;
  anchor: string;
}) {
  const { projectId, repositoryPath, number } = location;
  const commit = (hash: string, previous = false) => {
    const value = <code title={hash}>{shortHash(hash)}</code>;
    if (!projectId) return value;
    return (
      <Link
        prefetch={false}
        aria-label={`View ${previous ? 'previous ' : ''}${version.label.toLowerCase()} ${shortHash(hash)} in History`}
        title={hash}
        href={getProjectIdHistoryPath(projectId, {
          repositoryPath,
          branch: version.branch ?? 'all',
          commit: hash,
          returnTo:
            pullRequestsHref(
              projectId,
              repositoryPath ?? getProjectIdRepoPath(projectId),
              number,
              'activity'
            ) +
            '#' +
            anchor,
        })}
      >
        {value}
      </Link>
    );
  };
  return (
    <span className={styles.revision}>
      {version.label} {version.branch && <b>{version.branch}</b>}
      {version.previous && (
        <>
          {commit(version.previous, true)}
          <ArrowRight size={13} aria-label="changed to" />
        </>
      )}
      {commit(version.commit)}
    </span>
  );
}

function ActivityRow({
  event,
  location,
  name,
}: {
  event: PullRequestActivity;
  location: Location;
  name: ReturnType<typeof useActorName>;
}) {
  const facts = activityFacts(event);
  const anchor = eventAnchor(event.id);
  const [choicesOpen, setChoicesOpen] = useState(false);
  const [factsOpen, setFactsOpen] = useState(false);
  // The fragment names only the event and its open sections. No choices or actor data travel with it.
  const returnAnchor = anchor + (choicesOpen ? ':choices' : '') + (factsOpen ? ':facts' : '');
  const status = facts.status;
  return (
    <li className={styles.event} id={anchor} tabIndex={-1}>
      <div className={styles.meta}>
        {facts.by ? (
          <strong title={facts.by}>
            <Person
              id={facts.by}
              projectId={location.projectId}
              name={name(facts.by) ?? facts.by}
            />
          </strong>
        ) : (
          <span title={event.actor}>Actor not recorded</span>
        )}
        {/* The name of an app already says whom it works for. */}
        {facts.delegate && !name(facts.by ?? '')?.includes(' for @') && (
          <span title={facts.delegate}>on behalf of {name(facts.delegate) ?? facts.delegate}</span>
        )}
        <h3>{event.label}</h3>
        {status && status !== event.kind && (
          <span className={styles.status} data-status={status}>
            {facts.previous && (
              <>
                {facts.previous} <ArrowRight size={13} aria-label="changed to" />
              </>
            )}
            <b>{status}</b>
          </span>
        )}
        <When at={event.createdAtIso} />
      </div>
      {facts.message && <p>{facts.message}</p>}
      {facts.versions.length > 0 && (
        <div className={styles.versions}>
          {facts.versions.map((v) => (
            <Revision key={v.label} version={v} location={location} anchor={returnAnchor} />
          ))}
        </div>
      )}
      {facts.choices.length > 0 && (
        <details
          className={styles.decisions}
          data-section="choices"
          onToggle={(event) => setChoicesOpen(event.currentTarget.open)}
        >
          <summary>
            <ChevronRight aria-hidden="true" size={14} />
            {facts.choices.length} recorded {facts.choices.length === 1 ? 'choice' : 'choices'}
          </summary>
          <dl>
            {facts.choices.map((choice) => (
              <div key={choice.label + '-' + choice.path}>
                <dt>
                  <code>{choice.path}</code>
                </dt>
                <dd>
                  <span>{choice.label}</span>
                  {choice.values?.map((value) => (
                    <code key={value}>{value}</code>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      {event.audit && (
        <details
          className={styles.facts}
          data-section="facts"
          onToggle={(event) => setFactsOpen(event.currentTarget.open)}
        >
          <summary title="View exact audit facts" aria-label="View exact audit facts">
            <ChevronRight aria-hidden="true" size={14} />
            <span>Details</span>
          </summary>
          {facts.summarized && <p>{event.detail}</p>}
          {factsOpen && <JsonBlock value={event.audit} />}
        </details>
      )}
    </li>
  );
}

export function PullRequestActivityPanel({
  activity,
  ...location
}: { activity: PullRequestActivity[] } & Location) {
  const list = useRef<HTMLOListElement>(null);
  const name = useActorName(
    activity.flatMap((event) => {
      const { by, delegate } = activityFacts(event);
      return [by, delegate];
    }),
    location.projectId
  );
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !activity.length || !window.location.hash) return;
    const [id, ...open] = window.location.hash.slice(1).split(':');
    const target = document.getElementById(id);
    if (target && target.parentElement === list.current) {
      restored.current = true;
      for (const part of target.querySelectorAll<HTMLDetailsElement>('details[data-section]')) {
        part.open = open.includes(part.dataset.section ?? '');
      }
      showEvent(target);
    }
  }, [activity.length]);
  return (
    <section aria-label="Pull request audit trail" className={styles.panel}>
      <header>
        <h2>Activity</h2>
        {activity.length > 0 && (
          <span>
            {activity.length} {activity.length === 1 ? 'event' : 'events · Oldest first'}
          </span>
        )}
        {activity.length > 3 && (
          <button
            type="button"
            onClick={() => showEvent(list.current?.lastElementChild as HTMLElement | null)}
          >
            Jump to latest <ArrowDown size={14} aria-hidden="true" />
          </button>
        )}
      </header>
      {!activity.length ? (
        <p className={styles.empty}>No pull request activity has been recorded.</p>
      ) : (
        <ol ref={list}>
          {activity.map((event) => (
            <ActivityRow key={event.id} event={event} location={location} name={name} />
          ))}
        </ol>
      )}
      {activity.length > 5 && (
        <footer>
          <button
            type="button"
            onClick={() => showEvent(list.current?.firstElementChild as HTMLElement | null)}
          >
            Back to first event <ArrowUp size={14} aria-hidden="true" />
          </button>
        </footer>
      )}
    </section>
  );
}
