'use client';

import type { RepositoryProfile } from '@t3x-dev/api-client';
import Link from 'next/link';
import { type ReactNode, useContext } from 'react';
import { AppHeader } from '@/components/layout/AppHeader';
import headerStyles from '@/components/layout/AppHeader.module.css';
import {
  AppHeaderControls,
  appHomeHref,
  RepositoryShortcut,
} from '@/components/layout/AppHeaderControls';
import { getProjectTabLabel, type ProjectTabId } from '@/components/project/projectTabModel';
import { getProjectRepoPath } from '@/domain/project/repoPath';
import { repositoryLocation } from '@/domain/project/repositoryLocation';
import type { YSchemaValidationSummary } from '@/domain/project/yschemaValidation';
import { useNewProjectOwner } from '@/hooks/accounts/useNewProjectOwner';
import { useDocumentTitle } from '@/hooks/shared/useDocumentTitle';
import { rememberRepositorySettingsReturn } from '@/utils/repositorySettingsReturn';
import { NamespaceLink } from './NamespaceHeader';
import { ProjectShellLayoutContext } from './ProjectShellLayoutContext';
import { RepositoryMark } from './RepositoryIdentity';
import { RepositoryNavigation } from './RepositoryNavigation';
import workbench from './RepositoryWorkbench.module.css';
import { repositoryWorkbenchTracks } from './repositoryWorkbenchLayout';

export interface ProjectShellProject {
  id?: string;
  name: string;
  namespace?: string | null;
  canonical_path?: string | null;
  path_status?: 'ready' | 'pending_migration';
  description?: string;
  status?: 'draft' | 'active' | 'paused';
  drafts?: number;
  commitsCount?: number;
  branchesCount?: number;
  outputsCount?: number;
  visibility?: 'private' | 'unlisted' | 'public';
  repositoryProfile?: RepositoryProfile;
  canEdit?: boolean;
  yschemaValidation?: YSchemaValidationSummary | null;
}

export interface ProjectShellProps {
  activeTab: ProjectTabId;
  /** The highlighted tab, when a page belongs to another tab than the one that lays it out. */
  selectedTab?: ProjectTabId;
  branch?: string | null;
  projectIdNavigation?: boolean;
  hideUnknownVisibility?: boolean;
  pullRequestNumber?: number;
  ownerSlug?: string;
  immersive?: boolean;
  children: ReactNode;
  project: ProjectShellProject;
  workspaceId?: string | null;
  pageTitle?: string | null;
}

export function ProjectShell({
  activeTab,
  branch,
  children,
  immersive = false,
  hideUnknownVisibility = false,
  project,
  ownerSlug,
  pullRequestNumber,
  workspaceId,
  pageTitle,
  selectedTab = activeTab,
}: ProjectShellProps) {
  const hasLayoutShell = useContext(ProjectShellLayoutContext);
  const visibilityLabel =
    project.visibility === 'public'
      ? 'Public'
      : project.visibility === 'unlisted'
        ? 'Unlisted'
        : project.visibility === 'private' || !hideUnknownVisibility
          ? 'Private'
          : undefined;
  const repoPath = getProjectRepoPath(project);
  const idNavigation = !project.canonical_path;
  const settingsHref = `${repoPath}/settings`;
  const actualOwner = project.namespace ?? ownerSlug;
  const { owner: newProjectOwner, foreign } = useNewProjectOwner(actualOwner);
  const repositoryName = actualOwner ? `${actualOwner}/${project.name}` : project.name;
  const sectionTitle =
    pageTitle ??
    (activeTab === 'reviews' &&
    pullRequestNumber &&
    Number.isSafeInteger(pullRequestNumber) &&
    pullRequestNumber > 0
      ? `Pull request #${pullRequestNumber}`
      : getProjectTabLabel(activeTab));
  const description = typeof project.description === 'string' ? project.description.trim() : '';
  let title = `${repositoryName} · T3X`;
  if (activeTab !== 'state' || pageTitle) title = `${sectionTitle} · ${title}`;
  else if (description) title = `${repositoryName}: ${description}`;
  // The repository identity is resolved by the client route after access checks.
  useDocumentTitle(pageTitle === null ? null : title);

  // Route content still owns its exact object title when the layout owns navigation.
  if (hasLayoutShell) return children;

  const scrollsInternally =
    immersive ||
    activeTab === 'state' ||
    activeTab === 'workspaces' ||
    activeTab === 'workspace-shell' ||
    activeTab === 'history';

  return (
    <div
      className={`${workbench.shell} flex h-dvh ${activeTab === 'schemas' ? '' : 'min-h-[680px]'} flex-col overflow-hidden bg-[var(--surface-app)] text-[var(--text-primary)]`}
      style={repositoryWorkbenchTracks}
    >
      <AppHeader
        homeHref={appHomeHref()}
        context={
          <>
            <NamespaceLink owner={actualOwner || undefined} foreign={foreign} withinRepository />
            <span className={headerStyles.separator} aria-hidden="true">
              /
            </span>
            <Link
              href={repositoryLocation(repoPath, '', '')}
              draggable={false}
              className={headerStyles.repository}
            >
              <RepositoryMark
                icon={project.repositoryProfile?.icon}
                name={project.name}
                className={headerStyles.repositoryMark}
              />
              <span>{project.name}</span>
            </Link>
            {visibilityLabel && (
              <span className={headerStyles.contextBadge}>{visibilityLabel}</span>
            )}
          </>
        }
        end={
          <AppHeaderControls
            action={<RepositoryShortcut owner={newProjectOwner} />}
            newProjectOwner={newProjectOwner}
          />
        }
        secondaryNavigation={
          <RepositoryNavigation
            activeTab={selectedTab === 'history' ? 'state' : selectedTab}
            repoPath={repoPath}
            settingsHref={settingsHref}
            onSettingsNavigate={() => {
              if (project.id) rememberRepositorySettingsReturn(project.id, settingsHref);
            }}
            projectId={idNavigation ? undefined : project.id}
            canDecide={project.canEdit === true}
            projectIdNavigation={idNavigation}
            branch={branch}
            workspaceId={workspaceId}
          />
        }
      />
      {project.path_status === 'pending_migration' && (
        <output className="px-4 py-2 text-sm text-[var(--status-warning)]">
          This repository needs a name or namespace migration. Its Project ID address remains
          available.
        </output>
      )}
      <div className={workbench.pane}>
        <main
          data-page-frame="workbench"
          data-project-view={activeTab}
          data-page-scroll={scrollsInternally ? undefined : true}
          className={
            scrollsInternally
              ? 'relative min-h-0 flex-1 overflow-hidden'
              : 'relative min-h-0 flex-1'
          }
        >
          {children}
        </main>
      </div>
    </div>
  );
}
