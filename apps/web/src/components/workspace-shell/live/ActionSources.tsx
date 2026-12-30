import type { WorkspaceAuthoringAction } from '@t3x-dev/api-client';
import { useState } from 'react';
import { SourceBox, SourceStatement } from '@/components/changes/SourceBox';
import {
  actionSources,
  excerptOffset,
  type SourceExcerpt,
} from '@/domain/workspaces/actionSources';
import { authoringSemanticPath } from '@/domain/workspaces/authoringSemanticPath';
import { describeQuoteLocation } from '@/domain/workspaces/reportedSource';
import { useQuoteLocation } from '@/hooks/materials/useQuoteLocation';
import { useTurn } from '@/hooks/shared/useApi';
import ui from './RichMessage.module.css';
import styles from './SourcePicker.module.css';

function OriginalMessage({ source, projectId }: { source: SourceExcerpt; projectId: string }) {
  const { data, loading, error, refetch } = useTurn(source.hash);
  if (loading) return <output>Loading original message…</output>;
  // T3X gives the same answer for a private conversation and for one that is gone.
  if (error && 'code' in error && error.code === 'NOT_FOUND')
    return (
      <p>
        Only the person who started this conversation can open it.
        {source.quote && ' The words this change relies on are quoted above.'}
      </p>
    );
  if (
    error ||
    !data ||
    data.role !== 'user' ||
    data.project_id !== projectId ||
    data.conversation_id !== source.name ||
    data.turn_hash !== source.hash
  )
    return (
      <p role="alert">
        Original message unavailable.{' '}
        <button className={ui.link} type="button" onClick={refetch}>
          Retry lookup
        </button>
      </p>
    );
  const position = excerptOffset(data.content, source);
  if (source.quote && position < 0)
    return <p role="alert">The recorded quote could not be located in this message.</p>;
  return (
    <blockquote>
      {source.quote ? (
        <>
          {data.content.slice(0, position)}
          <mark>{source.quote}</mark>
          {data.content.slice(position + source.quote.length)}
        </>
      ) : (
        data.content
      )}
    </blockquote>
  );
}
function Reference({
  source,
  projectId,
  related,
}: {
  source: SourceExcerpt;
  projectId: string;
  related?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <p>
        {source.hash
          ? related
            ? 'Related conversation'
            : 'Conversation'
          : related
            ? 'Related material'
            : 'Material'}{' '}
        · <code>{source.name}</code>
      </p>
      {source.quote && <blockquote>{source.quote}</blockquote>}
      {source.hash && (
        <details onToggle={(event) => setOpen(event.currentTarget.open)}>
          <summary>Original message</summary>
          {open && <OriginalMessage source={source} projectId={projectId} />}
        </details>
      )}
    </div>
  );
}

function MaterialQuote({
  materialId,
  quote,
  projectId,
  note,
}: {
  materialId: string;
  quote: string;
  projectId: string;
  note?: string;
}) {
  const location = useQuoteLocation(projectId, materialId, quote);
  const { name = materialId, open, fact } = describeQuoteLocation(projectId, location);
  return (
    <SourceBox
      kind="file"
      name={name}
      quote={quote}
      before={location?.before}
      after={location?.after}
      note={note}
    >
      {location !== undefined && <SourceStatement open={open} fact={fact} />}
    </SourceBox>
  );
}

/** Words the AI cited. The conversation or the file they came from opens on demand. */
function Citation({
  source,
  projectId,
  note,
  visible,
}: {
  source: SourceExcerpt;
  projectId: string;
  note?: string;
  /** T3X reads the file only when a person looks. */
  visible: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (!source.quote) return <Reference source={source} projectId={projectId} />;
  if (!source.hash)
    return visible ? (
      <MaterialQuote
        materialId={source.name}
        quote={source.quote}
        projectId={projectId}
        note={note}
      />
    ) : null;
  return (
    <SourceBox kind="chat" name="Conversation in T3X" quote={source.quote} note={note}>
      <details onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary>Original message</summary>
        {open && <OriginalMessage source={source} projectId={projectId} />}
      </details>
    </SourceBox>
  );
}

export function ActionSources({
  projectId,
  action,
  expanded = false,
}: {
  projectId: string;
  action: WorkspaceAuthoringAction;
  /** Starts open where the sources are what the person came for. */
  expanded?: boolean;
}) {
  const [open, setOpen] = useState(expanded);
  if (!action.generation) return null;
  const { bindings, related } = actionSources(projectId, action);
  return (
    <details
      open={open}
      className={styles.evidence}
      onToggle={(event) =>
        event.target === event.currentTarget && setOpen(event.currentTarget.open)
      }
    >
      <summary>Sources and reasoning</summary>
      {bindings.map(({ index, paths, evidence, reason, assumptions }) => (
        <section key={index}>
          {paths.length > 0 && (
            <strong>{paths.map((path) => authoringSemanticPath(path) ?? path).join(' · ')}</strong>
          )}
          {evidence.length > 0 ? (
            <>
              <h4>Recorded sources</h4>
              {evidence.map((source, i) => (
                <Citation
                  key={JSON.stringify([source, i])}
                  projectId={projectId}
                  source={source}
                  note={i === 0 ? reason : undefined}
                  visible={open}
                />
              ))}
            </>
          ) : (
            <p>No source cited for this change.</p>
          )}
          {reason && !evidence[0]?.quote && (
            <>
              <h4>AI explanation</h4>
              <p>{reason}</p>
            </>
          )}
          {assumptions.length > 0 && (
            <>
              <h4>Assumptions</h4>
              {assumptions.map((text) => (
                <p key={text}>{text}</p>
              ))}
            </>
          )}
        </section>
      ))}
      {!bindings.length && <p>No field-level sources were recorded.</p>}
      {related.length > 0 && (
        <section>
          <h4>Generation context</h4>
          {related.map((source, i) => (
            <Reference
              key={JSON.stringify([source, i])}
              projectId={projectId}
              source={source}
              related
            />
          ))}
        </section>
      )}
    </details>
  );
}
