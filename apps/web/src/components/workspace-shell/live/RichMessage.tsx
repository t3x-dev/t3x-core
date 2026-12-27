import type { WorkspaceAuthoringAction, WorkspaceClarification } from '@t3x-dev/api-client';
import { Check, MessageCircleQuestion, Sparkles } from 'lucide-react';
import { lazy, type ReactNode, Suspense, useState } from 'react';
import type { ProposalBlock, Reply } from '@/domain/workspaces/richMessages';
import shell from '../Shell.module.css';
import type { ConversationSurface } from '../WorkspaceShell';
import { actionRange } from './ActivityCard';
import type { LiveTools, ReadTool } from './liveTools';
import {
  applyButton,
  type Proposal,
  ProposalFeedback,
  ProposalScope,
  ProposalWarnings,
  proposalWrite,
} from './ProposalControls';
import { ToolLink } from './ReadCards';
import { ReviewNext } from './ReviewNext';
import styles from './RichMessage.module.css';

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

function Summary({ tool, open }: { tool: ReadTool; open: Open }) {
  return (
    <section aria-label={tool.label} className={styles.block}>
      <h3>
        <tool.icon size={17} data-tone={tool.tone} />
        {tool.label}
      </h3>
      {tool.identity && <p className={styles.identity}>{tool.identity}</p>}
      {tool.summary}
      <ToolLink tool={tool} open={open}>
        View details
      </ToolLink>
    </section>
  );
}

function ProposalCard({
  tool,
  proposal,
  block,
  action,
  open,
  active,
  current,
}: {
  tool: ReadTool;
  current: boolean;
  proposal: Proposal;
  block: ProposalBlock;
  action?: WorkspaceAuthoringAction;
  open: Open;
  active: boolean;
}) {
  const write = proposalWrite(proposal, block);
  if (action)
    return (
      <section aria-label="Proposal receipt" className={styles.block}>
        <h3>
          <Check size={17} data-tone="teal" />
          Saved to draft
        </h3>
        <p className={styles.identity}>{actionRange(action)}</p>
        {tool.summary}
        <div className={styles.actions}>
          <ToolLink tool={tool} open={open} current={current}>
            View save receipt
          </ToolLink>
          <ReviewNext action={action} open={open} />
        </div>
      </section>
    );
  if (write?.phase === 'complete' && write.message) return <output>{write.message}</output>;
  if (
    !active ||
    proposal.transitionId !== block.transitionId ||
    proposal.operationId !== block.operationId
  )
    return (
      <div className={styles.notice}>
        <span>{write?.phase === 'unconfirmed' ? 'Save unconfirmed.' : 'Earlier proposal'}</span>{' '}
        <ToolLink tool={tool} open={open} current={current}>
          Check receipt
        </ToolLink>
      </div>
    );
  const { preview } = proposal;
  return (
    <section aria-label="Proposal preview" className={styles.block}>
      <h3>
        <tool.icon size={17} data-tone="purple" />
        Proposal preview
      </h3>
      {preview && (
        <>
          <p className={styles.identity}>{tool.identity}</p>
          {tool.summary}
          <ProposalScope proposal={proposal} />
          <ProposalWarnings warnings={preview.warnings} />
        </>
      )}
      <ProposalFeedback proposal={proposal} />
      {preview && (
        <div className={styles.actions}>
          <ToolLink tool={tool} open={open}>
            View diff
          </ToolLink>
          {applyButton(proposal)}
        </div>
      )}
    </section>
  );
}

interface AnswerProps {
  messageId?: string;
  visibleTool?: string | null;
  text: string;
  reply: Reply;
  tools: LiveTools;
  open: Open;
  answer?: Answer;
  active: boolean;
  proposal: Proposal;
  saved?: WorkspaceAuthoringAction;
  streaming?: boolean;
  progress?: ReactNode;
}

export function RichMessage({
  messageId,
  visibleTool,
  text,
  reply,
  tools,
  open,
  answer,
  active,
  proposal,
  saved,
  streaming,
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
    <div className={shell.answer} data-workspace-message={messageId} tabIndex={-1}>
      <strong>
        <Sparkles size={17} data-tone="purple" />
        T3X
      </strong>
      {progress}
      {text && text.trim() !== question?.question && (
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
          {streaming ? (
            <p>{text}</p>
          ) : (
            <Suspense fallback={<p>{text}</p>}>
              <Markdown references skipHtml>
                {text}
              </Markdown>
            </Suspense>
          )}
        </div>
      )}
      {question && answer && <Question question={question} {...answer} />}
      {display &&
        block?.kind === 'display' &&
        (block.format === 'preview' ? (
          <Summary tool={display} open={open} />
        ) : (
          <div className={shell.references}>
            <ToolLink tool={display} open={open}>
              <display.icon size={16} data-tone={display.tone} />
              {display.label}
            </ToolLink>
          </div>
        ))}
      {block?.kind === 'proposal' && turn && (
        <ProposalCard
          current={visibleTool === turn.id}
          active={active}
          tool={turn}
          proposal={proposal}
          block={block}
          action={saved}
          open={open}
        />
      )}
      {(unavailable || missing) && (
        <output className={styles.notice}>
          This interaction is unavailable for the selected version.
        </output>
      )}
    </div>
  );
}
