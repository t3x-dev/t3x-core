import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { readFailure } from '@/components/layout/ApiStatus';
import { ItemList, ItemRow } from '@/components/page/PageLayout';
import views from '@/components/reviews/ProjectReviewsPage.module.css';
import { Button } from '@/components/ui/button';
import { aboutText, type IssueState, issueHref, issueStatus } from '@/domain/project/issues';
import { useActorLabel } from '@/hooks/accounts/useActorLabel';
import { useProjectIssues } from '@/hooks/projects/useProjectIssues';
import styles from './Issues.module.css';

const STATES: { id: IssueState; label: string }[] = [
  { id: 'open', label: 'Open' },
  { id: 'closed', label: 'Done' },
];

/** The issues of a project. Those that wait for an answer come first. */
export function IssueList({
  projectId,
  repositoryPath,
}: {
  projectId: string;
  repositoryPath: string;
}) {
  const pathname = usePathname();
  const search = useSearchParams();
  const state: IssueState = search.get('state') === 'done' ? 'closed' : 'open';
  const before = search.get('before') ?? undefined;
  const { data, error, refetch } = useProjectIssues(projectId, state, before);
  const issues = data?.issues ?? [];
  const label = useActorLabel(
    issues.map(({ author_id }) => author_id),
    projectId
  );
  const href = (next: IssueState, older?: number) => {
    const query = new URLSearchParams();
    if (next === 'closed') query.set('state', 'done');
    if (older) query.set('before', String(older));
    return query.size ? `${pathname}?${query}` : pathname;
  };
  const none = !data?.counts.open && !data?.counts.closed;
  return (
    <section aria-label="Issues" className={styles.list}>
      {(error || !none) && (
        <nav aria-label="Issue states" className={views.states}>
          {STATES.map(({ id, label: name }) => (
            <Link key={id} href={href(id)} aria-current={state === id ? 'page' : undefined}>
              {name} {data && !error ? <span>{data.counts[id]}</span> : null}
            </Link>
          ))}
        </nav>
      )}
      {error ? (
        <div role="alert" className={`${styles.card} ${styles.empty}`}>
          <p>The issues did not load. {readFailure(error)}</p>
          <Button size="sm" variant="outline" onClick={refetch}>
            Try again
          </Button>
        </div>
      ) : !data ? (
        <output className={styles.empty}>Loading issues…</output>
      ) : issues.length ? (
        <ItemList
          label="Issues"
          columns={['Issue', 'About', 'Who', 'Status', 'Time']}
          after={
            (before || data.next_before) && (
              <nav aria-label="Issue pages" className={styles.more}>
                {before ? <Link href={href(state)}>Newest issues</Link> : <span />}
                {data.next_before && <Link href={href(state, data.next_before)}>Older issues</Link>}
              </nav>
            )
          }
        >
          {issues.map((issue) => (
            <ItemRow
              key={issue.number}
              name={issue.title}
              reference={`#${issue.number}`}
              value={aboutText(issue)}
              quiet={!issue.about}
              who={label(issue.author_id)}
              status={issueStatus(issue.status)}
              time={issue.updated_at}
              href={issueHref(repositoryPath, issue.number)}
            />
          ))}
        </ItemList>
      ) : (
        <p className={`${styles.card} ${styles.empty}`}>
          {none
            ? 'No issues yet. Raise one about a value in State, or about the whole project.'
            : state === 'open'
              ? 'Nothing waits for an answer.'
              : 'No issue is done yet.'}
        </p>
      )}
    </section>
  );
}
