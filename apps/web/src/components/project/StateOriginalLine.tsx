'use client';

import type { ProjectOriginal } from '@t3x-dev/api-client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import issueStyles from '@/components/issues/Issues.module.css';
import { readFailure } from '@/components/layout/ApiStatus';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { pullRequestChanges } from '@/domain/project/pullRequestChanges';
import type { ApiPullRequestMergeReview } from '@/domain/project/pullRequestMergeReview';
import { pullRequestsHref } from '@/domain/project/repoPath';
import { useProjectOriginal, useSendToOriginal } from '@/hooks/projects/useProjectOriginal';
import { PullRequestChangeRows } from './PullRequestChangeRows';
import styles from './StateLine.module.css';

const SHOWN = 8;

/** Leads from the changes of a copy to a pull request in the project it came from. */
export function StateOriginalLine({ projectId, head }: { projectId: string; head: string }) {
  const { data } = useProjectOriginal(projectId, head);
  const [open, setOpen] = useState(false);
  if (!data?.changes) return null;
  const { name, changes, pull_request: number, up_to_date: sent } = data;
  const pull = number && pullRequestsHref('', `/${name}`, number);
  return (
    <section aria-label="Changes for the original" className={styles.line}>
      <p>
        <strong>{`${changes} ${changes === 1 ? 'change' : 'changes'}`}</strong>{' '}
        {sent
          ? `${changes === 1 ? 'waits' : 'wait'} in pull request #${number} of ${name}.`
          : number
            ? `for ${name}. Pull request #${number} does not have everything yet.`
            : `${changes === 1 ? 'is' : 'are'} not in ${name} yet.`}
      </p>
      {sent && pull ? (
        <Button asChild size="sm" variant="canvas-outline">
          <Link href={pull}>Open pull request #{number}</Link>
        </Button>
      ) : (
        <Button size="sm" variant="canvas-outline" onClick={() => setOpen(true)}>
          {number ? `Add to pull request #${number}` : 'Send as pull request'}
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[640px]">
          <SendChanges projectId={projectId} head={head} original={data} />
        </DialogContent>
      </Dialog>
    </section>
  );
}

function SendChanges({
  projectId,
  head,
  original: { name, pull_request: number },
}: {
  projectId: string;
  head: string;
  original: ProjectOriginal;
}) {
  const router = useRouter();
  const { data, error: unread } = useProjectOriginal(projectId, head, true);
  const { send, sending, error } = useSendToOriginal(projectId);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const changes = useMemo(
    () =>
      data?.review
        ? pullRequestChanges(data.review as Pick<ApiPullRequestMergeReview, 'nodes' | 'changes'>)
        : [],
    [data]
  );
  return (
    <form
      className={issueStyles.form}
      onSubmit={async (event) => {
        event.preventDefault();
        if (!title.trim() || sending) return;
        const sent = await send({ title, description });
        if (sent) router.push(pullRequestsHref('', `/${sent.name}`, sent.number));
      }}
    >
      <DialogHeader>
        <DialogTitle>
          {number ? `Add to pull request #${number}` : `Send your changes to ${name}`}
        </DialogTitle>
        <DialogDescription>
          Everyone can read them there. The people of {name} decide whether to merge them.
        </DialogDescription>
      </DialogHeader>
      {unread ? (
        <p role="alert" className={issueStyles.error}>
          Your changes did not load. {readFailure(unread)}
        </p>
      ) : !data ? (
        <output>Loading your changes…</output>
      ) : (
        <PullRequestChangeRows
          label="Your changes"
          columns={false}
          projectId={projectId}
          pullRequest={{ status: 'open', sourceBranch: 'main', targetBranch: 'main' }}
          review={null}
          changes={changes.slice(0, SHOWN)}
        />
      )}
      {changes.length > SHOWN && <p>And {changes.length - SHOWN} more.</p>}
      <label>
        {number ? 'What did you change?' : 'Title'}
        <Input
          required
          maxLength={200}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      {!number && (
        <label>
          Why is this better?
          <Textarea
            maxLength={10_000}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
      )}
      {error !== undefined && (
        <p role="alert" className={issueStyles.error}>
          Your changes were not sent. {readFailure(error)}
        </p>
      )}
      <div className={issueStyles.buttons}>
        <Button type="submit" disabled={sending || !title.trim() || !data}>
          {sending ? 'Sending…' : number ? 'Add changes' : 'Send pull request'}
        </Button>
      </div>
    </form>
  );
}
