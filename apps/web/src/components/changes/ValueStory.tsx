import { Braces, GitCommit, GitPullRequest, Layers } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { AccountAvatar } from '@/components/settings/AccountAvatar';
import { ActionSources } from '@/components/workspace-shell/live/ActionSources';
import { commitActor, commitTitle, historyTime, itemTime } from '@/domain/format/formatters';
import { commitActorIds } from '@/domain/history/historySearch';
import { type ChangeOrigin, originAction, placePath } from '@/domain/project/changeOrigin';
import { historyCommitHref, stateVersionHref } from '@/domain/project/objectLocation';
import { getProjectIdHistoryPath, pullRequestsHref } from '@/domain/project/repoPath';
import { ruleWords, typeWords } from '@/domain/schemas/fieldWords';
import type { SchemaFieldRow } from '@/domain/schemas/schemaFieldEditing';
import { commitSchemaHref, fieldAtBinding, schemaLink } from '@/domain/schemas/schemaReading';
import { useActorName } from '@/hooks/accounts/useActorLabel';
import { useApproval } from '@/hooks/projects/useChangeOrigins';
import { useWorkspaceCommitChanges } from '@/hooks/workspaces/useWorkspaceCommitChanges';
import { ReportedSource } from './ReportedSource';
import styles from './ValueStory.module.css';

const channels: Partial<Record<string, string>> = {
  mcp: 'with an AI app',
  assistant: 'with the T3X assistant',
  import: 'by import',
};

interface ValueStoryProps {
  projectId: string;
  repositoryPath?: string;
  origin: ChangeOrigin;
  /** The rule and its page, when the view already read them. */
  rule?: { field?: SchemaFieldRow; href?: string };
  /** Where the linked commit and rule lead back to. */
  returnTo?: string;
  /** Actions of the view that shows the card, such as the history of the field. */
  children?: ReactNode;
}

/**
 * The story of one value: who gave it, the words that led to it, the rule it follows and the way to
 * each of them. Every view that explains a value shows this card.
 */
export function ValueStory({ origin, ...props }: ValueStoryProps) {
  if (origin.kind === 'commit') return <Story {...props} origin={origin} />;
  return (
    <div className={styles.story}>
      <p className={styles.quiet}>Unchanged for more than 50 commits</p>
      {props.children && <div className={styles.facts}>{props.children}</div>}
    </div>
  );
}

function Story({
  projectId,
  repositoryPath,
  origin: { commit, place, merges, value },
  rule,
  returnTo,
  children,
}: ValueStoryProps & { origin: Extract<ChangeOrigin, { kind: 'commit' }> }) {
  const pathname = usePathname();
  const changes = useWorkspaceCommitChanges(projectId, commit.hash);
  const approval = useApproval(projectId, merges);
  const action = originAction(changes.data, place);
  const confirmer = action?.reportedSource?.confirmation?.actorId;
  const actorName = useActorName([...commitActorIds(commit), confirmer], projectId);
  const who = commitActor(commit, actorName) ?? 'Author not recorded';
  const how = action && channels[action.channel];
  const path = placePath(place);
  const field = rule ? rule.field : fieldAtBinding(changes.data?.schemaReview?.draft, path);
  const shown = repositoryPath && commit.address_number && place.steps.every(isName);
  const statePage = shown ? stateVersionHref(repositoryPath, commit, 'structure', path) : undefined;
  const rulePage =
    rule?.href ??
    (statePage && repositoryPath && commit.branch
      ? commitSchemaHref(
          schemaLink(repositoryPath, commit.branch, new URLSearchParams()),
          commit.address_number || commit.hash,
          statePage,
          path
        )
      : undefined);
  const words = field && [
    typeWords(field),
    field.required ? 'required' : 'optional',
    ...ruleWords(field),
  ];
  return (
    <div className={styles.story}>
      <div className={styles.author}>
        <AccountAvatar name={who.replace(/^@/, '')} size={28} />
        <p>
          <strong>{who}</strong>
          {how && ` ${how}`}
          <time dateTime={commit.committed_at} title={historyTime(commit.committed_at)}>
            {itemTime(commit.committed_at)}
          </time>
        </p>
      </div>
      {action && (
        <>
          <ReportedSource
            action={action}
            projectId={projectId}
            source={action.reportedSource}
            note={action.reportedSource ? action.reason : undefined}
            verifiedBy={confirmer && (actorName(confirmer) ?? confirmer.replace(/^\w+:/, ''))}
          />
          <ActionSources projectId={projectId} action={action} expanded />
        </>
      )}
      {!action && !changes.loading && changes.data?.nextBeforeSequence && (
        <button type="button" onClick={changes.loadMore}>
          Look for the source in earlier edits
        </button>
      )}
      {changes.error && (
        <p className={styles.quiet} role="alert">
          Could not read the recorded source.{' '}
          <button type="button" onClick={changes.retry}>
            Try again
          </button>
        </p>
      )}
      <div className={styles.facts}>
        {words && (
          <p>
            <Braces aria-hidden="true" size={14} />
            <span>
              {rulePage ? (
                <Link prefetch={false} href={rulePage}>
                  Rule
                </Link>
              ) : (
                'Rule'
              )}
              :{' '}
              {words
                .map((word, i) => (i ? word[0].toLowerCase() + word.slice(1) : word))
                .join(', ')}
            </span>
          </p>
        )}
        <p>
          <GitCommit aria-hidden="true" size={14} />
          <Link
            prefetch={false}
            title={commit.hash}
            href={historyCommitHref(
              getProjectIdHistoryPath(projectId, {
                repositoryPath,
                returnTo,
                field: returnTo && path,
              }),
              commit
            )}
          >
            {commitTitle(commit.message, commit.operation_count)}
          </Link>
        </p>
        {approval && (
          <p>
            <GitPullRequest aria-hidden="true" size={14} />
            <Link
              prefetch={false}
              href={pullRequestsHref(projectId, pathname, approval.number, 'overview')}
            >
              Approved in pull request {approval.number}
            </Link>
          </p>
        )}
        {children ??
          (statePage && value !== undefined && (
            <p>
              <Layers aria-hidden="true" size={14} />
              <Link prefetch={false} href={statePage}>
                Open in State
              </Link>
            </p>
          ))}
      </div>
    </div>
  );
}

const isName = (step: string | { key: string }) => typeof step === 'string';
