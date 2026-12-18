/**
 * useSourceContextData — Fetches conversation turn context for commit source display.
 *
 * Extracted from CommitSourceContext to separate data fetching from rendering.
 */

import { useEffect, useState } from 'react';
import { formatUserFacingError } from '@/domain/format/errors';
import { checkContentIntegrity } from '@/domain/format/truncationUtils';
import * as api from '@/infrastructure';
import type {
  ContentIntegrityStatus,
  NodeWithHighlight,
  TurnWithHighlights,
} from '@/types/sourceContext';

export function useSourceContextData(
  turnHashes: string[],
  byTurn: Map<string, NodeWithHighlight[]>,
  compact: boolean
) {
  const [turnData, setTurnData] = useState<Map<string, TurnWithHighlights>>(new Map());
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (turnHashes.length === 0) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;

    const fetchAll = async () => {
      setIsLoading(true);

      // --- Fetch turns ---
      const newTurnData = new Map<string, TurnWithHighlights>();
      const hashesToFetch = compact ? turnHashes.slice(0, 2) : turnHashes;

      const turnPromises = hashesToFetch.map(async (turnHash) => {
        const nodeGroup = byTurn.get(turnHash) || [];
        const highlights = nodeGroup.map((s) => s.highlight);

        try {
          const context = await api.fetchTurnContextCached(turnHash, {
            before: 0,
            after: 0,
          });

          const integrityStatus = new Map<string, ContentIntegrityStatus>();
          if (context?.target_turn?.content) {
            for (const sg of nodeGroup) {
              const status = checkContentIntegrity(
                sg.node.text,
                context.target_turn.content,
                sg.highlight.start,
                sg.highlight.end,
                sg.node.anchor_type
              );
              integrityStatus.set(sg.node.id, status);
            }
          }

          if (!cancelled) {
            newTurnData.set(turnHash, {
              turnHash,
              context,
              highlights,
              nodes: nodeGroup,
              loading: false,
              error: null,
              integrityStatus,
            });
          }
        } catch (err) {
          const errorMsg = formatUserFacingError(err, 'Failed to load context.');
          if (!cancelled) {
            newTurnData.set(turnHash, {
              turnHash,
              context: null,
              highlights,
              nodes: nodeGroup,
              loading: false,
              error: errorMsg,
              integrityStatus: new Map(),
            });
          }
        }
      });

      await Promise.all(turnPromises);

      if (!cancelled) {
        setTurnData(newTurnData);
        setIsLoading(false);
      }
    };

    fetchAll();

    return () => {
      cancelled = true;
    };
  }, [turnHashes, byTurn, compact]);

  return { turnData, isLoading };
}
