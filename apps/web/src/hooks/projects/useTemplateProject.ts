import type { CreateProjectInput } from '@t3x-dev/api-client';
import { useState } from 'react';
import { createProject } from '@/commands/projects';
import { apiProjectToSummary, useProjectStore } from '@/store/projectStore';
import type { Project } from '@/types/api';

export type TemplateRelease = Omit<NonNullable<CreateProjectInput['template']>, 'with_content'>;

/** Creates a private project from a published Schema. The server fills and commits it in one step. */
export function useTemplateProject(template: TemplateRelease) {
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
        template: { ...template, with_content: withContent },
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
