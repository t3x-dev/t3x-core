import { useCallback, useEffect, useState } from 'react';
import { changeProjectVisibility } from '@/commands/projects/changeProjectVisibility';
import { formatUserFacingError, rawCode } from '@/domain/format/errors';
import { fetchProject } from '@/queries/projects';
import { useProjectStore } from '@/store/projectStore';
import type { ProjectPublicIssues, ProjectPublicReading, ProjectVisibility } from '@/types/api';

export function useProjectVisibility(projectId: string) {
  const [currentVisibility, setCurrentVisibility] = useState<ProjectVisibility | null>(null);
  const [publicReading, setPublicReading] = useState<ProjectPublicReading>('introduction');
  const [publicIssues, setPublicIssues] = useState<ProjectPublicIssues>('off');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<'saved' | 'current' | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const project = await fetchProject(projectId);
      setCurrentVisibility(project.visibility);
      setPublicReading(project.public_reading ?? 'introduction');
      setPublicIssues(project.public_issues ?? 'off');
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
    async (
      visibility: ProjectVisibility,
      publicationConfirmed: boolean,
      reading: ProjectPublicReading,
      issues: ProjectPublicIssues
    ) => {
      if (!currentVisibility) return;
      if (
        visibility === currentVisibility &&
        (visibility !== 'public' || (reading === publicReading && issues === publicIssues))
      )
        return;
      setSaving(true);
      setSaved(null);
      setError(null);
      try {
        const result = await changeProjectVisibility(projectId, {
          expected_visibility: currentVisibility,
          visibility,
          confirm_publication: visibility === 'public' ? publicationConfirmed : undefined,
          public_reading: visibility === 'public' ? reading : undefined,
          public_issues: visibility === 'public' ? issues : undefined,
        });
        setCurrentVisibility(result.project.visibility);
        setPublicReading(result.project.public_reading ?? 'introduction');
        setPublicIssues(result.project.public_issues ?? 'off');
        setSaved(result.changed ? 'saved' : 'current');
        useProjectStore.getState().updateProject(projectId, {
          visibility: result.project.visibility,
        });
      } catch (saveError) {
        if (rawCode(saveError) === 'CONFLICT') {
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
    [currentVisibility, publicReading, publicIssues, load, projectId]
  );

  return {
    clearError: () => {
      setError(null);
      setSaved(null);
    },
    saved,
    currentVisibility,
    publicReading,
    publicIssues,
    reload: load,
    error,
    loading,
    save,
    saving,
  };
}
