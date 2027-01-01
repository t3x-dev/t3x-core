'use client';

import type { StudioPreview } from '@t3x-dev/api-client';
import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { studioPublicationBlocker } from '@/domain/schemas/studioPublication';
import { useSessionReadEpoch } from '@/hooks/shared/useSession';

const StudioPublishDialog = dynamic(
  () => import('./StudioPublishDialog').then((module) => module.StudioPublishDialog),
  // Keep the page in place while the dialog loads.
  { loading: () => null }
);

export type PublicationAction = {
  open: () => void;
  blocker?: string;
  revision: number;
};

/** Both entry points pin the same checked input, including the ordered source selection. */
export function useSchemaPublication({
  projectId,
  workspaceId,
  preview,
  candidateIds,
  reason,
}: {
  projectId: string;
  workspaceId?: string;
  preview?: StudioPreview;
  candidateIds: string[];
  reason?: string;
}) {
  const epoch = useSessionReadEpoch();
  const scope = JSON.stringify([epoch, projectId, workspaceId]);
  const [opened, setOpened] = useState<{
    scope: string;
    preview: StudioPreview;
    ids: string[];
  }>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    setOpened(undefined);
  }, [scope]);
  const blocker =
    reason ??
    studioPublicationBlocker(preview, candidateIds) ??
    (preview?.workspace?.id !== workspaceId ? 'Check the schema again.' : undefined);
  const action: PublicationAction = {
    revision,
    blocker,
    open() {
      if (!blocker && preview && workspaceId) setOpened({ scope, preview, ids: [...candidateIds] });
    },
  };
  const valid =
    !blocker &&
    opened?.scope === scope &&
    JSON.stringify(opened.ids) === JSON.stringify(candidateIds);
  const dialog =
    opened?.scope === scope && workspaceId ? (
      <StudioPublishDialog
        projectId={projectId}
        workspaceId={workspaceId}
        candidateIds={opened.ids}
        preview={opened.preview}
        currentReviewHash={valid ? preview?.reviewHash : undefined}
        onPublished={() => setRevision((value) => value + 1)}
        onOpenChange={(open) => {
          if (!open) setOpened(undefined);
        }}
      />
    ) : null;
  return { action, dialog };
}
