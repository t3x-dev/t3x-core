'use client';

import type { NodeProps } from '@xyflow/react';
import { Handle, Position } from '@xyflow/react';
import { Box, Link as LinkIcon, Paperclip } from 'lucide-react';
import { memo } from 'react';
import { truncate } from '@/domain/format/truncate';
import { cn } from '@/utils/cn';
import type { TreeNodeData } from './treeGraphUtils';

// ── Extended node data with delta state markers ──

interface TreeNodeDataWithState extends TreeNodeData {
  state?: 'added' | 'updated' | 'removed' | 'conflict';
  updatedSlots?: string[];
}

type TreeNodeProps = NodeProps & { data: TreeNodeDataWithState };

// ── Helpers ──

/** Convert snake_case to Title Case: "travel_plan" → "Travel Plan" */
function toTitleCase(s: string): string {
  return s
    .split('_')
    .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ');
}

/** Format a number with locale separators */
function formatNumber(n: number): string {
  return n.toLocaleString();
}

// ── Slot value renderer ──

function isSlotRef(v: unknown): v is { ref: string } {
  return (
    typeof v === 'object' &&
    v !== null &&
    'ref' in v &&
    typeof (v as { ref: unknown }).ref === 'string'
  );
}

function isInlineNode(v: unknown): v is { type: string; slots: Record<string, unknown> } {
  return (
    typeof v === 'object' &&
    v !== null &&
    'type' in v &&
    'slots' in v &&
    typeof (v as { type: unknown }).type === 'string'
  );
}

function SlotValueDisplay({ value }: { value: unknown }) {
  if (typeof value === 'string') {
    const display = truncate(value, 30);
    return (
      <span className="text-foreground" title={value.length > 30 ? value : undefined}>
        &quot;{display}&quot;
      </span>
    );
  }

  if (typeof value === 'number') {
    return <span className="text-[var(--status-info)]">{formatNumber(value)}</span>;
  }

  if (isSlotRef(value)) {
    return (
      <span className="text-[var(--source)] inline-flex items-center gap-0.5">
        <LinkIcon className="h-3 w-3" />
        <span>{value.ref}</span>
      </span>
    );
  }

  if (isInlineNode(value)) {
    const slotCount = Object.keys(value.slots).length;
    return (
      <span className="text-muted-foreground inline-flex items-center gap-1">
        <span>▶</span>
        <span>
          {toTitleCase(value.type)} ({slotCount} slot{slotCount !== 1 ? 's' : ''})
        </span>
      </span>
    );
  }

  if (Array.isArray(value)) {
    let itemOffset = 0;
    return (
      <span className="flex flex-col gap-0.5">
        {value.map((item) => {
          const itemKey = `item-${itemOffset}-${JSON.stringify(item)}`;
          itemOffset += 1;
          return (
            <span key={itemKey} className="flex items-start gap-1">
              <span className="text-muted-foreground">•</span>
              <SlotValueDisplay value={item} />
            </span>
          );
        })}
      </span>
    );
  }

  // fallback
  return <span className="text-muted-foreground">{String(value)}</span>;
}

// ── TreeNodeView Component ──

function TreeNodeComponent({ data, selected }: TreeNodeProps) {
  const { treeType, slots, source, state, updatedSlots } = data;
  const updatedSet = new Set(updatedSlots ?? []);

  // State-based container classes
  const stateClasses = cn(
    // Base
    'relative overflow-visible rounded-lg border bg-[var(--surface-card)] shadow-sm min-w-[200px] max-w-[320px]',
    // Normal border
    !state && !selected && 'border-[var(--stroke-divider)]',
    // Selected
    selected && 'border-[var(--action)] bg-[var(--action-soft)]',
    // State markers
    state === 'added' && 'border-l-4 border-l-[var(--status-success)]',
    state === 'updated' && 'border-l-4 border-l-[var(--accent-pending)]',
    state === 'removed' && 'opacity-40 line-through',
    state === 'conflict' && 'border-2 border-[var(--status-error)]'
  );

  // Inline style for the origin-pulse glow on newly added nodes
  const addedGlowStyle: React.CSSProperties | undefined =
    state === 'added'
      ? {
          boxShadow: '0 0 12px 2px color-mix(in srgb, var(--status-success) 50%, transparent)',
          animation: 'frameOriginPulse 2s ease-out forwards',
        }
      : undefined;

  return (
    <div className={stateClasses} style={addedGlowStyle}>
      {/* Keytree for origin pulse glow */}
      {state === 'added' && (
        <style>{`
          @keyframes frameOriginPulse {
            0% { box-shadow: 0 0 12px 2px color-mix(in srgb, var(--status-success) 50%, transparent); }
            50% { box-shadow: 0 0 18px 4px color-mix(in srgb, var(--status-success) 35%, transparent); }
            100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--status-success) 0%, transparent); }
          }
        `}</style>
      )}
      {/* Connection handles */}
      <Handle
        type="target"
        position={Position.Left}
        className="!w-2 !h-2 !bg-[var(--text-tertiary)]"
      />
      <Handle
        type="source"
        position={Position.Right}
        className="!w-2 !h-2 !bg-[var(--text-tertiary)]"
      />

      {/* Title bar */}
      <div className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--surface-app)] rounded-t-lg border-b border-[var(--stroke-divider)]">
        <Box className="h-3.5 w-3.5 text-[var(--text-tertiary)] shrink-0" />
        <span className="text-sm font-medium text-[var(--text-primary)] truncate">
          {toTitleCase(treeType)}
        </span>
      </div>

      {/* Slots area */}
      {Object.keys(slots).length > 0 && (
        <div className="px-3 py-2 space-y-1 border-b border-[var(--stroke-divider)]">
          {Object.entries(slots).map(([key, value]) => (
            <div
              key={key}
              className={cn(
                'group flex items-start gap-1.5 text-xs font-mono',
                updatedSet.has(key) && 'bg-[var(--status-warning-muted)] -mx-1 px-1 rounded'
              )}
            >
              <span className="text-[var(--text-tertiary)] shrink-0">{key}:</span>
              <div className="flex-1 min-w-0">
                <SlotValueDisplay value={value} />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Footer */}
      {source && (
        <div className="flex items-center justify-between px-3 py-1 text-[10px] text-[var(--text-tertiary)]">
          <span className="inline-flex items-center gap-0.5">
            <Paperclip className="h-2.5 w-2.5" />
            <span>{source}</span>
          </span>
        </div>
      )}
    </div>
  );
}

export const TreeNodeView = memo(TreeNodeComponent);
