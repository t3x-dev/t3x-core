'use client';

import type { StudioSchemaEditCandidate, WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { ChevronRight, FileText, Folder, Layers, X } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { SchemaDefinitionTree } from '@/components/schemas/SchemaDefinitionTree';
import { getProjectIdRepoPath } from '@/domain/project/repoPath';
import { schemaFieldRows } from '@/domain/schemas/schemaFieldEditing';
import { authoringSemanticPath } from '@/domain/workspaces/authoringReview';
import {
  type DraftStructureNode,
  formatDraftValue,
  isSemanticEnvelope,
  walkDraftStructure,
} from '@/domain/workspaces/draftStructure';
import { useWorkspaceDraftSchema } from '@/hooks/schemas/useWorkspaceDraftSchema';
import { useWorkspaceSchemaPending } from '@/hooks/schemas/useWorkspaceSchemaPending';
import type { WorkspaceCandidate } from '@/types/workspaces';
import { ComposeDetailValue } from './ComposeNodeHistoryPanel';
import styles from './WorkspaceComposeSurface.module.css';

export function WorkspaceCurrentDraft({
  candidate,
  current,
  revision,
  loading,
  awaitingRefresh,
  refreshFeedback,
  error,
  enabled,
  stagedCount = 0,
  authoring,
  contentSelection,
  renderContentDetails,
  schemaControl,
  savedSchema,
  visible = true,
  schemaCandidateNotice,
  subject = 'content',
  onSubjectChange,
  onEdit,
  onDiscuss,
}: {
  candidate: WorkspaceCandidate;
  current: unknown;
  revision?: number;
  loading?: boolean;
  awaitingRefresh?: boolean;
  refreshFeedback?: ReactNode;
  error?: string | null;
  enabled: boolean;
  stagedCount?: number;
  authoring?: Pick<WorkspaceAuthoringView, 'workspaceRevision' | 'currentSchema'> | null;
  contentSelection?: { path: string | undefined; onChange: (path: string | undefined) => void };
  renderContentDetails?: (node: DraftStructureNode) => ReactNode;
  schemaControl?: ReactNode;
  savedSchema?: { candidate: StudioSchemaEditCandidate | null; loading: boolean };
  visible?: boolean;
  schemaCandidateNotice?: ReactNode;
  subject?: 'content' | 'schema';
  onSubjectChange?: (subject: 'content' | 'schema') => void;
  onEdit?: (subject: 'content' | 'schema', path?: string) => void;
  onDiscuss?: (subject: 'content' | 'schema', path: string) => void;
}) {
  const [localPath, setLocalPath] = useState<string>();
  const selectedContent = contentSelection ? contentSelection.path : localPath;
  const selectContent = contentSelection?.onChange ?? setLocalPath;
  const treeRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const schema = useWorkspaceDraftSchema(candidate, authoring, savedSchema, visible);
  const pending = useWorkspaceSchemaPending(
    candidate.projectId,
    candidate.revision === undefined ? '' : candidate.id,
    candidate.revision,
    candidate.schemaActivity?.hasPendingTask === false
  );
  const inspectedSchema = authoring?.currentSchema;
  const binding = inspectedSchema
    ? inspectedSchema.status === 'bound'
      ? inspectedSchema.bindings[0]
      : undefined
    : candidate.schemaBindings[0];
  const bindingName =
    typeof binding?.schemaName === 'string' ? binding.schemaName : 'Name not recorded';
  const displayName = /^studio:sha256:[a-f0-9]{64}$/.test(bindingName)
    ? 'Workspace Schema'
    : bindingName;
  const bindingVersion =
    typeof binding?.version === 'string' || typeof binding?.version === 'number'
      ? String(binding.version)
      : 'not recorded';
  const canonicalName =
    typeof binding?.canonicalName === 'string' ? binding.canonicalName : undefined;
  const bindingHash = typeof binding?.schemaHash === 'string' ? binding.schemaHash : undefined;
  const semantic = isSemanticEnvelope(current);
  const nodes = useMemo(() => {
    const content = walkDraftStructure(current).filter(
      (node) => !semantic || node.path !== 'content/trees'
    );
    if (semantic && Array.isArray(current.content.relations) && current.content.relations.length)
      return [
        ...content,
        ...walkDraftStructure({ content: { relations: current.content.relations } }).filter(
          (node) => node.path.startsWith('content/relations')
        ),
      ];
    return content;
  }, [current, semantic]);
  const selectedNode = nodes.find((item) => item.path === selectedContent);
  const inspectedPath = selectedNode?.path;
  useEffect(() => {
    if (
      visible &&
      subject === 'content' &&
      inspectedPath !== undefined &&
      treeRef.current &&
      getComputedStyle(treeRef.current).display === 'none'
    ) {
      closeRef.current?.focus({ preventScroll: true });
    }
  }, [inspectedPath, visible, subject]);
  const details =
    visible && subject === 'content' && selectedNode ? renderContentDetails?.(selectedNode) : null;
  const closeDetails = () => {
    const trigger = treeRef.current?.querySelector<HTMLButtonElement>(
      'button[aria-pressed="true"]'
    );
    selectContent(undefined);
    requestAnimationFrame(() => trigger?.focus({ preventScroll: true }));
  };
  const semanticPath = selectedNode
    ? (authoringSemanticPath(selectedNode.path) ?? selectedNode.path)
    : undefined;
  const corresponding =
    schema.definition && semanticPath
      ? schemaFieldRows(schema.definition).find((row) => row.semanticPath === semanticPath)
      : undefined;
  const params = new URLSearchParams({
    tab: 'schemas',
    schemaView: 'studio',
    branch: candidate.targetBranch,
    workspace: candidate.id,
  });
  const studioHref = `${getProjectIdRepoPath(candidate.projectId)}?${params}`;
  return (
    <section aria-label="Current Draft" className={styles.currentDraft}>
      <header className={styles.structureToolbar}>
        {onSubjectChange ? (
          <nav className={styles.subjectTabs} aria-label="Draft subject">
            {(['content', 'schema'] as const).map((item) => (
              <button
                type="button"
                key={item}
                aria-pressed={subject === item}
                onClick={() => onSubjectChange(item)}
              >
                {item === 'content' ? 'Content' : 'Schema'}
              </button>
            ))}
          </nav>
        ) : (
          <h2>Current Draft</h2>
        )}
        {subject === 'schema' &&
        (authoring?.workspaceRevision ?? candidate.revision) !== undefined ? (
          <span>Workspace r{authoring?.workspaceRevision ?? candidate.revision}</span>
        ) : subject === 'content' && revision !== undefined ? (
          <span title="Content editing revision">Content r{revision}</span>
        ) : null}
        {!onEdit ? <small>Read-only</small> : null}
      </header>
      <div className={styles.currentDraftBody}>
        {stagedCount > 0 ? (
          <p className={styles.currentDraftNotice}>
            {stagedCount} ungrouped local {stagedCount === 1 ? 'change' : 'changes'} · not saved
          </p>
        ) : null}
        <section
          hidden={Boolean(onSubjectChange) && subject !== 'content'}
          className={styles.currentDraftSection}
        >
          {!onSubjectChange ? <h3>Content</h3> : null}
          {refreshFeedback}
          {error ? <p role="alert">{error}</p> : null}
          <div className={styles.contentInspector} data-split={selectedNode ? true : undefined}>
            <div ref={treeRef} className={styles.contentTreePane}>
              {current !== undefined ? (
                <CurrentDraftContentTree
                  key={candidate.id}
                  nodes={nodes}
                  semantic={semantic}
                  selectedPath={selectedContent}
                  onSelect={selectContent}
                />
              ) : awaitingRefresh ? null : (
                <p>
                  {loading
                    ? 'Loading current Draft…'
                    : !enabled
                      ? 'Send a message or edit the Draft to load its content.'
                      : 'Current Draft is unavailable.'}
                </p>
              )}
            </div>
            {selectedNode && (
              <aside className={styles.contentDetailsPane} aria-label="Structure details">
                <header className={styles.contentDetailsHeader}>
                  <Layers aria-hidden="true" />
                  <h3>Details</h3>
                  <button
                    type="button"
                    ref={closeRef}
                    aria-label="Close structure details"
                    title="Close details"
                    onClick={closeDetails}
                  >
                    <X aria-hidden="true" />
                  </button>
                </header>
                {details ?? (
                  <div className={styles.contentDetailValue} key={selectedNode.path}>
                    <h4>{selectedNode.key}</h4>
                    <code>{semanticPath || 'root'}</code>
                    <ComposeDetailValue value={selectedNode.value} unknown={false} />
                    {onDiscuss && (
                      <button type="button" onClick={() => onDiscuss('content', selectedNode.path)}>
                        Ask AI
                      </button>
                    )}
                  </div>
                )}
                {corresponding && onSubjectChange && (
                  <button
                    className={styles.contentSchemaLink}
                    type="button"
                    onClick={() => onSubjectChange('schema')}
                  >
                    View Schema definition
                  </button>
                )}
              </aside>
            )}
          </div>
        </section>
        <section
          hidden={Boolean(onSubjectChange) && subject !== 'schema'}
          className={styles.currentDraftSection}
        >
          {!onSubjectChange ? <h3>Structure definition · YSchema</h3> : null}
          {schemaCandidateNotice}
          <section className={styles.currentSchemaBinding} aria-label="Current Schema binding">
            <h3>Current binding</h3>
            {binding ? (
              <>
                <strong>{displayName}</strong>
                <span>Version {bindingVersion}</span>
                <details>
                  <summary>Binding details</summary>
                  {displayName !== bindingName ? <p>{bindingName}</p> : null}
                  {canonicalName ? <p>{canonicalName}</p> : null}
                  {bindingHash ? <code>{bindingHash}</code> : <p>Schema hash not recorded.</p>}
                </details>
              </>
            ) : (
              <p>
                {inspectedSchema?.status === 'unknown'
                  ? 'Current Schema unavailable.'
                  : 'No Schema bound.'}
              </p>
            )}
            {schemaControl ? (
              <div className={styles.schemaBindingControl}>
                <span>Choose binding</span>
                {schemaControl}
              </div>
            ) : null}
          </section>
          {corresponding ? (
            <div className="flex flex-wrap gap-2 p-2 text-xs">
              <strong>{corresponding.semanticPath}</strong>
              <button
                type="button"
                className="underline"
                onClick={() => onSubjectChange?.('content')}
              >
                Back to selected content
              </button>
              {onEdit ? (
                <button
                  type="button"
                  className="underline"
                  onClick={() => onEdit('schema', corresponding.semanticPath)}
                >
                  Edit definition
                </button>
              ) : null}
              {onDiscuss ? (
                <button
                  type="button"
                  className="underline"
                  onClick={() => onDiscuss('schema', corresponding.semanticPath)}
                >
                  Ask AI
                </button>
              ) : null}
            </div>
          ) : null}
          {binding && schema.loading ? (
            <p>Loading bound Schema…</p>
          ) : binding && schema.definition ? (
            <div className={styles.currentDraftSchema}>
              {Object.keys(schema.definition.nodes ?? {}).length ? (
                <SchemaDefinitionTree schema={schema.definition} />
              ) : (
                <p>No nodes defined.</p>
              )}
            </div>
          ) : binding && schema.error ? (
            <output>{schema.error}</output>
          ) : null}
          {pending.data?.pending ? (
            <p className={styles.currentDraftNotice}>
              {pending.data.status === 'stale'
                ? 'Schema preparation needs a new preview.'
                : 'Schema change awaiting preparation.'}
            </p>
          ) : null}
          <Link href={studioHref}>Open Schema Studio →</Link>
        </section>
      </div>
    </section>
  );
}

function CurrentDraftContentTree({
  nodes,
  semantic,
  onSelect,
  selectedPath,
}: {
  nodes: DraftStructureNode[];
  semantic: boolean;
  onSelect: (path: string) => void;
  selectedPath?: string;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(
    () =>
      new Set(nodes.filter((node) => node.depth === (semantic ? 1 : 0)).map((node) => node.path))
  );
  const byPath = new Map(nodes.map((node) => [node.path, node]));
  const visible = nodes.filter((node) => {
    let parent = node.parentPath === null ? undefined : byPath.get(node.parentPath);
    while (parent) {
      if (!expanded.has(parent.path)) return false;
      parent = parent.parentPath === null ? undefined : byPath.get(parent.parentPath);
    }
    return true;
  });
  if (!nodes.length) return <p>No content yet.</p>;
  return (
    <div className={styles.currentDraftTree}>
      {visible.map((node) => {
        const value = node.kind === 'scalar' ? formatDraftValue(node.value) : '';
        return (
          <div
            key={node.path}
            className={styles.currentDraftRow}
            data-selected={selectedPath === node.path || undefined}
            style={{
              paddingInlineStart: `${4 + Math.max(0, node.depth - (semantic ? 1 : 0)) * 14}px`,
            }}
          >
            {node.expandable ? (
              <button
                type="button"
                className={styles.treeExpander}
                aria-label={`Content ${node.path || 'root'}`}
                aria-expanded={expanded.has(node.path)}
                onClick={() =>
                  setExpanded((old) => {
                    const next = new Set(old);
                    if (next.has(node.path)) next.delete(node.path);
                    else next.add(node.path);
                    return next;
                  })
                }
              >
                <ChevronRight
                  aria-hidden="true"
                  className={styles.currentDraftChevron}
                  data-expanded={expanded.has(node.path)}
                />
              </button>
            ) : (
              <span className={styles.treeExpander} aria-hidden="true" />
            )}
            <button
              type="button"
              className={styles.treeSelect}
              aria-pressed={selectedPath === node.path}
              aria-label={`Select content ${node.path || 'root'}`}
              title={node.path || 'root'}
              onClick={() => onSelect(node.path)}
            >
              {node.kind === 'scalar' ? (
                <FileText aria-hidden="true" />
              ) : (
                <Folder aria-hidden="true" />
              )}
              <span>{node.key}</span>
              {node.kind === 'scalar' && (
                <small title={value || 'Empty string'}>{value || '""'}</small>
              )}
            </button>
          </div>
        );
      })}
    </div>
  );
}
