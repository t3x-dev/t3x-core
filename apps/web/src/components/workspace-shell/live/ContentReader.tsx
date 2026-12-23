import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { dump } from 'js-yaml';
import { BookOpen, Code2, ListTree } from 'lucide-react';
import { useContext, useMemo, useRef, useState } from 'react';
import { StateFieldTable } from '@/components/project/StateFieldTable';
import { StateSemanticReader, StateValueReader } from '@/components/project/StateValueReader';
import { shortHash } from '@/domain/format/formatters';
import {
  authoringSemanticContent,
  authoringSemanticPath,
} from '@/domain/workspaces/authoringReview';
import { contentRows, visibleContentRows } from '@/domain/workspaces/contentReader';
import type { ChatScope } from '@/domain/workspaces/richMessages';
import { sameDraft } from '@/domain/workspaces/richMessages';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { useCommittedContent } from '@/hooks/workspaces/useCommittedContent';
import { useWorkspaceReviewSnapshot } from '@/hooks/workspaces/useWorkspaceReviewSnapshot';
import styles from './ContentReader.module.css';
import { editorId, LiveEditing } from './FieldEditor';

const modes = [
  ['Read', BookOpen],
  ['Structure', ListTree],
  ['YAML', Code2],
] as const;
type Mode = (typeof modes)[number][0];

function useReadingMode(path?: string) {
  return useViewPreference({
    key: 't3x.browse.mode',
    options: modes.map(([label]) => label),
    defaultValue: 'Read',
    initialValue: path !== undefined ? 'Structure' : undefined,
  });
}

function ReadingModes({ mode, select }: { mode: Mode; select: (mode: Mode) => void }) {
  return (
    <fieldset className={styles.modes} aria-label="Read as">
      {modes.map(([label, Icon]) => (
        <button
          type="button"
          key={label}
          aria-pressed={mode === label}
          onClick={() => select(label)}
        >
          <Icon size={14} aria-hidden="true" />
          {label}
        </button>
      ))}
    </fieldset>
  );
}

export function CommittedContent({ projectId, hash }: { projectId: string; hash: string }) {
  const { data, error, refetch } = useCommittedContent(projectId, hash);
  const [selected, setSelected] = useState<string>();
  const mode = useReadingMode();
  if (error)
    return (
      <p role="alert">
        {error.message}{' '}
        <button className={styles.link} type="button" onClick={refetch}>
          Retry
        </button>
      </p>
    );
  if (!data) return <output>Loading committed content…</output>;
  return (
    <>
      <div className={styles.controls}>
        <ReadingModes mode={mode.value} select={mode.select} />
      </div>
      <ContentSurface
        value={data}
        selected={selected}
        setSelected={setSelected}
        mode={mode.value}
        setMode={mode.show}
      />
    </>
  );
}

export function ContentReader({
  scope,
  view,
  path,
}: {
  scope: ChatScope;
  view: WorkspaceAuthoringView;
  path?: string;
}) {
  const edits = useContext(LiveEditing);
  const current = edits && sameDraft(view, edits.view);
  const [selected, setSelected] = useState(path);
  const head = view.basis.refHead;
  const [snapshot] = useState(view.fixedReview?.snapshotId);
  const [openedWithWorkingCopy] = useState(Boolean(current));
  // Restore a category only when this reader offers it. A different fixed
  // snapshot must never be mistaken for the previously inspected Review.
  const versionChoice = useViewPreference({
    key: 't3x.browse.version',
    scope,
    options: [
      'draft',
      'base',
      ...(current || openedWithWorkingCopy ? ['working'] : []),
      ...(snapshot ? ['fixed:' + snapshot] : []),
    ],
    defaultValue: 'draft',
    initialValue: path !== undefined ? 'draft' : undefined,
  });
  const version = versionChoice.value.startsWith('fixed:') ? 'fixed' : versionChoice.value;
  const { value: mode, select: setMode, show: showMode } = useReadingMode(path);
  const surface: ReaderState = {
    mode,
    selected,
    setSelected,
    setMode: showMode,
    edit:
      current &&
      edits.canEdit &&
      selected &&
      edits.fields.has(selected) &&
      (version === 'draft' || version === 'working')
        ? () => edits.open(editorId(selected))
        : undefined,
  };
  return (
    <>
      <div className={styles.controls}>
        <select
          aria-label="Content version"
          value={version}
          onChange={(e) =>
            versionChoice.select(e.target.value === 'fixed' ? 'fixed:' + snapshot : e.target.value)
          }
        >
          {(current || version === 'working') && (
            <option value="working">
              Working copy{edits?.items.length ? ' · ' + edits.items.length + ' unsaved' : ''}
            </option>
          )}
          <option value="draft">Saved draft · Content r{view.compositionRevision}</option>
          <option value="base">
            {head
              ? 'Base commit · ' + shortHash(head)
              : head === null
                ? 'Base · No commit'
                : 'Base unavailable'}
          </option>
          {snapshot && <option value="fixed">Fixed review · {snapshot.slice(0, 12)}</option>}
        </select>
        <ReadingModes mode={mode} select={setMode} />
      </div>
      {version === 'working' ? (
        current ? (
          edits.preview.error ? (
            <p role="alert">{edits.preview.error}</p>
          ) : (
            <ContentSurface key="working" {...surface} value={edits.preview.document} />
          )
        ) : (
          <output>
            This working copy has a different saved base. Open Browse content for the latest
            version.
          </output>
        )
      ) : version === 'fixed' && snapshot ? (
        <ReviewedContent scope={scope} id={snapshot} surface={surface} />
      ) : (
        <ContentSurface
          key={version}
          locateOnOpen={Boolean(path) && version === 'draft'}
          {...surface}
          value={version === 'draft' ? view.current : view.base}
        />
      )}
      <details>
        <summary>Version details</summary>
        <p>
          Workspace <code>{scope.workspaceId}</code>
        </p>
        {head && (
          <p>
            Base commit <code>{head}</code>
          </p>
        )}
        <p>
          Base state <code>{view.basis.baseDigest}</code>
        </p>
      </details>
    </>
  );
}

interface ReaderState {
  locateOnOpen?: boolean;
  edit?: () => void;
  mode: Mode;
  selected?: string;
  setSelected: (path: string | undefined) => void;
  setMode: (mode: Mode) => void;
}

function ReviewedContent({
  scope,
  id,
  surface,
}: {
  scope: ChatScope;
  id: string;
  surface: ReaderState;
}) {
  const { state, load } = useWorkspaceReviewSnapshot(scope.projectId, scope.workspaceId, id);
  const snapshot = state.data?.snapshot;
  if (state.loading) return <output>Loading fixed review…</output>;
  if (
    state.error ||
    !snapshot ||
    snapshot.projectId !== scope.projectId ||
    snapshot.workspaceId !== scope.workspaceId ||
    snapshot.snapshotId !== id
  )
    return (
      <p role="alert">
        {state.error ?? 'This fixed review is unavailable.'}{' '}
        <button type="button" className={styles.link} onClick={() => void load()}>
          Retry lookup
        </button>
      </p>
    );
  return (
    <>
      <p>
        Fixed review · Workspace r{snapshot.review.precondition.workspaceRevision} ·{' '}
        <code>{id}</code>
      </p>
      <ContentSurface {...surface} value={state.data?.schema_review?.draftContent} />
    </>
  );
}

export function ContentSurface({
  locateOnOpen,
  value,
  edit,
  mode,
  selected,
  setSelected,
  setMode,
}: ReaderState & { value: unknown }) {
  const target = useRef<HTMLElement>(null);
  const [query, setQuery] = useState('');
  const [folded, setFolded] = useState(new Set<string>());
  const rows = useMemo(() => contentRows(value), [value]);
  const visible = useMemo(() => visibleContentRows(rows, query, folded), [rows, query, folded]);
  const row =
    selected === undefined ? undefined : rows.find((r) => !r.ambiguous && r.path === selected);
  const semantic = useMemo(() => authoringSemanticContent(value), [value]);
  const doc = semantic ?? value;
  const yaml = useMemo(
    () => (mode === 'YAML' && doc !== undefined ? dump(doc, { noRefs: true, lineWidth: -1 }) : ''),
    [doc, mode]
  );
  if (value === undefined) return <output>Content unavailable for this version.</output>;
  return (
    <div className={styles.surface}>
      {selected !== undefined && (
        <section ref={target} className={styles.selected} aria-label="Selected field">
          <div>
            <strong>{authoringSemanticPath(selected) || selected || 'Document'}</strong>
            <button type="button" className={styles.link} onClick={() => setSelected(undefined)}>
              All content
            </button>
          </div>
          {!row ? (
            <output>This path is missing or ambiguous in this version.</output>
          ) : (
            <>
              <div className={styles.fieldActions}>
                <span>{row.type}</span>
                {authoringSemanticPath(row.path) && (
                  <details>
                    <summary>Full path</summary>
                    <code>{row.path}</code>
                  </details>
                )}
                <span className={styles.links}>
                  {mode !== 'Read' && (
                    <button type="button" className={styles.link} onClick={() => setMode('Read')}>
                      Read field
                    </button>
                  )}
                  {edit && (
                    <button type="button" className={styles.link} onClick={edit}>
                      Edit field
                    </button>
                  )}
                </span>
              </div>
              {mode === 'Structure' && <StateValueReader key={row.id} value={row.raw} compact />}
            </>
          )}
        </section>
      )}
      {mode === 'YAML' ? (
        <>
          <p className={styles.hint}>
            Complete content · YAML
            {doc !== value ? ' · Trees and relations without the protocol envelope' : ''}
          </p>
          <section aria-label="Content YAML">
            <pre>{yaml}</pre>
          </section>
        </>
      ) : mode === 'Read' ? (
        selected === undefined ? (
          semantic ? (
            <>
              <StateSemanticReader trees={semantic.trees} compact />
              {!semantic.trees.length && <p>No content trees.</p>}
              {semantic.relations.length > 0 && (
                <section>
                  <h3>Relations</h3>
                  <StateValueReader value={semantic.relations} compact />
                </section>
              )}
            </>
          ) : (
            <StateValueReader value={doc} compact />
          )
        ) : (
          row && <StateValueReader key={row.id} value={row.raw} compact />
        )
      ) : (
        <StateFieldTable
          rows={visible}
          query={query}
          onQueryChange={setQuery}
          note={
            row
              ? 'YAML shows the complete content.'
              : 'Select a field to inspect it. YAML shows the complete content.'
          }
          onExpandAll={() => setFolded(new Set())}
          onCollapseAll={() =>
            setFolded(new Set(rows.filter((r) => r.expandable).map((r) => r.id)))
          }
          selectedRowId={row?.id}
          locateOnOpen={locateOnOpen}
          isExpanded={(r) => !!query.trim() || !folded.has(r.id)}
          onSelectRow={(r) => {
            setSelected(r.path);
            requestAnimationFrame(() => target.current?.scrollIntoView?.({ block: 'nearest' }));
          }}
          onToggleRow={(r) => {
            const next = new Set(folded);
            if (next.has(r.id)) next.delete(r.id);
            else next.add(r.id);
            setFolded(next);
          }}
        />
      )}
    </div>
  );
}
