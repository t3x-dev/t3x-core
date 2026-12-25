'use client';

import type { AddStudioCandidate } from '@t3x-dev/api-client';
import { useEffect, useRef, useState } from 'react';
import { repositoryBranchHref } from '@/domain/project/repoPath';
import { schemaSourceKey } from '@/domain/schemas/schemaProvenance';
import { useQuery } from '@/hooks/shared/useQuery';
import {
  addStudioCandidate,
  previewStudioSelection,
  readRepositorySchemaStartup,
} from '@/infrastructure/schemaStudio';
import { getSessionReadEpoch, getSessionUserId } from '@/infrastructure/session';
import { fetchProject } from '@/queries/project';
import { useStudioSchemaEditCandidate } from './useStudioSchemaEditCandidate';

export type SchemaImportTarget = { projectId: string; branch: string; workspaceId: string };

async function readTarget(
  { projectId, branch, workspaceId }: SchemaImportTarget,
  signal: AbortSignal
) {
  const project = await fetchProject(projectId, false);
  if (project.project_id !== projectId || !project.namespace)
    throw new Error('This project does not have an available repository address.');
  const startup = await readRepositorySchemaStartup(
    project.namespace,
    project.name,
    branch,
    workspaceId,
    signal
  );
  const workspace = startup.workspace;
  if (!startup.project.can_edit) throw new Error('You do not have edit access to this project.');
  if (
    startup.project.project_id !== projectId ||
    !startup.address.canonical_path ||
    startup.address.redirect ||
    startup.branch?.name !== branch ||
    workspace?.projectId !== projectId ||
    workspace.id !== workspaceId ||
    workspace.targetBranch !== branch ||
    typeof workspace.revision !== 'number' ||
    !Array.isArray(workspace.schemaBindings)
  )
    throw new Error('This Workspace is no longer available on the selected branch.');
  const { schemaActivity, schemaBindings, revision } = workspace;
  if (
    !schemaActivity ||
    typeof schemaActivity !== 'object' ||
    !('hasEditCandidate' in schemaActivity) ||
    !('hasPendingTask' in schemaActivity)
  )
    throw new Error('Could not check the current Schema. Reopen the project to try again.');
  return {
    projectName: `${startup.project.namespace} / ${startup.project.name}`,
    workspaceName: typeof workspace.title === 'string' ? workspace.title.trim() : undefined,
    path: startup.address.canonical_path,
    revision,
    empty:
      schemaActivity.hasEditCandidate === false &&
      schemaActivity.hasPendingTask === false &&
      !schemaBindings.length,
  };
}

export function useSchemaReleaseImport(
  target: SchemaImportTarget,
  source: AddStudioCandidate,
  returnTo?: string
) {
  const { projectId, workspaceId, branch } = target;
  const destination = useQuery({
    queryKey: ['schema-release-import', projectId, workspaceId, branch],
    queryFn: (signal) => readTarget(target, signal),
    staleTime: 0,
  });
  const edit = useStudioSchemaEditCandidate(
    projectId,
    destination.data?.empty ? workspaceId : '',
    destination.data?.revision,
    true
  );
  const mounted = useRef(false);
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [sourceSaved, setSourceSaved] = useState(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function confirm() {
    const checked = destination.data;
    if (!checked || destination.error || destination.isLoading || busy.current) return;
    busy.current = true;
    setPending(true);
    setError(undefined);
    const user = getSessionUserId();
    const epoch = getSessionReadEpoch();
    const isCurrent = () =>
      mounted.current && user === getSessionUserId() && epoch === getSessionReadEpoch();
    try {
      const pinned = await addStudioCandidate(projectId, source);
      if (!isCurrent()) return;
      setSourceSaved(true);
      const pin = pinned.source;
      if (
        !pinned.available ||
        pinned.projectId !== projectId ||
        !pin ||
        pin.projectId !== (source.sourceProjectId ?? null) ||
        pin.canonicalName !== source.canonicalName ||
        pin.version !== source.version ||
        pin.hash !== source.expectedHash
      )
        throw new Error('This exact release is no longer available.');
      const params = new URLSearchParams({ workspace: workspaceId });
      if (returnTo) params.set('returnTo', returnTo);
      if (checked.empty) {
        const preview = await previewStudioSelection(projectId, { candidateIds: [pinned.id] });
        if (!isCurrent()) return;
        if (!preview.report.valid || preview.compositionConflicts.length)
          throw new Error(
            preview.report.issues[0]?.message ?? 'Resolve the source definition before importing.'
          );
        const [previewSource] = preview.sources;
        if (
          preview.sources.length !== 1 ||
          !previewSource ||
          schemaSourceKey(previewSource) !== schemaSourceKey(pin)
        )
          throw new Error('The preview no longer matches the selected release.');
        await edit.save({
          workspaceId,
          candidateIds: [pinned.id],
          ifWorkspaceRevision: checked.revision,
          ifRevision: 0,
          retryKey: `schema-import:${pinned.id}:${checked.revision}`,
          origin: 'import',
          intent: 'Import the selected Schema release for editing.',
          localContribution: {},
          schemaDefinition: preview.schema,
          baseSchemaHash: preview.schemaHash,
        });
      } else {
        params.set('importSource', pinned.id);
      }
      if (isCurrent()) return repositoryBranchHref(checked.path, '/schemas', branch, params);
    } catch (cause) {
      if (isCurrent()) {
        setError(cause instanceof Error ? cause.message : 'Could not confirm this import.');
        destination.refetch();
      }
    } finally {
      busy.current = false;
      if (mounted.current) setPending(false);
    }
  }
  return { destination, confirm, pending, error, sourceSaved };
}
