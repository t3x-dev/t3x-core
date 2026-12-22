import type { AssistantSchemaSettingsView, WorkspaceAuthoringCard } from '@t3x-dev/api-client';
import { ArrowLeft, ChevronRight, GitCommitHorizontal, PencilLine, Search, X } from 'lucide-react';
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { commitTitle, formatDate, shortHash } from '@/domain/format/formatters';
import {
  type CardLabel,
  type CommitCardLocation,
  contentCardLabel,
  inspectCommitHit,
  matchesCard,
  schemaCardLabel,
} from '@/domain/workspaces/cardSearch';
import { useSessionReadEpoch } from '@/hooks/shared/useSession';
import { useCommitCardSearch } from '@/hooks/workspaces/useCommitCardSearch';
import { useWorkspaceCommitChanges } from '@/hooks/workspaces/useWorkspaceCommitChanges';
import styles from './WorkspaceCardSearch.module.css';
import { WorkspaceCommitChangeDetails } from './WorkspaceCommitChangeDetails';

export type DraftCardSearch = {
  content: WorkspaceAuthoringCard[];
  schema: AssistantSchemaSettingsView[];
  onContent: (card: WorkspaceAuthoringCard) => void;
  onSchema: (record: AssistantSchemaSettingsView) => void;
};

type Selection = { hash: string; card: CommitCardLocation };

export function CommittedResult({
  projectId,
  selection,
  onBack,
}: {
  projectId: string;
  selection: Selection;
  onBack?: () => void;
}) {
  const { hash, card } = selection;
  const { data, loading, error, retry } = useWorkspaceCommitChanges(
    projectId,
    hash,
    card.beforeSequence
  );
  const inspection = useMemo(() => data && inspectCommitHit(data, card), [data, card]);
  const back = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => back.current?.focus(), []);
  return (
    <>
      {onBack && (
        <button ref={back} className={styles.back} type="button" onClick={onBack}>
          <ArrowLeft size={14} /> Back to results
        </button>
      )}
      {loading ? (
        <output>Loading card…</output>
      ) : inspection ? (
        <WorkspaceCommitChangeDetails inspection={inspection} />
      ) : (
        <p role="alert">
          {error ?? 'This card is no longer available.'}{' '}
          {error && (
            <button className={styles.back} type="button" onClick={retry}>
              Retry lookup
            </button>
          )}
        </p>
      )}
    </>
  );
}

export function CardResult({
  card,
  terms,
  pathLabel,
  onClick,
}: {
  card: CardLabel;
  terms: string[];
  pathLabel?: string;
  onClick: React.MouseEventHandler<HTMLButtonElement>;
}) {
  const text = card.text.replace(/\s+/g, ' ');
  const lower = text.toLowerCase();
  const term = terms.find((item) => lower.includes(item));
  const index = term ? lower.indexOf(term) : -1;
  const start = Math.max(0, index - 22);
  return (
    <button className={styles.card} type="button" onClick={onClick}>
      <strong>{card.title}</strong>
      {card.path && (
        <code>
          {pathLabel}
          {card.path}
        </code>
      )}
      {text && (
        <span>
          {start > 0 && '…'}
          {term ? (
            <>
              {text.slice(start, index)}
              <mark>{text.slice(index, index + term.length)}</mark>
              {text.slice(index + term.length, index + term.length + 110)}
            </>
          ) : (
            text.slice(0, 130)
          )}
        </span>
      )}
      <ChevronRight size={15} aria-hidden="true" />
    </button>
  );
}

function Results({
  projectId,
  draft,
  query,
}: {
  projectId: string;
  draft: DraftCardSearch;
  query: string;
}) {
  const history = useCommitCardSearch(projectId);
  return (
    <Matches key={query} projectId={projectId} draft={draft} query={query} history={history} />
  );
}

function Matches({
  projectId,
  draft,
  query,
  history,
}: {
  projectId: string;
  draft: DraftCardSearch;
  query: string;
  history: ReturnType<typeof useCommitCardSearch>;
}) {
  const { groups, loading, incomplete, retry } = history;
  const trigger = useRef<HTMLButtonElement>(null);
  const [selected, setSelected] = useState<Selection>();
  useLayoutEffect(() => {
    if (!selected) trigger.current?.focus({ preventScroll: true });
  }, [selected]);
  const terms = useMemo(() => query.toLowerCase().split(/\s+/), [query]);
  const committed = useMemo(
    () =>
      groups
        .map((group) => ({
          ...group,
          cards: group.cards.filter((card) => matchesCard(card, terms)),
        }))
        .filter((group) => group.cards.length),
    [groups, terms]
  );
  const current = useMemo(
    () =>
      [
        ...draft.content.map((card) => ({
          id: JSON.stringify([card.nodeId, card.path]),
          ...contentCardLabel(card),
          open: () => draft.onContent(card),
        })),
        ...draft.schema.map((card) => ({
          id: card.settingsId,
          ...schemaCardLabel(card),
          open: () => draft.onSchema(card),
        })),
      ].filter((card) => matchesCard(card, terms)),
    [draft, terms]
  );
  const count = committed.reduce((sum, group) => sum + group.cards.length, current.length);
  return (
    <>
      {selected && (
        <CommittedResult
          projectId={projectId}
          selection={selected}
          onBack={() => setSelected(undefined)}
        />
      )}
      <section className={styles.results} aria-label="Card search results" hidden={!!selected}>
        <output>
          {count
            ? `${count} matching card${count === 1 ? '' : 's'}`
            : !loading && !incomplete && 'No matching cards'}
          {loading && (count ? ' · Searching commits…' : 'Searching commits…')}
        </output>
        {incomplete && !loading && (
          <p role="alert">
            Some commits could not be searched.{' '}
            <button type="button" onClick={retry}>
              Retry
            </button>
          </p>
        )}
        {!!current.length && (
          <section aria-label="Current draft">
            <h3>
              <PencilLine size={14} /> Current draft <small>Not committed</small>
            </h3>
            {current.map((card) => (
              <CardResult key={card.id} card={card} terms={terms} onClick={card.open} />
            ))}
          </section>
        )}
        {committed.map(({ hash, message, address_number, committed_at, cards }) => (
          <section key={hash} aria-label={`Commit ${shortHash(hash)}`}>
            <h3>
              <GitCommitHorizontal size={15} />{' '}
              <code>
                {address_number && `#${address_number} · `}
                {shortHash(hash)}
              </code>
              <time dateTime={committed_at}>{formatDate(committed_at)}</time>
            </h3>
            <p>{commitTitle(message)}</p>
            {cards.map((card) => (
              <CardResult
                key={JSON.stringify(card.source)}
                card={card}
                terms={terms}
                onClick={(event) => {
                  trigger.current = event.currentTarget;
                  setSelected({ hash, card });
                }}
              />
            ))}
          </section>
        ))}
      </section>
    </>
  );
}

export function WorkspaceCardSearch({
  projectId,
  draft,
  children,
}: {
  projectId: string;
  draft: DraftCardSearch;
  children: ReactNode;
}) {
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const epoch = useSessionReadEpoch();
  return (
    <>
      <div className={styles.bar} data-card-searching={!!query.trim() || undefined}>
        <Search size={16} aria-hidden="true" />
        <input
          ref={input}
          type="search"
          value={query}
          aria-label="Search change cards"
          placeholder="Search cards in draft and commits…"
          onChange={(event) => setQuery(event.target.value)}
        />
        {query && (
          <button
            type="button"
            aria-label="Clear card search"
            onClick={() => {
              setQuery('');
              input.current?.focus();
            }}
          >
            <X size={15} />
          </button>
        )}
      </div>
      {query.trim() ? (
        <Results key={epoch} projectId={projectId} draft={draft} query={query.trim()} />
      ) : (
        children
      )}
    </>
  );
}
