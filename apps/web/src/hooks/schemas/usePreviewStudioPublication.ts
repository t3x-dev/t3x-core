'use client';

import type { StudioPublishInput } from '@t3x-dev/api-client';
import { useCallback } from 'react';
import { previewStudioPublication } from '@/infrastructure/schemaStudio';

export function usePreviewStudioPublication(projectId: string, workspaceId: string) {
  return useCallback(
    (input: StudioPublishInput) => previewStudioPublication(projectId, workspaceId, input),
    [projectId, workspaceId]
  );
}
