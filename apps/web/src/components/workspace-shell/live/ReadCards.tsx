import type { WorkspaceAuthoringCard, WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { ArrowUpRight } from 'lucide-react';
import { type ReactNode, useContext } from 'react';
import { composeDraftChangeCards } from '@/domain/workspaces/composeDraftChanges';
import { previewDraftValue } from '@/domain/workspaces/draftStructure';
import { proposalChanges } from '@/domain/workspaces/proposalChanges';
import { sameDraft } from '@/domain/workspaces/richMessages';
import { useWorkspaceCommitChanges } from '@/hooks/workspaces/useWorkspaceCommitChanges';
import type { Tool } from '../shell';
import { ToolCard } from '../ToolCard';
import { LiveDraft } from './LiveDraft';
import { ProposalList, ProposalSummary } from './ProposalChanges';
import styles from './RichMessage.module.css';

function itemSummary(item: unknown) {
  if (item && typeof item === 'object') {
    for (const [key, value] of Object.entries(item))
      if (['title', 'name', 'label'].includes(key) && typeof value === 'string' && value.trim())
        return value;
  }
  return previewDraftValue(item) || 'Empty value';
}

export function ValueSummary({ value }: { value: unknown }) {
  if (!value || typeof value !== 'object')
    return <p className={styles.value}>{previewDraftValue(value) || 'Empty value'}</p>;
  const list = Array.isArray(value);
  const entries = Object.entries(value);
  if (!entries.length) return <p>{list ? 'No items' : 'Nothing inside'}</p>;
  return (
    <ul className={styles.rows}>
      {entries.slice(0, 3).map(([key, item]) => (
        <li key={key}>
          <span>{list ? Number(key) + 1 : key}</span>
          <p className={styles.value}>
            {list ? itemSummary(item) : previewDraftValue(item) || 'Empty value'}
          </p>
        </li>
      ))}
      {entries.length > 3 && <li>+ {entries.length - 3} more</li>}
    </ul>
  );
}

/** What a chat tool read from a draft. The rows themselves are the shared `ChangeRows`. */
export function DraftChangeList({
  cards,
  compact,
}: {
  cards: WorkspaceAuthoringCard[];
  compact?: boolean;
}) {
  if (compact) return <ProposalSummary cards={cards} />;
  return <ProposalList changes={proposalChanges(cards)} />;
}

export function CommitChanges({ projectId, hash }: { projectId: string; hash: string }) {
  const { data, error, loading, retry } = useWorkspaceCommitChanges(projectId, hash);
  if (error)
    return (
      <p role="alert">
        {error}{' '}
        <button className={styles.link} type="button" onClick={retry}>
          Retry lookup
        </button>
      </p>
    );
  if (loading || !data) return <output>Loading commit…</output>;
  return (
    <>
      <DraftChangeList
        cards={composeDraftChangeCards(data.netDiff, data.base, data.current, data.moves)}
      />
      <details>
        <summary>Commit details</summary>
        <code>{hash}</code>
        <p>{data.committedAt}</p>
      </details>
    </>
  );
}

/** One fixed read. It says so when the draft has moved on since it was opened. */
export function ReadCard({
  title,
  identity,
  view,
  children,
}: {
  title: ReactNode;
  identity?: string;
  view?: WorkspaceAuthoringView;
  children: ReactNode;
}) {
  const live = useContext(LiveDraft);
  const earlier = view && live && !sameDraft(view, live.view);
  return (
    <ToolCard
      title={title}
      note={[identity, earlier && 'An earlier version of this draft'].filter(Boolean).join(' · ')}
    >
      {children}
    </ToolCard>
  );
}

export function ToolLink({
  tool,
  open,
  current,
  children,
}: {
  tool: Tool;
  current?: boolean;
  open: (tool: Tool, source: HTMLButtonElement) => void;
  children?: ReactNode;
}) {
  return (
    <>
      <button
        type="button"
        className={styles.link}
        aria-current={current || undefined}
        onClick={(e) => open(tool, e.currentTarget)}
      >
        {children ?? tool.label}
        {!current && <ArrowUpRight size={15} aria-hidden="true" />}
      </button>
      {current && <span className={styles.viewing}>Viewing</span>}
    </>
  );
}
