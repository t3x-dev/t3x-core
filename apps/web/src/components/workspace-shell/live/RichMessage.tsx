import type { WorkspaceAuthoringAction, WorkspaceClarification } from '@t3x-dev/api-client';
import { Check, MessageCircleQuestion, Sparkles } from 'lucide-react';
import { lazy, type ReactNode, Suspense, useState } from 'react';
import type { Reply } from '@/domain/workspaces/richMessages';
import type { useChatProposal } from '@/hooks/workspaces/useChatProposal';
import shell from '../Shell.module.css';
import type { ConversationSurface } from '../WorkspaceShell';
import type { LiveTools, ReadTool } from './liveTools';
import { actionRange, ToolLink } from './ReadCards';
import styles from './RichMessage.module.css';

const Markdown = lazy(() =>
  import('@/components/workspaces/WorkspaceMessageResponse').then(
    ({ WorkspaceMessageResponse }) => ({ default: WorkspaceMessageResponse })
  )
);

type Open = ConversationSurface['open'];
export type Proposal = ReturnType<typeof useChatProposal>;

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
  id,
  action,
  open,
  active,
}: {
  tool: ReadTool;
  proposal: Proposal;
  id: string;
  action?: WorkspaceAuthoringAction;
  open: Open;
  active: boolean;
}) {
  const write = proposal.write?.id === id ? proposal.write : undefined;
  if (action)
    return (
      <section aria-label="Draft receipt" className={styles.block}>
        <h3>
          <Check size={17} data-tone="teal" />
          Saved to draft
        </h3>
        <p className={styles.identity}>{actionRange(action)}</p>
        {tool.summary}
        <ToolLink tool={tool} open={open}>
          View this change
        </ToolLink>
      </section>
    );
  if (write?.phase === 'complete' && write.message) return <output>{write.message}</output>;
  if (!active || proposal.transitionId !== id)
    return (
      <div className={styles.notice}>
        <span>{write?.phase === 'unconfirmed' ? 'Save unconfirmed.' : 'Earlier proposal'}</span>{' '}
        <ToolLink tool={tool} open={open}>
          Check receipt
        </ToolLink>
      </div>
    );
  const { preview, error } = proposal;
  return (
    <section aria-label="Draft preview" className={styles.block}>
      <h3>
        <tool.icon size={17} data-tone="purple" />
        Draft preview
      </h3>
      {preview && (
        <>
          <p className={styles.identity}>{tool.identity}</p>
          {tool.summary}
          {preview.warnings.map((warning) => (
            <p key={warning}>{warning}</p>
          ))}
          {preview.canApply !== true && <p>Read only. Applying this proposal is unavailable.</p>}
        </>
      )}
      {error && (
        <div role="alert">
          {error}{' '}
          <button className={styles.link} onClick={proposal.retry} type="button">
            Retry preview
          </button>
        </div>
      )}
      {write?.message && (
        <div role="alert">
          {write.phase === 'unconfirmed' && 'Save unconfirmed. '}
          {write.message}
        </div>
      )}
      {proposal.busy ? (
        <output>{write?.phase === 'checking' ? 'Checking save…' : 'Applying to draft…'}</output>
      ) : (
        !preview && !error && !write?.message && <output>Checking proposal…</output>
      )}
      {preview && (
        <div className={styles.actions}>
          <ToolLink tool={tool} open={open}>
            View diff
          </ToolLink>
          {preview.canApply === true && write?.phase !== 'refused' && (
            <button
              type="button"
              className={styles.primary}
              disabled={!proposal.canApply}
              onClick={() => void proposal.apply()}
            >
              {write?.phase === 'unconfirmed' ? 'Retry same save' : 'Apply to draft'}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

interface AnswerProps {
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
          active && block.transitionId === proposal.transitionId ? proposal.preview : undefined,
          saved
        )
      : undefined;
  const question = active && block?.kind === 'input' ? block.question : undefined;
  const unavailable = reply.unavailable || (block?.kind === 'display' && !display);
  return (
    <div className={shell.answer}>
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
          active={active}
          tool={turn}
          proposal={proposal}
          id={block.transitionId}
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
