import { useEffect, useMemo, useRef, useState } from 'react';
import { materialToSourceBundleItem } from '@/data/workspaceCandidates';
import { formatUserFacingError } from '@/domain/format/errors';
import { useMaterialUpload } from '@/hooks/materials/useMaterialUpload';
import { useProjectMaterials } from '@/hooks/materials/useProjectMaterials';
import { usePinsCrud } from '@/hooks/pins/usePinsCrud';
import { archiveMaterial } from '@/infrastructure/materials';
import { getSharedApiClient } from '@/infrastructure/sharedApiClient';
import { usePinsStore } from '@/store/pinsStore';
import type { WorkspaceCandidate } from '@/types/workspaces';
import type { LiveContext } from './useLiveWorkspaceChat';
import { useWorkspaceFlow } from './useWorkspaceFlow';

// Import pins are project preferences. Only an explicit source upload also
// attaches material to a particular workspace, guarded by its inspected revision.
export function useWorkspaceChatSources(
  {
    candidate,
    view,
    activity,
    canEdit,
  }: Omit<LiveContext, 'view'> & { view?: LiveContext['view'] },
  revision: number | undefined
) {
  const { projectId, id: workspaceId } = candidate;
  const { fetch: refreshPins, add, remove } = usePinsCrud();
  const { saveDraft } = useWorkspaceFlow();
  const { upload } = useMaterialUpload();
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const running = useRef(false);
  const scope = useMemo(() => ({ active: false }), [projectId, workspaceId, canEdit]);
  const pins = usePinsStore((s) => (s.currentProjectId === projectId ? s.pins : undefined));
  const ready = usePinsStore((s) => s.currentProjectId === projectId && s.initialized);
  const loadError = usePinsStore((s) => s.currentProjectId === projectId && s.error);
  const pinned = (pins ?? []).filter((p) => p.type === 'import');
  const inventory = useProjectMaterials(projectId, canEdit && (opened || !!pinned.length));
  useEffect(() => {
    scope.active = true;
    if (canEdit) void refreshPins(projectId);
    return () => {
      scope.active = false;
    };
  }, [canEdit, scope, projectId, refreshPins]);

  const documents = new Map<string, { title: string; tokens?: number }>();
  for (const material of inventory.materials)
    documents.set(material.id, { title: material.title, tokens: material.token_estimate });
  const attached = new Set<string>();
  for (const source of view?.sources ?? candidate.sourceBundle) {
    if (source.materialId) attached.add(source.materialId);
    if (source.materialId)
      documents.set(source.materialId, {
        title: source.title || source.materialId,
        ...(documents.get(source.materialId) ?? {}),
      });
  }
  const included = new Set(pinned.map((p) => p.ref_id).filter((id) => documents.has(id)));
  const choices = Array.from(documents, ([id, info]) => ({
    ...info,
    id,
    included: included.has(id),
    attached: attached.has(id),
    /** Nothing uses it now, so it can leave the list. */
    unused: !included.has(id) && !attached.has(id),
  }));

  function ownsProject() {
    return scope.active && usePinsStore.getState().currentProjectId === projectId;
  }
  function run(action: () => Promise<void>) {
    if (!canEdit || !ownsProject() || !ready || running.current) return;
    running.current = true;
    setError('');
    setBusy(true);
    void action()
      .catch((cause) => {
        if (scope.active) setError(formatUserFacingError(cause, 'Could not update sources.'));
      })
      .finally(() => {
        running.current = false;
        if (scope.active) setBusy(false);
      });
  }
  async function include(id: string, selected: boolean) {
    const existing = usePinsStore.getState().getPinByRef('import', id);
    if (existing && !selected) await remove(existing.id);
    if (!existing && selected) await add(projectId, 'import', id);
    if (ownsProject() && usePinsStore.getState().isPinned('import', id) !== selected)
      throw new Error('Source selection could not be updated.');
  }
  function uploadSource(file: File) {
    if (!view || revision === undefined) return;
    run(async () => {
      const material = await upload(projectId, file);
      if (!ownsProject()) return;
      void inventory.refresh();
      const saved = await getSharedApiClient().workspaces.get(projectId, workspaceId);
      if (!ownsProject()) return;
      const current = saved.workspace as unknown as WorkspaceCandidate;
      if (
        current.projectId !== projectId ||
        current.id !== workspaceId ||
        current.targetBranch !== view.basis.refName ||
        current.status === 'committed' ||
        current.revision !== revision
      )
        throw new Error('File uploaded. Refresh the draft before adding this source.');
      const source = materialToSourceBundleItem(material);
      const sourceBundle = [
        ...current.sourceBundle.filter((item) => item.id !== source.id),
        source,
      ];
      try {
        await saveDraft({ ...current, sourceBundle });
      } catch {
        throw new Error(
          'File uploaded. Could not attach it to this draft. Refresh to check sources.'
        );
      }
      if (!ownsProject()) return;
      activity.refresh();
      await include(material.id, true);
    });
  }
  return {
    ids: [...included],
    choices,
    busy,
    ready,
    initializing: canEdit && !loadError && (!ready || (!!pinned.length && inventory.loading)),
    error,
    loadError,
    loading: inventory.loading,
    inventoryError: inventory.error,
    open: () => setOpened(true),
    report: setError,
    retry: () => {
      void refreshPins(projectId);
      void inventory.refresh();
    },
    canUpload: !!view,
    uploadSource,
    removeSource: (id: string) =>
      run(async () => {
        await archiveMaterial(projectId, id);
        await inventory.refresh();
      }),
    toggle: (id: string, included: boolean) => run(() => include(id, included)),
  };
}
