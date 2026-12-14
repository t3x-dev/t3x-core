'use client';

/**
 * CommitSourceContext - Displays commit nodes with source context
 *
 * Instead of showing isolated nodes, this component displays the original
 * conversation turns with the committed nodes highlighted in green.
 *
 * Features:
 * - Groups nodes by turn_hash
 * - Fetches turn context from API
 * - Merges overlapping/adjacent highlights
 * - Shows turn separators between different turns
 * - Graceful fallback to node list on error
 *
 * Edge Case Handling (Issue #222):
 * - Source deleted: Shows gray "Source unavailable" badge with node text
 * - Very long turns (>2000 chars): Smart truncation with highlight visibility
 * - Multiple turns: Collapsible sections with expand/collapse
 * - Legacy data (no source): Falls back to node list view
 * - Content changed: Shows warning if source content doesn't match
 */

import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  GitFork,
  Leaf as LeafIcon,
  Loader2,
  MessageSquare,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { NodeWithHighlight } from '@/components/source-context/SourceConversationPanel';
import { SourceConversationPanel } from '@/components/source-context/SourceConversationPanel';
import { SourceNodeList } from '@/components/source-context/SourceNodeList';
import { useSourceContextData } from '@/hooks/shared/useSourceContextData';
import type { ColoredHighlightRange, HighlightColor, NodeWithSource } from '@/types/sourceContext';

// ═══════════════════════════════════════════════════════════════════════════
// Types (using shared types, keep local aliases for backward compatibility)
// ═══════════════════════════════════════════════════════════════════════════

/** ContentNode from commit content - alias for NodeWithSource */
type CommitContentNode = NodeWithSource;

interface CommitSourceContextProps {
  /** ContentNodes from commit content */
  nodes: CommitContentNode[];
  /** Compact mode for canvas preview (show first 2 turns only) */
  compact?: boolean;
  /** Default expanded state for turns (default: first turn expanded) */
  defaultExpanded?: boolean;
  /** Commit-level source refs (V4) for identifying leaf sources */
  sourceRefs?: Array<{ type: 'conversation' | 'leaf' | 'import'; id: string; title?: string }>;
}

/**
 * Map anchor_type to highlight color for visual differentiation.
 * - verbatim (default): green solid highlight
 * - paraphrase: amber dashed border
 * - inference: blue dotted border
 */
function anchorTypeToColor(anchorType?: string): HighlightColor {
  switch (anchorType) {
    case 'paraphrase':
      return 'amber';
    case 'inference':
      return 'blue';
    default:
      return 'green';
  }
}

/**
 * Build colored highlights from nodes with anchor_type info.
 * Returns coloredHighlights when mixed anchor_types exist, undefined otherwise.
 */
function _buildColoredHighlights(nodes: NodeWithHighlight[]): ColoredHighlightRange[] | undefined {
  const hasNonVerbatim = nodes.some((s) => s.node.anchor_type && s.node.anchor_type !== 'verbatim');
  if (!hasNonVerbatim) return undefined;

  return nodes.map((s) => ({
    start: s.highlight.start,
    end: s.highlight.end,
    color: anchorTypeToColor(s.node.anchor_type),
  }));
}

/**
 * Group nodes by source type: turn, leaf, or legacy (no source).
 */
function groupNodesBySource(nodes: CommitContentNode[]): {
  byTurn: Map<string, NodeWithHighlight[]>;
  byLeaf: Map<string, CommitContentNode[]>;
  withoutSource: CommitContentNode[];
} {
  const byTurn = new Map<string, NodeWithHighlight[]>();
  const byLeaf = new Map<string, CommitContentNode[]>();
  const withoutSource: CommitContentNode[] = [];

  for (const node of nodes) {
    // Group by turn if turn_hash exists
    if (node.source?.turn_hash) {
      const turnHash = node.source.turn_hash;
      const group = byTurn.get(turnHash) || [];
      group.push({
        node,
        turnHash,
        highlight: {
          start: node.source.start_char,
          end: node.source.end_char,
        },
      });
      byTurn.set(turnHash, group);
      continue;
    }

    // Group by leaf if leaf_id exists
    if (node.source?.leaf_id) {
      const leafId = node.source.leaf_id;
      const group = byLeaf.get(leafId) || [];
      group.push(node);
      byLeaf.set(leafId, group);
      continue;
    }

    // Legacy data without source
    withoutSource.push(node);
  }

  return { byTurn, byLeaf, withoutSource };
}

export function CommitSourceContext({
  nodes,
  compact = false,
  defaultExpanded = true,
  sourceRefs,
}: CommitSourceContextProps) {
  const [expandedTurns, setExpandedTurns] = useState<Set<string>>(new Set());

  // Track if user has interacted with expand/collapse to prevent auto-reset
  const hasUserInteracted = useRef(false);

  // Group nodes by source type
  const { byTurn, byLeaf, withoutSource } = useMemo(() => groupNodesBySource(nodes), [nodes]);

  // Group nodes by inheritance status
  const { inheritedNodes, inheritedByCommit } = useMemo(() => {
    const inherited: CommitContentNode[] = [];
    const byCommit = new Map<string, CommitContentNode[]>();

    for (const node of nodes) {
      if (node.inherited_from != null && node.inherited_from !== '') {
        inherited.push(node);
        const group = byCommit.get(node.inherited_from) || [];
        group.push(node);
        byCommit.set(node.inherited_from, group);
      }
    }

    return { inheritedNodes: inherited, inheritedByCommit: byCommit };
  }, [nodes]);

  const hasInheritedNodes = inheritedNodes.length > 0;

  // ContentNodes are only truly legacy if they have no source, aren't attributable to leaf sources,
  // and aren't inherited from parent commits.
  const hasLeafSourceRefs = (sourceRefs ?? []).some((r) => r.type === 'leaf');
  const allLegacy =
    withoutSource.length === nodes.length && !hasLeafSourceRefs && !hasInheritedNodes;

  // Get ordered list of unique turn hashes
  const turnHashes = useMemo(() => {
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const node of nodes) {
      if (!node.source?.turn_hash) continue;
      const hash = node.source.turn_hash;
      if (!seen.has(hash)) {
        seen.add(hash);
        ordered.push(hash);
      }
    }
    return ordered;
  }, [nodes]);

  // Get ordered list of unique leaf IDs (from nodes or sourceRefs)
  const leafIds = useMemo(() => {
    const seen = new Set<string>();
    const ordered: string[] = [];
    // From node-level leaf_id
    for (const node of nodes) {
      if (!node.source?.leaf_id) continue;
      const id = node.source.leaf_id;
      if (!seen.has(id)) {
        seen.add(id);
        ordered.push(id);
      }
    }
    // Also include leaf refs from commit-level sourceRefs not already found
    if (sourceRefs) {
      for (const ref of sourceRefs) {
        if (ref.type === 'leaf' && !seen.has(ref.id)) {
          seen.add(ref.id);
          ordered.push(ref.id);
        }
      }
    }
    return ordered;
  }, [nodes, sourceRefs]);

  // All section keys (inherited + turns + leaves) for expand/collapse
  const allSectionKeys = useMemo(() => {
    const keys: string[] = [];
    if (hasInheritedNodes) {
      keys.push('inherited');
    }
    keys.push(...turnHashes);
    keys.push(...leafIds.map((id) => `leaf:${id}`));
    return keys;
  }, [hasInheritedNodes, turnHashes, leafIds]);

  // Initialize expanded state only on first mount (don't reset on data changes)
  useEffect(() => {
    if (!hasUserInteracted.current && defaultExpanded && allSectionKeys.length > 0) {
      setExpandedTurns(new Set([allSectionKeys[0]]));
    }
  }, [allSectionKeys, defaultExpanded]);

  // Toggle section expansion (works for both turns and leaves)
  const toggleSection = useCallback((key: string) => {
    hasUserInteracted.current = true;
    setExpandedTurns((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }, []);

  // Expand all sections
  const expandAll = useCallback(() => {
    hasUserInteracted.current = true;
    setExpandedTurns(new Set(allSectionKeys));
  }, [allSectionKeys]);

  // Collapse all sections
  const collapseAll = useCallback(() => {
    hasUserInteracted.current = true;
    setExpandedTurns(new Set());
  }, []);

  const { turnData, isLoading } = useSourceContextData(turnHashes, byTurn, compact);

  // Handle empty nodes
  if (nodes.length === 0) {
    return (
      <div className="p-[var(--space-group)] bg-[var(--color-bg-subtle)] rounded-lg border border-[var(--color-border)]">
        <div className="flex items-center gap-2 mb-3">
          <MessageSquare size={14} className="text-[var(--color-text-muted)]" />
          <h3 className="font-semibold text-sm text-[var(--color-text-secondary)]">
            Source Context
          </h3>
        </div>
        <p className="text-center py-4 text-[var(--color-text-muted)] text-sm">No nodes</p>
      </div>
    );
  }

  // All legacy data - show simple node list
  if (allLegacy) {
    return (
      <div className="p-[var(--space-group)] bg-[var(--color-bg-subtle)] rounded-lg border border-[var(--color-border)]">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <MessageSquare size={14} className="text-[var(--color-text-muted)]" />
            <h3 className="font-semibold text-sm text-[var(--color-text-secondary)]">Frames</h3>
          </div>
          <span className="px-2 py-0.5 bg-[var(--hover-bg)] text-[var(--color-text-secondary)] text-xs rounded">
            Legacy format
          </span>
        </div>
        <SourceNodeList nodes={nodes} />
      </div>
    );
  }

  // Loading state
  if (isLoading) {
    return (
      <div className="p-[var(--space-group)] bg-[var(--color-bg-subtle)] rounded-lg border border-[var(--color-border)]">
        <div className="flex items-center gap-2 mb-3">
          <MessageSquare size={14} className="text-[var(--color-text-muted)]" />
          <h3 className="font-semibold text-sm text-[var(--color-text-secondary)]">
            Source Context
          </h3>
        </div>
        <div className="flex items-center justify-center py-8">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          <span className="ml-2 text-sm text-muted-foreground">Loading source context...</span>
        </div>
      </div>
    );
  }

  // Check if any content has integrity issues
  const hasIntegrityIssues = Array.from(turnData.values()).some((data) =>
    Array.from(data.integrityStatus.values()).includes('mismatch')
  );

  // Fallback to node list if no context could be loaded
  if (leafIds.length === 0 && !Array.from(turnData.values()).some((data) => data.context)) {
    return (
      <div className="p-[var(--space-group)] bg-[var(--color-bg-subtle)] rounded-lg border border-[var(--color-border)]">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <XCircle size={14} className="text-[var(--color-text-muted)]" />
            <h3 className="font-semibold text-sm text-[var(--color-text-secondary)]">Frames</h3>
          </div>
          <span className="px-2 py-0.5 bg-[var(--hover-bg)] text-[var(--color-text-secondary)] text-xs rounded">
            Source unavailable
          </span>
        </div>
        <SourceNodeList nodes={nodes} />
      </div>
    );
  }

  // Render turns and leaves with context (limit in compact mode)
  const hashesToRender = compact ? turnHashes.slice(0, 2) : turnHashes;
  const compactLeafLimit = Math.max(0, 2 - hashesToRender.length);
  const leafIdsToRender = compact ? leafIds.slice(0, compactLeafLimit) : leafIds;
  const totalSections = turnHashes.length + leafIds.length;
  const showCollapseControls = !compact && totalSections > 1;

  // Build summary text: "N nodes (X inherited) from M turns, K leaves"
  const summaryParts: string[] = [];
  if (turnHashes.length > 0) {
    summaryParts.push(`${turnHashes.length} turn${turnHashes.length !== 1 ? 's' : ''}`);
  }
  if (leafIds.length > 0) {
    summaryParts.push(`${leafIds.length} ${leafIds.length !== 1 ? 'leaves' : 'leaf'}`);
  }
  const inheritedNote = inheritedNodes.length > 0 ? ` (${inheritedNodes.length} inherited)` : '';
  const summaryText =
    summaryParts.length > 0
      ? `${nodes.length} node${nodes.length !== 1 ? 's' : ''}${inheritedNote} from ${summaryParts.join(', ')}`
      : `${nodes.length} node${nodes.length !== 1 ? 's' : ''}${inheritedNote}`;

  return (
    <div className="p-[var(--space-group)] bg-[var(--color-bg-subtle)] rounded-lg border border-[var(--color-border)]">
      {/* Header */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <MessageSquare size={14} className="text-[var(--status-success)]" />
          <h3 className="font-semibold text-sm text-[var(--color-text-secondary)]">
            Source Context
          </h3>
          {hasIntegrityIssues && (
            <span
              className="px-1.5 py-0.5 bg-[var(--status-warning-muted)] text-[var(--status-warning)] text-[0.65rem] rounded flex items-center gap-1"
              title="Some source content may have changed since this commit"
            >
              <AlertTriangle size={10} />
              Modified
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {showCollapseControls && (
            <div className="flex items-center gap-1 text-[0.65rem]">
              <button
                type="button"
                onClick={expandAll}
                className="text-[var(--status-info)] hover:text-[var(--status-info)] hover:underline"
              >
                Expand all
              </button>
              <span className="text-[var(--color-border)]">|</span>
              <button
                type="button"
                onClick={collapseAll}
                className="text-[var(--status-info)] hover:text-[var(--status-info)] hover:underline"
              >
                Collapse
              </button>
            </div>
          )}
          <span className="text-xs text-[var(--color-text-muted)]">{summaryText}</span>
        </div>
      </div>

      {/* Sections list */}
      <div className="space-y-[var(--space-item)]">
        {/* Inherited nodes section */}
        {hasInheritedNodes && (
          <div className="rounded-lg border border-[var(--status-info)]/20 overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection('inherited')}
              className="w-full flex items-center gap-2 p-2 bg-[var(--status-info-muted)] hover:bg-[var(--status-info-muted)] transition-colors text-left"
            >
              {expandedTurns.has('inherited') || compact ? (
                <ChevronDown size={14} className="text-[var(--status-info)] shrink-0" />
              ) : (
                <ChevronRight size={14} className="text-[var(--status-info)] shrink-0" />
              )}
              <GitFork size={14} className="text-[var(--status-info)] shrink-0" />
              <span className="flex-1 text-sm font-medium text-[var(--status-info)]">
                Inherited from Parent
              </span>
              <span className="px-1.5 py-0.5 bg-[var(--status-info-muted)] text-[var(--status-info)] text-[0.65rem] rounded">
                {inheritedNodes.length} node{inheritedNodes.length !== 1 ? 's' : ''}
              </span>
            </button>

            {(expandedTurns.has('inherited') || compact) && (
              <div className="p-3 bg-[var(--status-info-muted)]">
                {/* Group by source commit */}
                {Array.from(inheritedByCommit.entries()).map(([commitHash, groupNodes]) => (
                  <div key={commitHash} className="mb-3 last:mb-0">
                    <div className="flex items-center gap-2 mb-[var(--space-item)]">
                      <span className="text-[0.65rem] font-mono text-[var(--status-info)] bg-[var(--status-info-muted)] px-1.5 py-0.5 rounded">
                        {commitHash.slice(0, 16)}...
                      </span>
                      <span className="text-xs text-[var(--status-info)]">
                        {groupNodes.length} node{groupNodes.length !== 1 ? 's' : ''}
                      </span>
                    </div>
                    <ul className="space-y-1.5">
                      {groupNodes.map((node) => (
                        <li
                          key={node.id}
                          className="flex items-start gap-2 p-2 bg-[var(--color-bg-white)] rounded border border-[var(--status-info)]/20"
                        >
                          <span className="text-xs font-mono text-[var(--color-text-muted)] bg-[var(--color-bg-subtle)] px-1.5 py-0.5 rounded shrink-0">
                            {node.id}
                          </span>
                          <span className="text-[0.875rem] leading-relaxed text-[var(--color-text-secondary)] break-words">
                            {node.text}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Direct nodes - Turns list */}
        <SourceConversationPanel
          turnHashes={turnHashes}
          turnData={turnData}
          byTurn={byTurn}
          expandedTurns={expandedTurns}
          toggleSection={toggleSection}
          compact={compact}
        />

        {/* Historical source references recorded on the commit */}
        {leafIdsToRender.map((leafId) => {
          const sectionKey = `leaf:${leafId}`;
          const isExpanded = expandedTurns.has(sectionKey) || compact;
          const nodesForLeaf = byLeaf.get(leafId) ?? [];
          const title = sourceRefs?.find((ref) => ref.type === 'leaf' && ref.id === leafId)?.title;
          return (
            <div key={sectionKey} className="rounded-lg border border-[var(--color-border)]">
              <button
                type="button"
                onClick={() => toggleSection(sectionKey)}
                className="w-full flex items-center gap-2 p-2 bg-[var(--color-bg-subtle)] hover:bg-[var(--hover-bg)] text-left"
              >
                {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                <LeafIcon size={14} />
                <span className="flex-1 truncate text-sm">{title || leafId}</span>
                <span className="text-xs text-[var(--color-text-muted)]">Archived source</span>
              </button>
              {isExpanded && nodesForLeaf.length > 0 && (
                <div className="p-3">
                  <SourceNodeList nodes={nodesForLeaf} variant="highlighted" />
                </div>
              )}
            </div>
          );
        })}

        {/* Show indicator if there are more sections in compact mode */}
        {compact && totalSections > 2 && (
          <div className="text-center py-2 text-xs text-[var(--color-text-muted)]">
            +{totalSections - 2} more source{totalSections - 2 !== 1 ? 's' : ''}
          </div>
        )}

        {/* Legacy nodes without source info (only truly unresolved ones) */}
        {withoutSource.length > 0 && !allLegacy && (
          <div className="mt-3 pt-3 border-t border-[var(--color-border)]">
            <div className="flex items-center gap-2 mb-[var(--space-item)]">
              <span className="text-xs text-[var(--color-text-muted)]">
                {withoutSource.length} node
                {withoutSource.length !== 1 ? 's' : ''} without source info
              </span>
              <span className="px-1.5 py-0.5 bg-[var(--hover-bg)] text-[var(--color-text-secondary)] text-[0.65rem] rounded">
                Legacy
              </span>
            </div>
            <SourceNodeList nodes={withoutSource} />
          </div>
        )}
      </div>
    </div>
  );
}
