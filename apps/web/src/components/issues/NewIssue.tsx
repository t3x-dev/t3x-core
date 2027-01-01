import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { readFailure } from '@/components/layout/ApiStatus';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { issueHref, newIssueHref, placeHref, placeName } from '@/domain/project/issues';
import { useIssueViewer } from '@/hooks/projects/useIssueViewer';
import { useNewIssue } from '@/hooks/projects/useProjectIssues';
import styles from './Issues.module.css';

export function NewIssue({
  projectId,
  repositoryPath,
}: {
  projectId: string;
  repositoryPath: string;
}) {
  const router = useRouter();
  const search = useSearchParams();
  const path = search.get('about');
  const about = path ? { path, branch: search.get('on') || 'main' } : undefined;
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const team = useIssueViewer() === 'team';
  const { send, sending, error } = useNewIssue(projectId);
  return (
    <form
      className={styles.form}
      onSubmit={async (event) => {
        event.preventDefault();
        if (!title.trim() || sending) return;
        const issue = await send({ title, body, about });
        if (issue) router.replace(issueHref(repositoryPath, issue.number));
      }}
    >
      {about ? (
        <p className={styles.about}>
          About{' '}
          <Link href={team ? placeHref(repositoryPath, about.path, about.branch) : repositoryPath}>
            {placeName(about.path)}
          </Link>
          {about.branch !== 'main' && ` on ${about.branch}`}.{' '}
          <Link href={newIssueHref(repositoryPath)} replace>
            Make it about the whole project
          </Link>
        </p>
      ) : (
        <p className={`${styles.about} ${styles.quiet}`}>
          About the whole project.
          {team && (
            <>
              {' '}
              To ask about one value, select it in <Link href={repositoryPath}>State</Link> and
              press Raise an issue.
            </>
          )}
        </p>
      )}
      <label>
        Title
        <Input
          autoFocus
          required
          maxLength={200}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label>
        What should change, and why?
        <Textarea
          maxLength={10_000}
          value={body}
          onChange={(event) => setBody(event.target.value)}
        />
      </label>
      {error && (
        <p role="alert" className={styles.error}>
          The issue was not raised. {readFailure(error)}
        </p>
      )}
      <div className={styles.buttons}>
        <Button type="submit" disabled={sending || !title.trim()}>
          {sending ? 'Raising…' : 'Raise issue'}
        </Button>
        <Button asChild variant="ghost">
          <Link href={`${repositoryPath}/community`}>Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
