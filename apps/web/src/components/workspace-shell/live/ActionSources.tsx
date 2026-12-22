import type { WorkspaceAuthoringAction } from '@t3x-dev/api-client';
import { useState } from 'react';
import {
  actionSources,
  excerptOffset,
  type SourceExcerpt,
} from '@/domain/workspaces/actionSources';
import { authoringSemanticPath } from '@/domain/workspaces/authoringReview';
import { useTurn } from '@/hooks/shared/useApi';
import ui from './RichMessage.module.css';
import styles from './SourcePicker.module.css';

function OriginalMessage({ source, projectId }: { source: SourceExcerpt; projectId: string }) {
  const { data, loading, error, refetch } = useTurn(source.hash);
  if (loading) return <output>Loading original message…</output>;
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

export function ActionSources({
  projectId,
  action,
}: {
  projectId: string;
  action: WorkspaceAuthoringAction;
}) {
  if (!action.generation) return null;
  const { bindings, related } = actionSources(projectId, action);
  return (
    <details className={styles.evidence}>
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
                <Reference
                  key={JSON.stringify([source, i])}
                  projectId={projectId}
                  source={source}
                />
              ))}
            </>
          ) : (
            <p>No source cited for this change.</p>
          )}
          {reason && (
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
