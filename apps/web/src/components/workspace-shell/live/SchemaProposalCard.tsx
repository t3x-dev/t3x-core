import type { WorkspaceChatBlock } from '@t3x-dev/api-client';
import { useContext } from 'react';
import { ChangeCard } from '@/components/changes/ChangeCard';
import { ChangeRow, ChangeRows } from '@/components/changes/ChangeRow';
import { isUndecided, proposalHeadline } from '@/domain/schemas/schemaProposals';
import type { ConversationSurface } from '../WorkspaceShell';
import { LiveDraft } from './LiveDraft';
import styles from './RichMessage.module.css';

const preview = 3;

/** Schema changes proposed in chat. The draft beside the chat is where they are decided. */
export function SchemaProposalCard({
  block,
  visibleTool,
  open,
}: {
  block: Extract<WorkspaceChatBlock, { kind: 'schema' }>;
  visibleTool?: string | null;
  open: ConversationSurface['open'];
}) {
  const draft = useContext(LiveDraft);
  const all = draft?.schema.proposals ?? [];
  // The draft keeps one proposal at a time. A later one takes the place of this one.
  const rows = all.some(({ card }) => card.settingsId === block.settingsId) ? all : [];
  const undecided = rows.filter(isUndecided).length;
  const applied = rows.filter(({ state }) => state === 'applied').length;
  const hidden = rows.length - preview;
  const changes = rows.length ? draft?.changes : undefined;
  return (
    <ChangeCard
      label="Schema proposal"
      stage={undecided ? 'proposed' : applied ? 'draft' : 'earlier'}
      stageLabel={
        !rows.length
          ? 'Schema · Earlier proposal'
          : undecided
            ? 'Schema · Proposed'
            : applied
              ? `Schema · ${applied} of ${rows.length} applied to draft`
              : 'Schema · Declined'
      }
      title={rows.length ? proposalHeadline(rows) : (block.intent ?? 'Schema changes')}
      open={!!changes && visibleTool === changes.id}
      onOpen={changes && ((source) => open(changes, source))}
      proof={undecided ? 'Nothing is applied yet.' : undefined}
      action={
        changes &&
        undecided > 0 && (
          <button
            type="button"
            className={styles.primary}
            onClick={(event) => open(changes, event.currentTarget)}
          >
            Review changes
          </button>
        )
      }
    >
      {!!rows.length && (
        <ChangeRows label="Proposed schema changes" columns={false}>
          {rows.slice(0, preview).map(({ card, path, kind, crumbs, before, after }) => (
            <ChangeRow
              rule
              key={card.settingsId}
              title={path}
              kind={kind}
              crumbs={crumbs}
              before={before}
              after={after}
            />
          ))}
        </ChangeRows>
      )}
      {hidden > 0 && (
        <p className={styles.description}>
          and {hidden} more {hidden === 1 ? 'change' : 'changes'}
        </p>
      )}
    </ChangeCard>
  );
}
