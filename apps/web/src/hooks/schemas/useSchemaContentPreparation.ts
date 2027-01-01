'use client';

import type { SchemaPreparationInput, SchemaPreparationPreview } from '@t3x-dev/api-client';
import { useCallback } from 'react';
import {
  applySchemaContentPreparation,
  previewSchemaContentPreparation,
} from '@/infrastructure/schemaStudio';

export type SchemaPreparationAttempt = {
  data: SchemaPreparationPreview;
  input: SchemaPreparationInput;
  requestId: string;
};

export type PreparedSchemaDraft = {
  workspaceRevision: number;
  compositionRevision: number;
  refHead: string | null;
};

export function useSchemaContentPreparation(projectId: string, workspaceId: string) {
  const preview = useCallback(
    (input: SchemaPreparationInput) =>
      previewSchemaContentPreparation(projectId, workspaceId, input),
    [projectId, workspaceId]
  );
  const prepare = useCallback(
    async (
      { data, input, requestId }: SchemaPreparationAttempt,
      keepUnfinished = false
    ): Promise<PreparedSchemaDraft> => {
      const saved = await applySchemaContentPreparation(projectId, workspaceId, {
        ...input,
        previewHash: data.previewHash,
        requestId,
        ...(keepUnfinished ? { keepUnfinished } : {}),
      });
      return {
        workspaceRevision: saved.workspaceRevision,
        compositionRevision: saved.compositionRevision,
        refHead: data.refHead,
      };
    },
    [projectId, workspaceId]
  );
  return { preview, prepare };
}
