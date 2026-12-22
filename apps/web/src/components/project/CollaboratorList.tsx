'use client';

import { Bot, Server, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import {
  type Collaborator,
  type Contribution,
  contributionLimit,
} from '@/domain/project/community';
import { useCommunityContributions } from '@/hooks/projects/useCommunityContributions';
import styles from './ProjectCommunityTab.module.css';

function ContributionLink({ item }: { item: Contribution }) {
  return (
    <Link
      id={'contribution-' + item.id}
      prefetch={false}
      className={styles.contribution}
      href={item.href}
      aria-label={item.label + ' ' + item.title}
      title={item.title}
    >
      <span>{item.label}</span>
      <span>{item.title}</span>
    </Link>
  );
}

function RecentWork({
  items,
  loading,
  failed,
}: {
  items: Contribution[];
  loading: boolean;
  failed: boolean;
}) {
  if (!items.length) return loading ? '…' : failed ? '—' : 'No recent matches';
  return (
    <>
      {items.slice(0, 2).map((item) => (
        <ContributionLink item={item} key={item.id} />
      ))}
      {items.length > 2 && (
        <details className={styles.extra}>
          <summary>
            <span>{items.length - 2} more</span>
            <span>Show less</span>
          </summary>
          {items.slice(2).map((item) => (
            <ContributionLink item={item} key={item.id} />
          ))}
        </details>
      )}
    </>
  );
}

function Identity({ person }: { person: Collaborator }) {
  const { principal, name } = person;
  const Icon = principal.kind === 'agent' ? Bot : principal.kind === 'service' ? Server : UserRound;
  return (
    <div className={styles.identity}>
      <Icon size={16} aria-hidden="true" />
      <div>
        <strong>{name}</strong>
        {principal.kind !== 'human' && (
          <span>{principal.kind === 'agent' ? 'Agent' : 'Service'}</span>
        )}
        {person.duplicateName && name !== principal.principal_id && (
          <code>{principal.principal_id}</code>
        )}
      </div>
    </div>
  );
}

export function CollaboratorList({
  people,
  projectId,
  pathname,
  membersPending,
  membersFailed,
}: {
  people: Map<string, Collaborator>;
  projectId: string;
  pathname: string;
  membersPending: boolean;
  membersFailed: boolean;
}) {
  const { records, loading, failed } = useCommunityContributions(
    projectId,
    pathname,
    people.size > 0
  );
  const table = useRef<HTMLTableElement>(null);
  const restored = useRef(false);
  useEffect(() => {
    if (
      restored.current ||
      loading ||
      membersPending ||
      !window.location.hash.startsWith('#contribution-')
    )
      return;
    const target = document.getElementById(window.location.hash.slice(1));
    if (!target || !table.current?.contains(target)) return;
    restored.current = true;
    const details = target.closest('details');
    if (details) details.open = true;
    target.scrollIntoView?.({ block: 'nearest' });
    target.focus({ preventScroll: true });
  }, [loading, membersPending]);
  return (
    <>
      {failed.length > 0 && (
        <p className={styles.message} role="alert">
          Could not load {failed.join(' or ')}. Recent contributions may be incomplete.
        </p>
      )}
      <table ref={table} className={styles.people} aria-label="Repository collaborators">
        <thead>
          <tr>
            <th scope="col">Collaborator</th>
            <th scope="col">Namespace role</th>
            <th scope="col">Project guest role</th>
            <th scope="col">
              Recent contributions{' '}
              <small>
                Latest {contributionLimit} PRs and {contributionLimit} commits
              </small>
            </th>
          </tr>
        </thead>
        <tbody>
          {[...people.entries()].map(([id, person]) => (
            <tr key={id}>
              <th scope="row">
                <Identity person={person} />
              </th>
              <td>
                {person.namespaceRole ??
                  (membersPending ? '…' : membersFailed ? 'Unavailable' : '—')}
              </td>
              <td>{person.guestRole ?? '—'}</td>
              <td>
                <RecentWork
                  items={records.get(id) ?? []}
                  loading={loading}
                  failed={failed.length > 0}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
