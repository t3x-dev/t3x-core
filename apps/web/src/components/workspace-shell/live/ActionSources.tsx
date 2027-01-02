import { type ReactNode, useState } from 'react';
import { KeptWords } from '@/components/changes/KeptWords';
import { SourceBox, SourceLink, SourceStatement } from '@/components/changes/SourceBox';
import {
  actionSources,
  excerptOffset,
  type Generated,
  type SourceExcerpt,
  writtenPlaces,
} from '@/domain/workspaces/actionSources';
import {
  describeComment,
  describeQuoteLocation,
  reportedSourceHref,
  sourceFileHref,
} from '@/domain/workspaces/reportedSource';
import { useProjectMaterials } from '@/hooks/materials/useProjectMaterials';
import { useQuoteLocation } from '@/hooks/materials/useQuoteLocation';
import { useTurn } from '@/hooks/shared/useApi';
import type { Material } from '@/types/api';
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
function CommentSource({
  pullRequest,
  quote,
  projectId,
  note,
  words,
  panel,
}: {
  pullRequest: number;
  quote?: string;
  words?: ReactNode;
  projectId: string;
  note?: string;
  panel?: boolean;
}) {
  const { kind, name, open } = describeComment(projectId, pullRequest);
  return (
    <SourceBox
      kind={kind}
      name={name}
      quote={quote}
      note={note}
      words={words}
      open={open}
      panel={panel}
    >
      {!panel && <SourceLink href={open.href}>{open.label}</SourceLink>}
    </SourceBox>
  );
}

/** A source without recorded words. It still opens, so a person can look for them. */
function Reference({
  source,
  projectId,
  materials,
  note,
  words,
}: {
  source: SourceExcerpt;
  projectId: string;
  materials: readonly Material[];
  note?: string;
  /** Said in place of the words, when a person removed them. */
  words?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (source.pullRequest)
    return (
      <CommentSource
        pullRequest={source.pullRequest}
        projectId={projectId}
        note={note}
        words={words}
      />
    );
  if (source.hash)
    return (
      <SourceBox kind="chat" name="Conversation in T3X" note={note} words={words}>
        <details onToggle={(event) => setOpen(event.currentTarget.open)}>
          <summary>Original message</summary>
          {open && <OriginalMessage source={source} projectId={projectId} />}
        </details>
      </SourceBox>
    );
  const file = materials.find((material) => material.id === source.name);
  const page = reportedSourceHref(
    file?.source_type === 'url' ? String(file.metadata?.source_url ?? '') : undefined
  );
  if (file && page)
    return (
      <SourceBox kind="web" name={file.title} note={note} words={words}>
        {!words && <p>No exact words recorded.</p>}
        <SourceLink href={page}>Open page</SourceLink>
      </SourceBox>
    );
  // A long file without pages is read in parts, which mean nothing to a person.
  const at = typeof file?.metadata?.part_count === 'number' ? undefined : source.page;
  return (
    <SourceBox
      kind="file"
      name={`${file?.filename || file?.title || 'File'}${at ? `, page ${at}` : ''}`}
      note={note}
      words={words}
    >
      {!words && <p>No exact words recorded.</p>}
      {file?.source_type === 'document' && file.filename && (
        <SourceLink href={sourceFileHref(projectId, { materialId: file.id, page: at })}>
          {at ? `Open page ${at}` : 'Open file'}
        </SourceLink>
      )}
    </SourceBox>
  );
}

function MaterialQuote({
  materialId,
  page,
  quote,
  projectId,
  note,
  words,
  panel,
}: {
  panel?: boolean;
  words?: ReactNode;
  materialId: string;
  /** The page the AI read, when the same words are on several pages. */
  page?: number;
  quote: string;
  projectId: string;
  note?: string;
}) {
  const location = useQuoteLocation(projectId, materialId, quote);
  const {
    kind = 'file',
    name = materialId,
    open,
    fact,
  } = describeQuoteLocation(
    projectId,
    location && page && location.pages.includes(page) ? { ...location, pages: [page] } : location
  );
  return (
    <SourceBox
      kind={kind}
      name={name}
      quote={quote}
      before={location?.before}
      after={location?.after}
      note={note}
      words={words}
      open={open}
      panel={panel}
    >
      {location !== undefined && <SourceStatement open={panel ? undefined : open} fact={fact} />}
    </SourceBox>
  );
}

/** Words the AI cited. The conversation or the file they came from opens on demand. */
function Citation({
  source,
  projectId,
  materials,
  note,
  words,
  visible,
  panel,
}: {
  panel?: boolean;
  words?: ReactNode;
  materials: readonly Material[];
  source: SourceExcerpt;
  projectId: string;
  note?: string;
  /** T3X reads the file only when a person looks. */
  visible: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (!source.quote)
    return (
      <Reference
        source={source}
        projectId={projectId}
        materials={materials}
        note={note}
        words={words}
      />
    );
  if (source.pullRequest)
    return (
      <CommentSource
        pullRequest={source.pullRequest}
        quote={source.quote}
        projectId={projectId}
        note={note}
        words={words}
        panel={panel}
      />
    );
  if (!source.hash)
    return visible ? (
      <MaterialQuote
        materialId={source.name}
        page={source.page}
        quote={source.quote}
        projectId={projectId}
        note={note}
        words={words}
        panel={panel}
      />
    ) : null;
  return (
    <SourceBox
      kind="chat"
      name="Conversation in T3X"
      quote={source.quote}
      note={note}
      words={words}
      panel={panel}
    >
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
  place,
  expanded = false,
  panel = false,
}: {
  projectId: string;
  /** A saved edit, or a proposal that is not applied yet. */
  action: Generated;
  /** Only what led to the value at this path. */
  place?: string;
  /** Starts open where the sources are what the person came for. */
  expanded?: boolean;
  /** Beside the story of one value, the words lead and need no title. */
  panel?: boolean;
}) {
  const [open, setOpen] = useState(expanded);
  const { bindings, related } = actionSources(projectId, action, place);
  const unquoted = [...related, ...bindings.flatMap(({ evidence }) => evidence)].some(
    ({ hash, pullRequest, quote }) => !hash && !pullRequest && !quote
  );
  const { materials } = useProjectMaterials(projectId, open && unquoted);
  if (!action.generation) return null;
  // Without cited words, what the AI read is the closest a person can get to the source.
  const cited = bindings.some(({ evidence }) => evidence.length > 0);
  const content = (
    <>
      {bindings.map(({ index, paths, evidence, reason, assumptions }) => {
        const sources =
          evidence.length || cited || index !== bindings[0].index ? evidence : related;
        return (
          <section key={index}>
            {bindings.length > 1 && <strong>{writtenPlaces(paths)}</strong>}
            {sources.map((source, i) => (
              <Citation
                key={JSON.stringify([source, i])}
                projectId={projectId}
                source={source}
                materials={materials}
                note={i === 0 ? reason : undefined}
                words={action.words && <KeptWords action={action} projectId={projectId} />}
                visible={open}
                panel={panel}
              />
            ))}
            {!sources.length && (
              <>
                <p>No source for this change.</p>
                {reason && (
                  <p>
                    <span>AI note</span> {reason}
                  </p>
                )}
              </>
            )}
            {assumptions.length > 0 && (
              <>
                <h4>Assumed by the AI</h4>
                {assumptions.map((text) => (
                  <p key={text}>{text}</p>
                ))}
              </>
            )}
          </section>
        );
      })}
      {!bindings.length && <p>No source for this change.</p>}
      {related.length > 0 && (cited || !bindings.length) && (
        <section>
          <h4>The AI also read</h4>
          {related.map((source, i) => (
            <Reference
              key={JSON.stringify([source, i])}
              projectId={projectId}
              source={source}
              materials={materials}
            />
          ))}
        </section>
      )}
    </>
  );
  if (panel) return <div className={styles.evidence}>{content}</div>;
  return (
    <details
      open={open}
      className={styles.evidence}
      onToggle={(event) =>
        event.target === event.currentTarget && setOpen(event.currentTarget.open)
      }
    >
      <summary>Sources</summary>
      {content}
    </details>
  );
}
