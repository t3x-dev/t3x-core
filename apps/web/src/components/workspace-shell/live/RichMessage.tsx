import type { WorkspaceAuthoringAction, WorkspaceClarification } from '@t3x-dev/api-client';
import { MessageCircleQuestion } from 'lucide-react';
import { lazy, type ReactNode, Suspense, useContext, useMemo, useState } from 'react';
import { ChangeCard } from '@/components/changes/ChangeCard';
import { T3XMark } from '@/components/layout/T3XMark';
import { shortHash } from '@/domain/format/formatters';
import { copyableReply } from '@/domain/workspaces/chatCopy';
import type { ReplyTarget } from '@/domain/workspaces/chatReferences';
import type { ChatScope, ProposalBlock, Reply } from '@/domain/workspaces/richMessages';
import { useReplyResult } from '@/hooks/workspaces/useWorkspaceReply';
import shell from '../Shell.module.css';
import type { ConversationSurface } from '../WorkspaceShell';
import { CommitLink } from './Continuation';
import { DraftCommitCard } from './DraftCommitCard';
import { LiveDraft } from './LiveDraft';
import type { LiveTools, ReadTool } from './liveTools';
import { MessageActions } from './MessageActions';
import { ProposalHeadline, ProposalSummary } from './ProposalChanges';
import {
  applyButton,
  type Proposal,
  ProposalFeedback,
  ProposalScope,
  ProposalWarnings,
  proposalWrite,
} from './ProposalControls';
import { PullRequestCard } from './PullRequestCard';
import { ToolLink } from './ReadCards';
import { ReviewNext } from './ReviewNext';
import styles from './RichMessage.module.css';
import { SchemaProposalCard } from './SchemaProposalCard';

const Markdown = lazy(() =>
  import('@/components/workspaces/WorkspaceMessageResponse').then(
    ({ WorkspaceMessageResponse }) => ({ default: WorkspaceMessageResponse })
  )
);

type Open = ConversationSurface['open'];

interface Answer {
  value: string;
  setValue: (value: string) => void;
  choose: (value: string) => void;
}

function Question({
  question,
  value,
  setValue,
  choose,
}: Answer & {
  question: WorkspaceClarification;
}) {
  const options = new Set(question.options);
  if (question.deferLabel) options.add(question.deferLabel);
  return (
    <section aria-label="Clarification" className={styles.block}>
      <h3>
        <MessageCircleQuestion size={17} data-tone="purple" />
        {question.question}
      </h3>
      {!!options.size && (
        <div className={styles.choices}>
          {Array.from(options).map((option) => (
            <button type="button" key={option} onClick={() => choose(option)}>
              {option}
            </button>
          ))}
        </div>
      )}
      <form
        className={styles.reply}
        onSubmit={(event) => {
          event.preventDefault();
          if (value.trim()) choose(value.trim());
        }}
      >
        <input
          value={value}
          onChange={(event) => setValue(event.target.value)}
          aria-label="Your answer"
          placeholder={options.size ? 'Or write an answer' : 'Write an answer'}
        />
        <button className={styles.link} disabled={!value.trim()} type="submit">
          Use answer
        </button>
      </form>
    </section>
  );
}

function Summary({ tool, open, current }: { tool: ReadTool; open: Open; current: boolean }) {
  return (
    <section aria-label={tool.label} className={styles.block} data-open={current || undefined}>
      <h3>
        <button
          type="button"
          aria-current={current || undefined}
          onClick={(event) => open(tool, event.currentTarget)}
        >
          {tool.label}
        </button>
      </h3>
      {tool.identity && <p className={styles.identity}>{tool.identity}</p>}
      {tool.summary}
    </section>
  );
}

/** A proposal that is not in the current Draft. It was committed, or it was never applied. */
function EarlierProposal({
  scope,
  block,
  tool,
  open,
  current,
  unconfirmed,
  children,
}: {
  scope?: ChatScope;
  block: ProposalBlock;
  tool: ReadTool;
  open: Open;
  current: boolean;
  unconfirmed?: boolean;
  /** What to show while no commit holds this change. */
  children?: ReactNode;
}) {
  const { operationId, transitionId } = block;
  const target = useMemo<ReplyTarget>(
    () => ({ kind: 'turn', operationId, transitionId }),
    [operationId, transitionId]
  );
  const { changes, commit } = useReplyResult(
    scope?.projectId ?? '',
    scope?.workspaceId ?? '',
    target
  );
  const draft = useContext(LiveDraft);
  if (!changes || !commit)
    return children ? (
      children
    ) : (
      <div className={styles.notice}>
        <span>{unconfirmed ? 'Save unconfirmed.' : 'Earlier proposal'}</span>{' '}
        <ToolLink tool={tool} open={open} current={current}>
          {unconfirmed ? 'Check whether it was saved' : 'See what it proposed'}
        </ToolLink>
      </div>
    );
  return (
    <ChangeCard
      label="Committed change"
      stage="committed"
      meta={<code title={commit.hash}>{shortHash(commit.hash)}</code>}
      open={current}
      title={<ProposalHeadline cards={changes.cards} />}
      onOpen={(source) => open(tool, source)}
      action={draft && <CommitLink candidate={draft.candidate} hash={commit.hash} />}
    >
      <ProposalSummary cards={changes.cards} />
    </ChangeCard>
  );
}

function ProposalCard({
  scope,
  tool,
  proposal,
  block,
  action,
  open,
  active,
  current,
  showing,
  answered,
}: {
  scope?: ChatScope;
  tool: ReadTool;
  current: boolean;
  showing?: string | null;
  answered?: boolean;
  proposal: Proposal;
  block: ProposalBlock;
  action?: WorkspaceAuthoringAction;
  open: Open;
  active: boolean;
}) {
  const draft = useContext(LiveDraft);
  const write = proposalWrite(proposal, block);
  if (action) {
    const saved = (
      <ChangeCard
        label="Saved change"
        stage="draft"
        open={current}
        title={tool.headline ?? 'Saved changes'}
        onOpen={(source) => open(tool, source)}
        action={<ReviewNext action={action} open={open} showing={showing} answered={answered} />}
      >
        {tool.summary}
      </ChangeCard>
    );
    // The Draft no longer lists this save after its commit.
    if (!draft || draft.view.actions.some(({ actionId }) => actionId === action.actionId))
      return saved;
    return (
      <EarlierProposal scope={scope} block={block} tool={tool} open={open} current={current}>
        {saved}
      </EarlierProposal>
    );
  }
  if (write?.phase === 'complete' && write.message) return <output>{write.message}</output>;
  if (
    !active ||
    proposal.transitionId !== block.transitionId ||
    proposal.operationId !== block.operationId
  )
    return (
      <EarlierProposal
        scope={scope}
        block={block}
        tool={tool}
        open={open}
        current={current}
        unconfirmed={write?.phase === 'unconfirmed'}
      />
    );
  const { preview } = proposal;
  return (
    <ChangeCard
      label="Proposal preview"
      stage="proposed"
      open={current}
      title={preview ? tool.headline : 'Proposal preview'}
      notice={
        <>
          {preview && <ProposalWarnings brief warnings={preview.warnings} />}
          <ProposalFeedback proposal={proposal} />
        </>
      }
      proof={preview && <ProposalScope proposal={proposal} />}
      onOpen={preview && ((source) => open(tool, source))}
      action={preview && applyButton(proposal)}
    >
      {preview && tool.summary}
    </ChangeCard>
  );
}

interface AnswerProps {
  messageId?: string;
  visibleTool?: string | null;
  showing?: string | null;
  /** Another card holds the main button now. */
  answered?: boolean;
  text: string;
  reply: Reply;
  tools: LiveTools;
  open: Open;
  answer?: Answer;
  active: boolean;
  proposal: Proposal;
  saved?: WorkspaceAuthoringAction;
  streaming?: boolean;
  /** The newest message keeps its actions in view. */
  last?: boolean;
  progress?: ReactNode;
}

// Earlier replies stored this sentence in place of an explanation. The card already says it.
const placeholder = 'Proposed draft changes.';

export function RichMessage({
  messageId,
  visibleTool,
  showing,
  answered,
  text,
  reply,
  tools,
  open,
  answer,
  active,
  proposal,
  saved,
  streaming,
  last,
  progress,
}: AnswerProps) {
  const [missing, setMissing] = useState(false);
  const block = reply.block;
  const display = block?.kind === 'display' ? tools.display(block.target, reply) : undefined;
  const turn =
    block?.kind === 'proposal'
      ? tools.proposal(
          block,
          active &&
            block.transitionId === proposal.transitionId &&
            block.operationId === proposal.operationId
            ? proposal.preview
            : undefined,
          saved
        )
      : undefined;
  const question = active && block?.kind === 'input' ? block.question : undefined;
  const unavailable = reply.unavailable || (block?.kind === 'display' && !display);
  return (
    <div
      className={shell.answer}
      data-workspace-message={messageId}
      data-streaming={streaming || undefined}
      tabIndex={-1}
    >
      <strong>
        <T3XMark size={16} />
        <span className="sr-only">T3X</span>
      </strong>
      {progress}
      {text && text.trim() !== question?.question && !(turn && text === placeholder) && (
        <div
          className={styles.markdown}
          onClickCapture={(event) => {
            if (!(event.target instanceof Element)) return;
            const anchor = event.target.closest<HTMLButtonElement>(
              'button[data-workspace-reference]'
            );
            if (!anchor) return;
            event.preventDefault();
            event.stopPropagation();
            const tool = tools.reference(anchor.dataset.workspaceReference ?? '', reply, turn);
            setMissing(!tool);
            if (tool) open(tool, anchor);
          }}
        >
          <Suspense fallback={<p>{text}</p>}>
            <Markdown references live={streaming} skipHtml>
              {text}
            </Markdown>
          </Suspense>
        </div>
      )}
      {question && answer && <Question question={question} {...answer} />}
      {display &&
        block?.kind === 'display' &&
        (block.format === 'preview' ? (
          <Summary tool={display} open={open} current={visibleTool === display.id} />
        ) : (
          <div className={shell.references}>
            <ToolLink tool={display} open={open} current={visibleTool === display.id}>
              <display.icon size={16} data-tone={display.tone} />
              {display.label}
            </ToolLink>
          </div>
        ))}
      {block?.kind === 'proposal' && turn && (
        <ProposalCard
          scope={reply.subject}
          current={visibleTool === turn.id}
          showing={showing}
          answered={answered}
          active={active}
          tool={turn}
          proposal={proposal}
          block={block}
          action={saved}
          open={open}
        />
      )}
      {block?.kind === 'schema' && (
        <SchemaProposalCard block={block} visibleTool={visibleTool} open={open} />
      )}
      {block?.kind === 'draft_commit' && <DraftCommitCard block={block} active={active} />}
      {block?.kind === 'pull_request' && reply.subject && (
        <PullRequestCard projectId={reply.subject.projectId} block={block} active={active} />
      )}
      {(unavailable || missing) && (
        <output className={styles.notice}>
          This interaction is unavailable for the selected version.
        </output>
      )}
      {!streaming && text && text !== placeholder && (
        <MessageActions text={copyableReply(text)} last={last} />
      )}
    </div>
  );
}
