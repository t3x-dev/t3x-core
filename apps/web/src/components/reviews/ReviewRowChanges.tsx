import Link from 'next/link';
import { type ReactNode, useMemo } from 'react';
import { PullRequestChangeRows } from '@/components/project/PullRequestChangeRows';
import { changedPlace, ReviewChangeList } from '@/components/workspaces/ReviewChangeList';
import { ReviewSchemaChanges } from '@/components/workspaces/ReviewSchemaChanges';
import { useReviewSources } from '@/components/workspaces/ReviewSources';
import { reviewedSchema } from '@/domain/diff/committedSchemaDiff';
import { pullRequestChanges } from '@/domain/project/pullRequestChanges';
import type { ProjectReview, ReviewChange } from '@/domain/project/reviews';
import { useMergeReview } from '@/hooks/projects/useMergeReview';
import { useRepositoryObjectAddress } from '@/hooks/projects/useRepositoryObjectAddress';
import { useWorkspaceReviewSnapshot } from '@/hooks/workspaces/useWorkspaceReviewSnapshot';
import styles from './ProjectReviewsPage.module.css';

const SHOWN = 5;

interface Props {
  projectId: string;
  repositoryPath?: string;
  review: ProjectReview;
  /** What the list already knows. It holds no changes of a pull request. */
  changes: readonly ReviewChange[];
  href: string;
}

function Changes({ total, href, children }: { total: number; href: string; children: ReactNode }) {
  return (
    <div className={styles.changes}>
      {children}
      {total > SHOWN && (
        <Link className={styles.more} prefetch={false} href={href}>
          Show all {total} changes
        </Link>
      )}
    </div>
  );
}

function PullRequestChanges({ projectId, repositoryPath, review, href }: Props) {
  const { data, error } = useMergeReview(projectId, review.number, review.updated_at);
  const changes = useMemo(
    () => (data ? pullRequestChanges(data.review, data.review.choices ?? {}) : []),
    [data]
  );
  if (error) return <p>The changes could not be compared.</p>;
  if (!data) return <output>Loading changes…</output>;
  const { schema } = data;
  const place = { projectId, repositoryPath };
  if (!changes.length && !schema.total) return <p>No content changes</p>;
  return (
    <Changes total={changes.length + schema.total} href={href}>
      {changes.length > 0 && (
        <PullRequestChangeRows
          label="Changes"
          columns={false}
          projectId={projectId}
          repositoryPath={repositoryPath}
          pullRequest={{
            status: review.status.replace('pr_', ''),
            sourceBranch: review.source_branch ?? '',
            targetBranch: review.branch ?? '',
          }}
          review={data.review}
          changes={changes.slice(0, SHOWN)}
        />
      )}
      <ReviewSchemaChanges
        inside
        {...schema}
        limit={SHOWN}
        base={{ ...place, branch: review.branch ?? '', head: data.review.target_commit_id }}
        proposed={{
          ...place,
          branch: review.source_branch ?? '',
          head: data.review.source_commit_id,
        }}
      />
    </Changes>
  );
}

function DraftChanges({
  projectId,
  repositoryPath,
  review,
  changes,
  href,
  snapshotId,
}: Props & { snapshotId: string }) {
  const workspaceId = review.workspace_id ?? '';
  const { state } = useWorkspaceReviewSnapshot(projectId, workspaceId, snapshotId, 'link');
  const sources = useReviewSources({
    projectId,
    workspaceId,
    actions: state.data?.draft_actions,
    fields: changes.map(changedPlace),
    returnTo: href,
  });
  const { refName: branch, refHead: head } = state.data?.snapshot.review.precondition ?? {};
  const base = branch && head ? { projectId, repositoryPath, branch, head } : undefined;
  const schema = useMemo(() => reviewedSchema(state.data?.schema_review), [state.data]);
  const total = changes.length + schema.total;
  if (!total) return state.loading ? <output>Loading changes…</output> : null;
  return (
    <Changes total={total} href={href}>
      {changes.length > 0 && (
        // The list already knows what changed. The stories follow when the review is read.
        <ReviewChangeList
          label="Changes"
          columns={false}
          changes={changes.slice(0, SHOWN)}
          sources={state.data ? sources : undefined}
          base={base}
        />
      )}
      <ReviewSchemaChanges inside {...schema} limit={SHOWN} base={base} />
    </Changes>
  );
}

function NumberedDraft(props: Props) {
  const { projectId, review, changes, href } = props;
  const { data } = useRepositoryObjectAddress(projectId, 'review', review.number ?? undefined);
  if (data) return <DraftChanges {...props} snapshotId={data.id} />;
  return (
    changes.length > 0 && (
      <Changes total={changes.length} href={href}>
        <ReviewChangeList label="Changes" columns={false} changes={changes.slice(0, SHOWN)} />
      </Changes>
    )
  );
}

/** The changes of one review, with the same rows and cards as the review itself. */
export function ReviewRowChanges(props: Props) {
  return props.review.kind === 'draft' ? (
    <NumberedDraft {...props} />
  ) : (
    <PullRequestChanges {...props} />
  );
}
