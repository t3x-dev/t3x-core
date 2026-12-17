'use client';

import { Suspense, useLayoutEffect, useMemo, useState } from 'react';
import { ErrorMessage, LoadingSpinner } from '@/components/layout/ApiStatus';
import { ProjectShell } from '@/components/project/ProjectShell';
import { ProjectWorkspacesTab } from '@/components/project/ProjectWorkspacesTab';
import { RepositoryViewData } from '@/components/project/RepositoryRouteContext';
import { AccountRailProvider } from '@/components/workspaces/AccountRail';
import {
  useWorkspaceLocation,
  WorkspaceReviewHistory,
} from '@/components/workspaces/WorkspaceReviewHistory';
import { useProjectDetail } from '@/hooks/projects/useProjectDetail';
import { useSessionReadEpoch, useSessionUserId } from '@/hooks/shared/useSession';
import { AccountChatsContext, useAccountChats } from '@/hooks/workspaces/useAccountChats';
import { WorkspaceRouteContext } from '@/hooks/workspaces/workspaceRoute';
import type { ProjectSummary } from '@/store/projectStore';

interface Destination {
  key: string;
  project: ProjectSummary;
  branch: string | null;
  workspace: string | null;
  query: string;
}

function WorkspacePage() {
  const user = useSessionUserId();
  const epoch = useSessionReadEpoch();
  return <AccountWorkspace key={JSON.stringify([user, epoch])} />;
}

function AccountWorkspace() {
  const { params } = useWorkspaceLocation();
  const projectId = params.get('project')?.trim() || null;
  const workspace = params.get('workspace') || null;
  const branch = params.get('branch') || (workspace ? null : 'main');
  const query = params.toString();
  const key = JSON.stringify([projectId, branch, workspace]);
  const { project, error, retry } = useProjectDetail(projectId, true);
  const directory = useAccountChats(Boolean(projectId), null);
  const [visible, setVisible] = useState<Destination>();
  const target = useMemo<Destination | undefined>(
    () =>
      project && project.id === projectId ? { key, project, branch, workspace, query } : undefined,
    [project, projectId, key, branch, workspace, query]
  );
  const switching = !!visible && visible.key !== key;
  // Keep the previous route (including its search params) intact during reads.
  useLayoutEffect(() => {
    if (target && !switching) setVisible(target);
  }, [target, switching]);

  if (!projectId || branch === '.' || branch === '..' || (params.has('chat') && !workspace))
    return (
      <p role="alert" className="p-6">
        Invalid Workspace address.
      </p>
    );
  if (error) return <ErrorMessage error={error} onRetry={retry} />;
  if (project && project.id !== projectId) return <p role="alert">Repository unavailable.</p>;
  const current = switching ? visible : (target ?? visible);
  if (!current) return <LoadingSpinner message="Opening Workspace…" />;
  const editors = switching && target ? [current, target] : [current];

  return (
    <AccountChatsContext.Provider value={directory}>
      <AccountRailProvider>
        <ProjectShell
          activeTab="workspaces"
          project={current.project}
          branch={current.branch}
          workspaceId={current.workspace}
        >
          {switching && (
            <output className="absolute right-4 top-2 z-50 rounded-md border bg-[var(--surface-card)] px-3 py-1 text-xs shadow-sm">
              Opening conversation…
            </output>
          )}
          {editors.map((editor) => {
            const pending = editor.key !== current.key;
            return (
              <div
                key={editor.key}
                inert={switching}
                aria-hidden={pending || undefined}
                className={
                  pending ? 'invisible absolute inset-0 pointer-events-none' : 'h-full min-h-0'
                }
              >
                <WorkspaceRouteContext.Provider
                  value={{
                    query: editor.query,
                    repositoryPath: editor.project.canonical_path ?? undefined,
                    reveal: pending ? () => setVisible(editor) : undefined,
                  }}
                >
                  <RepositoryViewData
                    projectId={editor.project.id}
                    active
                    workspaceBranch={editor.workspace ? undefined : (editor.branch ?? undefined)}
                  >
                    <ProjectWorkspacesTab
                      projectId={editor.project.id}
                      workspaceBranch={editor.branch}
                    />
                  </RepositoryViewData>
                </WorkspaceRouteContext.Provider>
              </div>
            );
          })}
        </ProjectShell>
      </AccountRailProvider>
    </AccountChatsContext.Provider>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<LoadingSpinner message="Opening Workspace…" />}>
      <WorkspaceReviewHistory>
        <WorkspacePage />
      </WorkspaceReviewHistory>
    </Suspense>
  );
}
