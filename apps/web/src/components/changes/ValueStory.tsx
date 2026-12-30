import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { T3XMark } from '@/components/layout/T3XMark';
import { AccountAvatar } from '@/components/settings/AccountAvatar';
import { ActionSources } from '@/components/workspace-shell/live/ActionSources';
import {
  commitActor,
  commitTitle,
  historyTime,
  itemTime,
  shortHash,
} from '@/domain/format/formatters';
import { commitActorIds } from '@/domain/history/historySearch';
import { type ChangeOrigin, originAction, placePath } from '@/domain/project/changeOrigin';
import { historyCommitHref, stateVersionHref } from '@/domain/project/objectLocation';
import { getProjectIdHistoryPath, pullRequestsHref } from '@/domain/project/repoPath';
import { readerWords } from '@/domain/schemas/fieldWords';
import type { SchemaFieldRow } from '@/domain/schemas/schemaFieldEditing';
import { commitSchemaHref, fieldAtBinding, schemaLink } from '@/domain/schemas/schemaReading';
import { lacksSource } from '@/domain/workspaces/reportedSource';
import { useActorName } from '@/hooks/accounts/useActorLabel';
import { useApproval } from '@/hooks/projects/useChangeOrigins';
import { useWorkspaceCommitChanges } from '@/hooks/workspaces/useWorkspaceCommitChanges';
import { ReportedSource } from './ReportedSource';
import styles from './ValueStory.module.css';

export const channels: Partial<Record<string, string>> = {
  mcp: 'with an AI app',
  assistant: 'with the T3X assistant',
  import: 'by import',
};

export interface StoryPlace {
  projectId: string;
  repositoryPath?: string;
  /** The rule and its page, when the view already read them. */
  rule?: { field?: SchemaFieldRow; href?: string };
  /** Where the linked commit and rule lead back to. */
  returnTo?: string;
  /** Beside the chat, a link must not replace the Workspace. */
  newTab?: boolean;
}

const isName = (step: string | { key: string }) => typeof step === 'string';

/** Everything recorded about one value: its author, words, commit, approval and rule. */
export function useValueStory(
  { projectId, repositoryPath, rule, returnTo, newTab }: StoryPlace,
  origin: ChangeOrigin | undefined
) {
  const pathname = usePathname();
  const found = origin?.kind === 'commit' ? origin : undefined;
  const commit = found?.commit;
  const changes = useWorkspaceCommitChanges(projectId, commit?.hash ?? null);
  const approval = useApproval(projectId, found?.merges ?? []);
  const action = found && originAction(changes.data, found.place);
  const confirmer = action?.reportedSource?.confirmation?.actorId;
  const actorName = useActorName(
    [...commitActorIds(commit), ...commitActorIds(approval?.merge), confirmer],
    projectId
  );
  if (!found || !commit) return undefined;
  const path = placePath(found.place);
  const field = rule ? rule.field : fieldAtBinding(changes.data?.schemaReview?.draft, path);
  const shown = repositoryPath && commit.address_number && found.place.steps.every(isName);
  const statePage = shown ? stateVersionHref(repositoryPath, commit, 'structure', path) : undefined;
  return {
    commit,
    changes,
    action,
    link: { prefetch: false, ...(newTab && { target: '_blank', rel: 'noopener noreferrer' }) },
    who: commitActor(commit, actorName) ?? 'Author not recorded',
    how: action && channels[action.channel],
    verifiedBy: confirmer && (actorName(confirmer) ?? confirmer.replace(/^\w+:/, '')),
    commitHref: historyCommitHref(
      getProjectIdHistoryPath(projectId, { repositoryPath, returnTo, field: returnTo && path }),
      commit
    ),
    approval: approval && {
      by: approval.merge && commitActor(approval.merge, actorName),
      number: approval.number,
      href: pullRequestsHref(projectId, pathname, approval.number, 'overview'),
    },
    stateHref: found.value === undefined ? undefined : statePage,
    rule: field && {
      words: readerWords(field)
        .map((word, i) => (i ? word[0].toLowerCase() + word.slice(1) : word))
        .join(', '),
      href:
        rule?.href ??
        (statePage && repositoryPath && commit.branch
          ? commitSchemaHref(
              schemaLink(repositoryPath, commit.branch, new URLSearchParams()),
              commit.address_number || commit.hash,
              statePage,
              path
            )
          : undefined),
    },
  };
}

export type ValueStoryFacts = NonNullable<ReturnType<typeof useValueStory>>;

/** The words that led to a value. Nothing when a person typed it in T3X. */
export function StorySource({ projectId, story }: { projectId: string; story?: ValueStoryFacts }) {
  const { action, verifiedBy } = story ?? {};
  if (!action || !hasSource(story)) return null;
  return (
    <>
      {action.reportedSource && (
        <ReportedSource
          panel
          action={action}
          projectId={projectId}
          source={action.reportedSource}
          note={action.reason}
          verifiedBy={verifiedBy}
        />
      )}
      <ActionSources projectId={projectId} action={action} expanded />
    </>
  );
}

export const hasSource = (story?: ValueStoryFacts) =>
  !!story?.action && !!(story.action.reportedSource || story.action.generation);

/** T3X holds the whole way of this value: the words, its author and the person who approved it. */
export const isTraced = (story?: ValueStoryFacts) => hasSource(story) && !!story?.approval?.by;

/** Who gave a value, how and when. */
export function StoryBy({
  who,
  how,
  at,
  title,
}: {
  who: string;
  how?: string;
  at: string;
  title?: string;
}) {
  return (
    <div className={styles.author}>
      <AccountAvatar name={who.replace(/^@/, '')} size={20} />
      <p>
        <strong title={title}>{who}</strong>
        {how && ` ${how}`}
        <time dateTime={at} title={historyTime(at)}>
          {itemTime(at)}
        </time>
      </p>
    </div>
  );
}

/** Who gave the value, when, and in which commit. */
export function StoryAuthor({ story }: { story: ValueStoryFacts }) {
  const { who, how, commit, commitHref, action, changes, link } = story;
  return (
    <>
      <StoryBy who={who} how={how} at={commit.committed_at} />
      <Link {...link} title={commit.hash} href={commitHref}>
        {commit.message?.trim()
          ? commitTitle(commit.message)
          : `Commit ${commit.address_number ?? shortHash(commit.hash)}`}
      </Link>
      {action && lacksSource(action, action.reportedSource) && !action.generation && (
        <p className={styles.quiet}>No source given.</p>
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
    </>
  );
}

/** One line of the card: a quiet name, then what it holds. */
export function StoryRow({
  name,
  label,
  children,
}: {
  name: ReactNode;
  /** Names the row as a region, when it speaks for one side of a comparison. */
  label?: string;
  children: ReactNode;
}) {
  const content = (
    <>
      <span className={styles.name}>{name}</span>
      <div className={styles.value}>{children}</div>
    </>
  );
  return label ? (
    <section className={styles.row} aria-label={label}>
      {content}
    </section>
  ) : (
    <div className={styles.row}>{content}</div>
  );
}

/** The person who agreed, and the pull request where they did. */
export function StoryApproval({ approval }: Pick<ValueStoryFacts, 'approval'>) {
  if (!approval) return null;
  return (
    <StoryRow name="Approved by">
      {approval.by}
      <Link prefetch={false} href={approval.href}>
        Pull request {approval.number}
      </Link>
    </StoryRow>
  );
}

export function StoryRule({ story }: { story?: ValueStoryFacts }) {
  const { rule, link } = story ?? {};
  if (!rule) return null;
  return (
    <StoryRow name="Schema">
      {rule.href ? (
        <Link {...link} href={rule.href}>
          {rule.words}
        </Link>
      ) : (
        rule.words
      )}
    </StoryRow>
  );
}

/**
 * The card that explains a value everywhere: the words that led to it on the left, and what T3X
 * recorded about it on the right. A narrow view puts the words on top.
 */
export function StoryCard({
  source,
  actions,
  traced,
  flush,
  children,
}: {
  source?: ReactNode;
  /** Links and actions of the view that shows the card. */
  actions?: ReactNode;
  /** The value isTraced. */
  traced?: boolean;
  /** Fills an opened row, which already has a frame. */
  flush?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={styles.card} data-flush={flush || undefined}>
      <div className={styles.columns}>
        {source && <div className={styles.source}>{source}</div>}
        <div className={styles.rows}>
          {children}
          {(actions || traced) && (
            <div className={styles.actions}>
              {actions}
              {traced && (
                <span className={styles.traced}>
                  <T3XMark size={16} bright />
                  Traced from the words to the approval
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** The story of one value on its own, such as the value selected in State. */
export function ValueStory({
  origin,
  children,
  ...place
}: StoryPlace & {
  origin: ChangeOrigin;
  /** Actions of the view that shows the card, such as the history of the field. */
  children?: ReactNode;
}) {
  const story = useValueStory(place, origin);
  return (
    <StoryCard
      actions={children}
      traced={isTraced(story)}
      source={hasSource(story) && <StorySource projectId={place.projectId} story={story} />}
    >
      <div className={styles.row} data-whole>
        <div className={styles.value}>
          {story ? (
            <StoryAuthor story={story} />
          ) : (
            <p className={styles.quiet}>Unchanged for more than 50 commits</p>
          )}
        </div>
      </div>
      <StoryApproval approval={story?.approval} />
      <StoryRule story={story} />
    </StoryCard>
  );
}
