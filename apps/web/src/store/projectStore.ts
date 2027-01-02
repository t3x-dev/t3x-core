/**
 * projectStore — pure Zustand state container per
 * docs/frontend-architecture-v2-zh.md §2.5. No I/O.
 *
 * Async actions (fetchProjects, addProject, deleteProject,
 * updateProjectModel) live in `hooks/useProjectCrud`.
 *
 * State-only selectors (`projects`, `initialized`, `loading`, `error`,
 * `notifyCallback`, `getProject`) remain on the store — existing consumers
 * reading those values need no change.
 */

import type { RepositoryAddress, RepositoryProfile } from '@t3x-dev/api-client';
import { create } from 'zustand';
import type { ApiCommit, Project, ProjectVisibility } from '@/types/api';
import type { NotifyCallback } from './shared';

export interface ProjectSummary {
  repositoryProfile?: RepositoryProfile;
  canEdit?: boolean;
  canManageAgentAccess?: boolean;
  startedFrom?: Project['started_from'];
  canDelete?: boolean;
  namespace?: string | null;
  namespaceId?: string | null;
  canonical_path?: string | null;
  path_status?: 'ready' | 'pending_migration';
  id: string;
  name: string;
  description: string;
  updatedAt: string;
  createdAt?: string;
  /** The newest commit. Null when there is none, and missing until it was read. */
  lastChange?: { message: string | null; at: string; changed_paths?: string[] } | null;
  owner: string;
  status: 'draft' | 'active' | 'paused';
  nodes: number;
  drafts: number;
  commitsCount: number;
  branchesCount: number;
  outputsCount?: number;
  defaultProvider?: string | null;
  defaultModel?: string | null;
  metadata?: Record<string, unknown>;
  visibility?: ProjectVisibility;
}

export interface DirectoryStateEntry {
  project: ProjectSummary;
  userId: string | null;
  readEpoch: number;
  expiresAt: number;
  head: Promise<ApiCommit[]>;
  headValidity?: AbortSignal;
  address?: Promise<RepositoryAddress>;
}

type ProjectStore = {
  directoryStateEntry: DirectoryStateEntry | null;
  details: Record<string, ProjectSummary>;
  cacheProject: (project: ProjectSummary) => void;
  projects: ProjectSummary[];
  loading: boolean;
  error: Error | null;
  initialized: boolean;
  projectScope: string | null;
  notifyCallback: NotifyCallback | null;

  setNotifyCallback: (cb: NotifyCallback | null) => void;
  setProjects: (projects: ProjectSummary[]) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: Error | null) => void;
  setInitialized: (initialized: boolean) => void;
  setProjectScope: (namespace: string | null) => void;
  addToProjects: (project: ProjectSummary) => void;
  removeProject: (id: string) => ProjectSummary | undefined;
  updateProject: (id: string, patch: Partial<ProjectSummary>) => void;

  getProject: (id: string) => ProjectSummary | undefined;
};

const formatDate = (dateStr: string) => {
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMins < 1) return 'just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
};

const deriveStatus = (project: Project): 'draft' | 'active' | 'paused' => {
  if ((project.commits_count || 0) > 0) return 'active';
  if ((project.conversations_count || 0) > 0) return 'draft';
  return 'draft';
};

export const apiProjectToSummary = (project: Project): ProjectSummary => ({
  repositoryProfile: project.repository_profile,
  canEdit: project.can_edit,
  canManageAgentAccess: project.can_manage_agent_access,
  startedFrom: project.started_from,
  canDelete: project.can_delete,
  id: project.project_id,
  namespace: project.namespace,
  namespaceId: project.namespace_id,
  canonical_path: project.canonical_path,
  path_status: project.path_status,
  name: project.name,
  description: (project.metadata?.description as string) || '',
  updatedAt: formatDate(project.created_at),
  createdAt: project.created_at,
  lastChange: project.last_change,
  owner: project.namespace ?? 'Unassigned',
  status: deriveStatus(project),
  nodes: project.turns_count || 0,
  drafts: project.conversations_count || 0,
  commitsCount: project.commits_count || 0,
  branchesCount: project.branches_count || 0,
  outputsCount: project.outputs_count ?? 0,
  defaultProvider: project.default_provider ?? null,
  defaultModel: project.default_model ?? null,
  metadata: project.metadata ?? undefined,
  visibility: project.visibility,
});

export const useProjectStore = create<ProjectStore>((set, get) => ({
  directoryStateEntry: null,
  details: {},
  cacheProject: (project) =>
    set((state) => ({ details: { ...state.details, [project.id]: project } })),
  projects: [],
  loading: false,
  error: null,
  initialized: false,
  projectScope: null,
  notifyCallback: null,

  setNotifyCallback: (cb) => set({ notifyCallback: cb }),
  setProjects: (projects) => set({ projects }),
  setLoading: (loading) => set({ loading }),
  setError: (error) => set({ error }),
  setInitialized: (initialized) => set({ initialized }),
  setProjectScope: (projectScope) => set({ projectScope }),

  addToProjects: (project) => set((state) => ({ projects: [project, ...state.projects] })),

  removeProject: (id) => {
    const existing = get().projects.find((p) => p.id === id);
    set((state) => {
      const details = { ...state.details };
      delete details[id];
      return {
        projects: state.projects.filter((p) => p.id !== id),
        details,
        directoryStateEntry:
          state.directoryStateEntry?.project.id === id ? null : state.directoryStateEntry,
      };
    });
    return existing;
  },

  updateProject: (id, patch) =>
    set((state) => ({
      projects: state.projects.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      details: state.details[id]
        ? { ...state.details, [id]: { ...state.details[id], ...patch } }
        : state.details,
    })),

  getProject: (id) => get().projects.find((project) => project.id === id),
}));
