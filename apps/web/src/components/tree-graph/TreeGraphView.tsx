'use client';

import type { SemanticContent } from '@t3x-dev/core';
import type { Edge, Node } from '@xyflow/react';
import {
  Background,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { getLayoutedElements } from '@/components/shared/elkLayout';
import { cn } from '@/utils/cn';
import { RelationEdge, RelationEdgeMarkerDefs } from './RelationEdge';
import { TreeGraphToolbar } from './TreeGraphToolbar';
import { TreeNodeView } from './TreeNodeView';
import {
  filterByZoomLevel,
  semanticToFlowElements,
  type TreeNodeData,
  type ZoomLevel,
} from './treeGraphUtils';

// ── Custom type registrations ──

const nodeTypes = { treeNode: TreeNodeView };
const edgeTypes = { relationEdge: RelationEdge };

// ── Props ──

interface TreeGraphViewProps {
  content: SemanticContent;
  changeState?: Record<string, 'added' | 'updated' | 'removed'>;
  updatedSlots?: Record<string, string[]>;
  className?: string;
}

// ── Inner component (needs ReactFlowProvider context) ──

function TreeGraphInner({ content, changeState, updatedSlots, className }: TreeGraphViewProps) {
  const [zoomLevel, setZoomLevel] = useState<ZoomLevel>('overview');
  const [selectedNodeId, setSelectedNodeId] = useState<string | undefined>();

  const [nodes, setNodes, onNodesChange] = useNodesState([] as Node[]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([] as Edge[]);
  const { fitView } = useReactFlow();

  // Filtered content based on zoom level
  const filtered = useMemo(
    () => filterByZoomLevel(content, zoomLevel, selectedNodeId),
    [content, zoomLevel, selectedNodeId]
  );

  // Convert to flow elements, merge changeState, run layout
  useEffect(() => {
    let cancelled = false;

    async function layout() {
      const { nodes: rawNodes, edges: rawEdges } = semanticToFlowElements(filtered);

      // Merge change state into node data
      const nodesWithState: Node<TreeNodeData>[] = rawNodes.map((node) => ({
        ...node,
        data: {
          ...node.data,
          ...(changeState?.[node.id] ? { state: changeState[node.id] } : {}),
          ...(updatedSlots?.[node.id] ? { updatedSlots: updatedSlots[node.id] } : {}),
        },
      }));

      const layoutedNodes = await getLayoutedElements(nodesWithState, rawEdges, {
        direction: 'RIGHT',
      });

      if (cancelled) return;

      setNodes(layoutedNodes);
      setEdges(rawEdges);

      // fitView after React has rendered the new nodes
      requestAnimationFrame(() => {
        if (!cancelled) fitView({ padding: 0.15, duration: 300 });
      });
    }

    layout();
    return () => {
      cancelled = true;
    };
  }, [filtered, changeState, updatedSlots, setNodes, setEdges, fitView]);

  // Track selected node
  const handleSelectionChange = useCallback(({ nodes: selected }: { nodes: Node[] }) => {
    setSelectedNodeId(selected.length > 0 ? selected[0].id : undefined);
  }, []);

  return (
    <div className={cn('relative h-full w-full', className)}>
      {/* Toolbar */}
      <div className="absolute top-3 left-3 z-10">
        <TreeGraphToolbar
          zoomLevel={zoomLevel}
          onZoomLevelChange={setZoomLevel}
          hasSelectedNode={!!selectedNodeId}
        />
      </div>

      {/* ReactFlow canvas */}
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onSelectionChange={handleSelectionChange}
        nodesConnectable={false}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        fitView
        minZoom={0.1}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
      >
        <Background />
        <Controls showInteractive={false} />
        <RelationEdgeMarkerDefs />
      </ReactFlow>
    </div>
  );
}

// ── Public component (wraps with Provider) ──

export function TreeGraphView(props: TreeGraphViewProps) {
  return (
    <ReactFlowProvider>
      <TreeGraphInner {...props} />
    </ReactFlowProvider>
  );
}
