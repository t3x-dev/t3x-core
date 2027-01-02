import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { T3XMark } from '@/components/layout/T3XMark';
import { Slot } from '@/components/schemas/SchemaLevel';
import { AccountAvatar } from '@/components/settings/AccountAvatar';
import { Person } from '@/components/shared/Person';
import { When } from '@/components/shared/When';
import { ActionSources } from '@/components/workspace-shell/live/ActionSources';
import { commitActor, commitTitle, shortHash } from '@/domain/format/formatters';
import { commitActorIds } from '@/domain/history/historySearch';
import { type ChangeOrigin, originAction, placePath } from '@/domain/project/changeOrigin';
import { historyCommitHref, stateVersionHref } from '@/domain/project/objectLocation';
import { getProjectIdHistoryPath, pullRequestsHref } from '@/domain/project/repoPath';
import { readerWords } from '@/domain/schemas/fieldWords';
import { fitsWords, valueFits, valueWarns } from '@/domain/schemas/ruleLines';
import { ruleProposal } from '@/domain/schemas/ruleOrigin';
import type { SchemaFieldRow } from '@/domain/schemas/schemaFieldEditing';
import {
  bindingFields,
  commitSchemaHref,
  fieldAtBinding,
  schemaLink,
} from '@/domain/schemas/schemaReading';
import { ruleLevel, schemaLevels } from '@/domain/schemas/schemaRestrictions';
import { lacksSource } from '@/domain/workspaces/reportedSource';
import { useActorName, useAppNames } from '@/hooks/accounts/useActorLabel';
import { useApproval } from '@/hooks/projects/useChangeOrigins';
import { useWorkspaceCommitChanges } from '@/hooks/workspaces/useWorkspaceCommitChanges';
import { KeptWords, RemoveWords } from './KeptWords';
import { ReportedSource } from './ReportedSource';
import { SourceBox } from './SourceBox';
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
  /** The story tells about a rule of the schema, not about a value. */
  aboutRule?: boolean;
}

const isName = (step: string | { key: string }) => typeof step === 'string';

/** Everything recorded about one value: its author, words, commit, approval and rule. */
export function useValueStory(
  { projectId, repositoryPath, rule, returnTo, newTab, aboutRule }: StoryPlace,
  origin: ChangeOrigin | undefined
) {
  const pathname = usePathname();
  const found = origin?.kind === 'commit' ? origin : undefined;
  const commit = found?.commit;
  const changes = useWorkspaceCommitChanges(projectId, commit?.hash ?? null);
  const approval = useApproval(projectId, found?.merges ?? []);
  const action = found && !aboutRule ? originAction(changes.data, found.place) : undefined;
  const confirmer = action?.reportedSource?.confirmation?.actorId;
  const actorName = useActorName(
    [...commitActorIds(commit), ...commitActorIds(approval?.merge), confirmer],
    projectId
  );
  const [app] = useAppNames(action && [action], projectId);
  if (!found || !commit) return undefined;
  const path = placePath(found.place);
  const proposal = aboutRule ? ruleProposal(changes.data?.schemaCards, path) : undefined;
  const field =
    aboutRule || rule ? rule?.field : fieldAtBinding(changes.data?.schemaReview?.draft, path);
  const shown =
    !aboutRule && repositoryPath && commit.address_number && found.place.steps.every(isName);
  const statePage = shown ? stateVersionHref(repositoryPath, commit, 'structure', path) : undefined;
  const draft = changes.data?.schemaReview?.draft;
  const level =
    field && draft?.definition
      ? schemaLevels(draft.definition, bindingFields(draft).rows).get(field.path)
      : undefined;
  return {
    commit,
    changes,
    action,
    path,
    link: { prefetch: false, ...(newTab && { target: '_blank', rel: 'noopener noreferrer' }) },
    who: commitActor(commit, actorName) ?? 'Author not recorded',
    whoId: (commit.committed_by ?? commit.decided_by)?.id,
    projectId,
    how: proposal ? channels.assistant : app ? `with ${app}` : action && channels[action.channel],
    /** The reason the AI gave for a rule. The words of the chat are not recorded with it. */
    note: proposal?.settings.intent,
    aboutRule,
    verifiedBy: confirmer && (actorName(confirmer) ?? confirmer.replace(/^\w+:/, '')),
    commitHref: historyCommitHref(
      getProjectIdHistoryPath(projectId, {
        repositoryPath,
        returnTo,
        field: aboutRule ? undefined : returnTo && path,
      }),
      commit
    ),
    approval: approval && {
      by: approval.merge && commitActor(approval.merge, actorName),
      byId: (approval.merge?.committed_by ?? approval.merge?.decided_by)?.id,
      at: approval.merge?.committed_at,
      number: approval.number,
      href: pullRequestsHref(projectId, pathname, approval.number, 'overview'),
    },
    stateHref: found.value === undefined ? undefined : statePage,
    rule: field && {
      level,
      field,
      // The rule is about the whole list, so one item of it cannot fit or break it.
      value: found.place.item === undefined ? found.value : undefined,
      words: readerWords(field)
        // A name such as YYYY-MM-DD keeps its letters.
        .map((word, i) =>
          i && !/^[A-Z]{2}/.test(word) ? word[0].toLowerCase() + word.slice(1) : word
        )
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
  const { action, verifiedBy, note } = story ?? {};
  if (note) return <SourceBox panel kind="chat" name="Chat in T3X" note={note} />;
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
      <ActionSources projectId={projectId} action={action} place={story?.path} expanded panel />
      {story && action.wordsRemovable && (
        <RemoveWords
          projectId={projectId}
          commit={story.commit.hash}
          action={action}
          onRemoved={story.changes.reload}
        />
      )}
    </>
  );
}

export const hasSource = (story?: ValueStoryFacts) =>
  !!(story?.note || story?.action?.reportedSource || story?.action?.generation);

/** T3X holds the whole way of this value: the words, its author and the person who approved it. */
export const isTraced = (story?: ValueStoryFacts) =>
  hasSource(story) &&
  !story?.note &&
  !!story?.approval?.by &&
  (story.action?.words ?? 'same') === 'same';

/** Who gave a value, how and when. */
export function StoryBy({
  who,
  id,
  projectId,
  how,
  at,
  title,
}: {
  who: string;
  /** The recorded identity, which leads to the page of the person. */
  id?: string;
  projectId?: string;
  how?: string;
  at: string;
  title?: string;
}) {
  return (
    <div className={styles.author}>
      <AccountAvatar name={who.replace(/^@/, '')} size={20} />
      <p>
        <strong title={title}>
          <Person id={id} projectId={projectId} name={who} />
        </strong>
        {how && ` ${how}`}
        <When at={at} />
      </p>
    </div>
  );
}

/** Who gave the value, when, and in which commit. */
export function StoryAuthor({ story }: { story: ValueStoryFacts }) {
  const { who, whoId, projectId, how, commit, commitHref, action, changes, link, aboutRule } =
    story;
  return (
    <>
      <StoryBy who={who} id={whoId} projectId={projectId} how={how} at={commit.committed_at} />
      <Link {...link} title={commit.hash} href={commitHref}>
        {commit.message?.trim() || commit.changed_paths
          ? commitTitle(commit.message, undefined, commit.changed_paths)
          : `Commit ${commit.address_number ?? shortHash(commit.hash)}`}
      </Link>
      {action &&
        lacksSource(action, action.reportedSource) &&
        !action.generation &&
        (action.words ? (
          <KeptWords action={action} projectId={projectId ?? ''} />
        ) : (
          <p className={styles.quiet}>No source given.</p>
        ))}
      {!action && !aboutRule && !changes.loading && changes.data?.nextBeforeSequence && (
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
  // A branch can have a long name, which then stands above the value.
  const long = (typeof name === 'string' && name.length > 20) || undefined;
  const content = (
    <>
      <span className={styles.name}>{name}</span>
      <div className={styles.value}>{children}</div>
    </>
  );
  return label ? (
    <section className={styles.row} data-long={long} aria-label={label}>
      {content}
    </section>
  ) : (
    <div className={styles.row} data-long={long}>
      {content}
    </div>
  );
}

/** The person who merged the value, and the pull request where they did. */
export function StoryApproval({
  approval,
  projectId,
}: Pick<ValueStoryFacts, 'approval'> & { projectId?: string }) {
  if (!approval) return null;
  return (
    <StoryRow name="Merged by">
      <span>
        {approval.by && <Person id={approval.byId} projectId={projectId} name={approval.by} />}
        {approval.at && (
          <>
            {' · '}
            <When at={approval.at} />
          </>
        )}
      </span>
      <Link prefetch={false} href={approval.href}>
        Pull request {approval.number}
      </Link>
    </StoryRow>
  );
}

export function StoryRule({
  story,
  value,
}: {
  story?: ValueStoryFacts;
  /** The value to hold against the rule. Without one, the card shows only the rule. */
  value: unknown;
}) {
  const { rule, link } = story ?? {};
  if (!rule) return null;
  const fits = valueFits(rule.field, value);
  const warns = fits && valueWarns(rule.field, value);
  return (
    <StoryRow name="Schema">
      <div className={styles.guard} data-fits={warns ? 'warns' : fits} data-level={rule.level}>
        <div>
          <Slot level={rule.level && ruleLevel(rule.level)} fits={fits}>
            {rule.href ? (
              <Link {...link} href={rule.href}>
                {rule.words}
              </Link>
            ) : (
              rule.words
            )}
          </Slot>
          {fits !== undefined && (
            <span className={styles.fits}>
              {warns
                ? 'Gives a warning'
                : fits
                  ? `✓ ${fitsWords(rule.field)}`
                  : `✕ Does not fit${rule.level === 'free' ? ', only a warning' : ''}`}
            </span>
          )}
        </div>
      </div>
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
                  Traced from the words to the merge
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
  drafted,
  rows,
  flush,
  children,
  ...place
}: StoryPlace & {
  origin: ChangeOrigin;
  /** The value in this person's draft, where it differs. The rule is held against what they see. */
  drafted?: { after?: unknown };
  /** What only this view knows. */
  rows?: ReactNode;
  /** Fills a card or an opened row, which already has a frame. */
  flush?: boolean;
  /** Actions of the view that shows the card, such as the history of the field. */
  children?: ReactNode;
}) {
  const story = useValueStory(place, origin);
  const committed = story?.rule?.value;
  const author = story ? (
    <StoryAuthor story={story} />
  ) : (
    <p className={styles.quiet}>
      {place.aboutRule ? 'An earlier commit' : 'Unchanged for more than 50 commits'}
    </p>
  );
  return (
    <StoryCard
      flush={flush}
      actions={children}
      traced={isTraced(story)}
      source={hasSource(story) && <StorySource projectId={place.projectId} story={story} />}
    >
      {place.aboutRule ? (
        <StoryRow name="Set by">{author}</StoryRow>
      ) : (
        <div className={styles.row} data-whole>
          <div className={styles.value}>{author}</div>
        </div>
      )}
      <StoryApproval approval={story?.approval} projectId={place.projectId} />
      {rows}
      <StoryRule
        story={story}
        value={drafted && committed !== undefined ? drafted.after : committed}
      />
    </StoryCard>
  );
}
