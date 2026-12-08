'use client';

import { useCallback } from 'react';
import {
  setProjectYSchemaLifecycle,
  setPublicYSchemaLifecycle,
  updateProjectYSchemaIdentity,
  updatePublicYSchemaIdentity,
} from '@/infrastructure/schemaComposition';
import type { SchemaFamilyPreview } from '@/types/schemas';

export function useYSchemaIdentityManagement(projectId: string, refresh: () => Promise<unknown>) {
  const updateIdentity = useCallback(
    async (
      family: SchemaFamilyPreview,
      update: { displayName: string; description: string; tags: string[] }
    ) => {
      if (
        !family.artifactId ||
        !family.metadataRevision ||
        (family.source !== 'team' && family.source !== 'community')
      ) {
        return;
      }
      if (family.ownerProjectId === null && family.publisherNamespaceId) {
        await updatePublicYSchemaIdentity(family.publisherNamespaceId, family.artifactId, {
          ifRevision: family.metadataRevision,
          ...update,
        });
      } else {
        await updateProjectYSchemaIdentity(projectId, family.artifactId, {
          ifRevision: family.metadataRevision,
          ...update,
        });
      }
      await refresh();
    },
    [projectId, refresh]
  );

  const setLifecycle = useCallback(
    async (family: SchemaFamilyPreview, action: 'archive' | 'restore') => {
      if (
        !family.artifactId ||
        !family.metadataRevision ||
        (family.source !== 'team' && family.source !== 'community')
      ) {
        return;
      }
      if (family.ownerProjectId === null && family.publisherNamespaceId) {
        await setPublicYSchemaLifecycle(
          family.publisherNamespaceId,
          family.artifactId,
          action,
          family.metadataRevision
        );
      } else {
        await setProjectYSchemaLifecycle(
          projectId,
          family.artifactId,
          action,
          family.metadataRevision
        );
      }
      await refresh();
    },
    [projectId, refresh]
  );

  return { setLifecycle, updateIdentity };
}
