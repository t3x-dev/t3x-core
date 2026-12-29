import type { PublicRepository } from '@t3x-dev/api-client';
import { useState } from 'react';
import { createProject } from '@/commands/projects';
import { apiProjectToSummary, useProjectStore } from '@/store/projectStore';
import type { Project } from '@/types/api';

export type ProjectSource = NonNullable<PublicRepository['use']>;

/** Creates a private project from something public. The server fills and commits it in one step. */
export function useProjectCopy(source: ProjectSource) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  async function create(
    owner: string,
    name: string,
    withContent: boolean
  ): Promise<Project | null> {
    setPending(true);
    setError(undefined);
    try {
      const project = await createProject(name, undefined, owner, undefined, {
        ...(source.kind === 'template'
          ? {
              template: {
                name: source.name,
                version: source.version,
                hash: source.hash,
                with_content: withContent,
              },
            }
          : { copy: { project_id: source.projectId, with_content: withContent } }),
      });
      useProjectStore.getState().addToProjects(apiProjectToSummary(project));
      return project;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The project was not created. Try again.');
      setPending(false);
      return null;
    }
  }
  return { create, pending, error };
}
