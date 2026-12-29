import { useCallback, useEffect, useState } from 'react';
import { changeProjectVisibility } from '@/commands/projects/changeProjectVisibility';
import { formatUserFacingError } from '@/domain/format/errors';
import { fetchProject } from '@/queries/projects';
import { useProjectStore } from '@/store/projectStore';
import type { ProjectVisibility } from '@/types/api';

function errorCode(error: unknown): string | null {
  let current = error;
  const seen = new Set<object>();
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string') return code;
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

export function useProjectVisibility(projectId: string) {
  const [currentVisibility, setCurrentVisibility] = useState<ProjectVisibility | null>(null);
  const [sharesValues, setSharesValues] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<'saved' | 'current' | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const project = await fetchProject(projectId);
      setCurrentVisibility(project.visibility);
      setSharesValues(project.public_reading === 'values');
      setError(null);
      useProjectStore.getState().updateProject(projectId, { visibility: project.visibility });
      return true;
    } catch (loadError) {
      setCurrentVisibility(null);
      setError(formatUserFacingError(loadError, 'Failed to load project visibility.'));
      return false;
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = useCallback(
    async (visibility: ProjectVisibility, publicationConfirmed: boolean) => {
      if (!currentVisibility) return;
      if (visibility === currentVisibility && (visibility !== 'public' || sharesValues)) return;
      setSaving(true);
      setSaved(null);
      setError(null);
      try {
        const result = await changeProjectVisibility(projectId, {
          expected_visibility: currentVisibility,
          visibility,
          confirm_publication: visibility === 'public' ? publicationConfirmed : undefined,
          public_reading: visibility === 'public' ? 'values' : undefined,
        });
        setCurrentVisibility(result.project.visibility);
        setSharesValues(result.project.public_reading === 'values');
        setSaved(result.changed ? 'saved' : 'current');
        useProjectStore.getState().updateProject(projectId, {
          visibility: result.project.visibility,
        });
      } catch (saveError) {
        if (errorCode(saveError) === 'CONFLICT') {
          const refreshed = await load();
          setError(
            refreshed
              ? 'Project visibility changed elsewhere. The current value has been refreshed.'
              : 'Project visibility changed elsewhere. Reload visibility before trying again.'
          );
        } else {
          setError(formatUserFacingError(saveError, 'Failed to update project visibility.'));
        }
      } finally {
        setSaving(false);
      }
    },
    [currentVisibility, sharesValues, load, projectId]
  );

  return {
    clearError: () => {
      setError(null);
      setSaved(null);
    },
    saved,
    currentVisibility,
    sharesValues,
    reload: load,
    error,
    loading,
    save,
    saving,
  };
}
