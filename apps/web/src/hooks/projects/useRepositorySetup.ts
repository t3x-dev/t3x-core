import type { PublicRepository } from '@t3x-dev/api-client';
import { useRef, useState } from 'react';
import { createConversation } from '@/commands/conversations';
import { createProject } from '@/commands/projects';
import { importProject } from '@/commands/projects/projectFile';
import { getProjectWorkspaceStarterCandidate } from '@/data/workspaceCandidates';
import { changeProjectVisibility } from '@/infrastructure/projects';
import { getSessionUser } from '@/infrastructure/session';
import { saveWorkspaceDraft } from '@/queries/workspaces';
import { apiProjectToSummary, useProjectStore } from '@/store/projectStore';
import type { Project } from '@/types/api';
import type { WorkspaceCandidate } from '@/types/workspaces';

/** Something public that a new project can start from. */
export type ProjectSource = NonNullable<PublicRepository['use']>;

export interface RepositorySetupInput {
  name: string;
  owner: string;
  visibility: 'private' | 'public';
  /** Without a source the project starts empty. */
  source?: ProjectSource;
  /** False keeps the structure of the source and leaves its content out. */
  withContent?: boolean;
  /** A project file from another T3X. It brings everything, so there is no source then. */
  file?: File;
}

function startFrom(source: ProjectSource, withContent: boolean) {
  return source.kind === 'template'
    ? {
        template: {
          name: source.name,
          version: source.version,
          hash: source.hash,
          with_content: withContent,
        },
      }
    : { copy: { project_id: source.projectId, with_content: withContent } };
}

/** Creates one project. After a failure the same call continues where it stopped. */
export function useRepositorySetup() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const progress = useRef<{
    input?: RepositorySetupInput;
    project?: Project;
    workspace?: WorkspaceCandidate;
    conversation?: string;
  }>({});
  const busy = useRef(false);

  /** The server fills a project that has a source. An empty one gets its Workspace and chat here. */
  async function openWorkspace(id: string, name: string) {
    const state = progress.current;
    if (!state.workspace) {
      const starter = getProjectWorkspaceStarterCandidate(
        id,
        [],
        'main',
        null,
        getSessionUser()?.id
      );
      state.workspace = (await saveWorkspaceDraft(id, starter.id, starter)).workspace;
    }
    state.conversation ??= (
      await createConversation(id, `${name} source chat`, undefined, undefined, {
        target_branch: 'main',
        workspace_id: state.workspace.id,
      })
    ).conversation_id;
  }

  async function create(input: RepositorySetupInput) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    const state = progress.current;
    state.input ??= input;
    const { name, owner, visibility, source, withContent = true, file } = state.input;
    try {
      state.project ??= file
        ? await importProject(file, name.trim(), owner)
        : await createProject(
            name.trim(),
            undefined,
            owner,
            undefined,
            source
              ? startFrom(source, withContent)
              : visibility === 'public'
                ? {
                    visibility,
                    confirm_publication: true,
                    public_reading: 'values',
                    public_issues: 'everyone',
                  }
                : undefined
          );
      setStarted(true);
      const id = state.project.project_id;
      const store = useProjectStore.getState();
      if (!store.projects.some((project) => project.id === id))
        store.addToProjects(apiProjectToSummary(state.project));
      if (!source && !file) await openWorkspace(id, name);
      if (visibility === 'public' && state.project.visibility !== 'public')
        await changeProjectVisibility(id, {
          expected_visibility: 'private',
          visibility,
          confirm_publication: true,
          public_reading: 'values',
          public_issues: 'everyone',
        });
      return { project: state.project, workspaceId: state.workspace?.id };
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : 'Try again.';
      setError(
        state.project
          ? `Your project is created, but its setup did not finish. ${reason}`
          : `The project was not created. ${reason}`
      );
      if (!state.project) state.input = undefined;
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return { create, pending, error, started };
}
