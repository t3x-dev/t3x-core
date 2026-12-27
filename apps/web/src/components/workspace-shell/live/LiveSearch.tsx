import { GitCommitHorizontal } from 'lucide-react';
import { useContext, useMemo, useState } from 'react';
import { CardResult } from '@/components/workspaces/WorkspaceCardSearch';
import cards from '@/components/workspaces/WorkspaceCardSearch.module.css';
import { commitTitle, formatDate, shortHash } from '@/domain/format/formatters';
import { authoringSemanticPath } from '@/domain/workspaces/authoringReview';
import { contentCardLabel, matchesCard, schemaCardLabel } from '@/domain/workspaces/cardSearch';
import { useAssistantSchemaSettings } from '@/hooks/schemas/useAssistantSchemaSettings';
import { useCommitCardSearch } from '@/hooks/workspaces/useCommitCardSearch';
import type { Tool } from '../shell';
import picker from '../ToolPicker.module.css';
import { LiveDraft } from './LiveDraft';
import type { LiveTools } from './liveTools';
import styles from './RichMessage.module.css';

function readable<T extends { path: string }>(card: T) {
  const path = authoringSemanticPath(card.path);
  return path ? { ...card, path } : card;
}

export function LiveSearch({
  catalog,
  conversation,
  query,
  select,
}: {
  catalog: LiveTools;
  conversation?: string;
  query: string;
  select: (target: Tool) => void;
}) {
  const { candidate, view } = useContext(LiveDraft)!;
  const { projectId, id } = candidate;
  const branch = view.basis.refName;
  const history = useCommitCardSearch(projectId, branch);
  const [attempt, setAttempt] = useState(0);
  const { record, error } = useAssistantSchemaSettings(
    projectId,
    id,
    conversation,
    String(attempt)
  );
  const terms = useMemo(() => query.toLowerCase().split(/\s+/), [query]);
  const changes = useMemo(
    () =>
      catalog.comparisons.flatMap((comparison) => {
        const { cards } = comparison;
        const hits = cards
          .map((card) => ({ card, label: readable(contentCardLabel(card)) }))
          .filter(({ label }) => matchesCard(label, terms));
        return hits.length ? [{ comparison, hits }] : [];
      }),
    [terms, catalog.comparisons]
  );
  const definitions = (record?.cards ?? (record ? [record] : []))
    .filter(
      (item) =>
        item.conversationId === conversation && ['generated', 'applied'].includes(item.status)
    )
    .map((item) => ({ item, label: schemaCardLabel(item) }))
    .filter(({ label }) => matchesCard(label, terms));
  const commits = useMemo(
    () =>
      history.groups.flatMap((group) => {
        const hits = group.cards.filter(
          (card) => matchesCard(readable(card), terms) || matchesCard(card, terms)
        );
        const title = commitTitle(group.message);
        const match = matchesCard(
          { title, path: group.hash, text: group.address_number ? '#' + group.address_number : '' },
          terms
        );
        return match || hits.length ? [{ group, title, hits }] : [];
      }),
    [history.groups, terms]
  );

  return (
    <div className={cards.results}>
      {changes.map(({ comparison, hits }) => (
        <section key={comparison.id} aria-label={comparison.identity}>
          <h3>{comparison.identity}</h3>
          {hits.map(({ card, label }) => (
            <CardResult
              key={JSON.stringify([card.nodeId, card.path])}
              card={label}
              terms={terms}
              pathLabel="Changed · "
              onClick={() => select(catalog.change(comparison, card))}
            />
          ))}
        </section>
      ))}
      {definitions.length > 0 && (
        <section aria-label="Schema changes">
          <h3>Schema changes · This conversation</h3>
          {definitions.map(({ item, label }) => (
            <CardResult
              key={item.settingsId}
              card={label}
              terms={terms}
              pathLabel={item.status === 'applied' ? 'Saved · ' : 'Candidate · '}
              onClick={() => select(catalog.schema(item))}
            />
          ))}
        </section>
      )}
      {error && (
        <p role="alert">
          Couldn’t check Schema changes.{' '}
          <button type="button" onClick={() => setAttempt((n) => n + 1)}>
            Retry
          </button>
        </p>
      )}
      <output>
        {history.loading
          ? 'Searching commits on ' + branch + '…'
          : !history.incomplete && !commits.length
            ? 'No matching commits on ' + branch + '.'
            : null}
      </output>
      {history.incomplete && !history.loading && (
        <p role="alert">
          Some commits couldn’t be searched.{' '}
          <button type="button" onClick={history.retry}>
            Retry
          </button>
        </p>
      )}
      {commits.length > 0 && (
        <h3 className={picker.commitGroup}>
          Commits on <bdi>{branch}</bdi>
        </h3>
      )}
      {commits.map(({ group: { hash, committed_at }, title, hits }) => (
        <section key={hash} aria-label={'Commit ' + shortHash(hash)}>
          <h3>
            <GitCommitHorizontal size={15} />
            <button
              type="button"
              className={styles.link}
              onClick={() => select(catalog.commit(hash))}
            >
              Commit {shortHash(hash)}
            </button>
            <time dateTime={committed_at}>{formatDate(committed_at)}</time>
          </h3>
          <p>{title}</p>
          {hits.map((card) => (
            <CardResult
              key={JSON.stringify([card.beforeSequence, card.source])}
              card={readable(card)}
              terms={terms}
              onClick={() => select(catalog.committedCard(hash, card))}
            />
          ))}
        </section>
      ))}
    </div>
  );
}
