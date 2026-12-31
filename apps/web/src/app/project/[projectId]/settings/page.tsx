'use client';

import { ArrowLeft, Eye, GitBranch, Loader2, Sparkles, Users } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { lazy, Suspense, useEffect, useState } from 'react';
import { LoadingSpinner } from '@/components/layout/ApiStatus';
import { AgentAccessLink } from '@/components/project/agent-access/AgentAccessLink';
import { DeferredSettingsSection } from '@/components/project/settings/DeferredSettingsSection';
import { ProjectDangerZone } from '@/components/project/settings/ProjectDangerZone';
import { ProjectFileSettings } from '@/components/project/settings/ProjectFileSettings';
import { ProjectGeneralSettings } from '@/components/project/settings/ProjectGeneralSettings';
import generalStyles from '@/components/project/settings/ProjectGeneralSettings.module.css';
import { ProjectIntegritySettings } from '@/components/project/settings/ProjectIntegritySettings';
import { ProjectSettingsNav } from '@/components/project/settings/ProjectSettingsNav';
import { RepositoryIconSettings } from '@/components/project/settings/RepositoryIconSettings';
import {
  getCanonicalRepositoryPath,
  getDeletedRepositoriesPath,
  getProjectIdRepoPath,
  pullRequestsHref,
  repositoryAgentAccessHref,
  repositoryBranchHref,
} from '@/domain/project/repoPath';
import { useRepositoryRouteParams as useParams } from '@/hooks/projects/repositoryRouteContext';
import { projectDescription, useProjectSettings } from '@/hooks/projects/useProjectSettings';
import { useProjectLogo, useRepositoryProfile } from '@/hooks/projects/useRepositoryProfile';
import { useProjectStore } from '@/store/projectStore';
import palette from '@/styles/management-palette.module.css';
import { ensureSettingsNavigationTiming, markNavigationTiming } from '@/utils/navigationTiming';
import { readRepositorySettingsReturn } from '@/utils/repositorySettingsReturn';

if (typeof window !== 'undefined') performance.mark?.('t3x:settings:module');

const RepositoryAgentAccess = lazy(() =>
  import('@/components/project/agent-access/RepositoryAgentAccess').then((m) => ({
    default: m.RepositoryAgentAccess,
  }))
);

const ProjectVisibilitySettings = lazy(() =>
  import('@/components/project/ProjectVisibilitySettings').then((m) => ({
    default: m.ProjectVisibilitySettings,
  }))
);
const ProjectCollaborationPanel = lazy(() =>
  import('@/components/project/ProjectCollaborationPanel').then((m) => ({
    default: m.ProjectCollaborationPanel,
  }))
);
const ProjectBranchRulesSettings = lazy(() =>
  import('@/components/project/settings/ProjectBranchRulesSettings').then((m) => ({
    default: m.ProjectBranchRulesSettings,
  }))
);
const ProjectAiSettings = lazy(() =>
  import('@/components/project/settings/ProjectAiSettings').then((m) => ({
    default: m.ProjectAiSettings,
  }))
);

export default function ProjectSettingsPage() {
  return (
    <Suspense fallback={null}>
      <ProjectSettingsPageContent />
    </Suspense>
  );
}

function ProjectSettingsPageContent() {
  const { projectId } = useParams<{ projectId: string }>();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const query = searchParams.toString();
  const idPath = getProjectIdRepoPath(projectId);
  const repositoryPath = getCanonicalRepositoryPath(pathname) ?? idPath;
  const settings = useProjectSettings(projectId);
  const [origin, setOrigin] = useState<{ projectId: string; href: string } | null>(null);
  const source = origin?.projectId === projectId ? origin.href : '';
  const backLabel = !source
    ? 'Back to project'
    : source.split(/[?#]/, 1)[0].endsWith('/community')
      ? 'Back to Community'
      : 'Back to previous page';
  const returnParams = new URLSearchParams(query);
  returnParams.delete('returnTo');
  const settingsHref = pathname + (returnParams.size ? '?' + returnParams.toString() : '');
  // Resolve an ID bookmark before validating its legacy source against the repository address.
  const awaitingAddress =
    repositoryPath === idPath &&
    (settings.project?.project_id !== projectId || Boolean(settings.project.canonical_path));
  useEffect(() => {
    if (awaitingAddress) return;
    const restore = () => {
      const current = window.location;
      if (current.pathname !== pathname || new URLSearchParams(current.search).toString() !== query)
        return;
      const href = readRepositorySettingsReturn(projectId);
      setOrigin(href ? { projectId, href } : null);
    };
    restore();
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [awaitingAddress, pathname, projectId, query]);
  const saveRepositoryProfile = useRepositoryProfile(projectId);
  const saveLogo = useProjectLogo(projectId);
  const repositoryProfile = useProjectStore((state) => state.details[projectId]?.repositoryProfile);
  const handleDelete = async () => {
    await settings.remove();
    router.push(getDeletedRepositoriesPath(settings.project?.namespace));
  };

  const project = settings.project;
  const { hasStats, loadStats, statsLoading, statsError } = settings;
  // The page opens on the light read. The numbers follow by themselves.
  const wantsStats = Boolean(
    project &&
      !hasStats &&
      !statsLoading &&
      !statsError &&
      searchParams.get('view') !== 'agent-access'
  );
  useEffect(() => {
    if (wantsStats) loadStats();
  }, [loadStats, wantsStats]);
  useEffect(() => {
    ensureSettingsNavigationTiming();
    markNavigationTiming('settings', 'shell');
  }, []);
  useEffect(() => {
    if (!project || awaitingAddress) return;
    markNavigationTiming('settings', 'data');
    const frame = requestAnimationFrame(() => markNavigationTiming('settings', 'ready'));
    return () => cancelAnimationFrame(frame);
  }, [project, awaitingAddress]);

  // The route shell replaces a legacy ID URL with the canonical address.
  // Exposing an editable form here would discard input on that remount.
  if (awaitingAddress && project?.canonical_path) {
    return <LoadingSpinner message="Opening repository settings…" />;
  }

  if (searchParams.get('view') === 'agent-access') {
    if (settings.loading) return <LoadingSpinner message="Loading repository access…" />;
    if (project?.can_manage_agent_access !== true) {
      return (
        <div className="mx-auto grid max-w-lg gap-3 p-8 text-sm">
          <h1 className="text-lg font-semibold">Agent access unavailable</h1>
          <p>
            {settings.error ??
              'Opening Agent access requires permission to manage access to this repository.'}
          </p>
          <Link className="underline" href={repositoryPath}>
            Back to project
          </Link>
        </div>
      );
    }
    const branch = searchParams.get('targetBranch')?.trim() || 'main';
    return (
      <RepositoryAgentAccess
        key={`${projectId}:${branch}`}
        projectId={projectId}
        repository={project.namespace ? `${project.namespace}/${project.name}` : project.name}
        branch={branch}
        backHref={repositoryBranchHref(repositoryPath, '', branch)}
      />
    );
  }

  return (
    <div className={`${palette.scope} ${generalStyles.layout}`} data-repository-settings>
      <header className={generalStyles.pageHeading}>
        <h1>Project settings</h1>
        {project?.can_manage_agent_access && (
          <AgentAccessLink href={repositoryAgentAccessHref(repositoryPath)} />
        )}
      </header>
      <aside className={generalStyles.sidebar}>
        <Link
          href={source || repositoryPath}
          draggable={false}
          className={generalStyles.returnLink}
        >
          <ArrowLeft aria-hidden="true" size={15} />
          {backLabel}
        </Link>
        <ProjectSettingsNav projectId={projectId} />
      </aside>
      <div className={generalStyles.content} key={projectId}>
        {settings.loading ? (
          <output className="flex min-h-32 items-center justify-center gap-2 text-sm text-[var(--text-secondary)]">
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            Loading General settings…
          </output>
        ) : !project ? (
          <p
            className="rounded-xl border border-[var(--status-error)]/25 bg-[var(--surface-elevated)] p-4 text-[13px] text-[var(--status-error)]"
            role="alert"
          >
            {settings.error ?? 'Repository not found.'}
          </p>
        ) : (
          <>
            <ProjectGeneralSettings
              key={JSON.stringify([projectId, project.name, projectDescription(project)])}
              saved={settings.generalSaved}
              onSave={settings.saveGeneral}
              project={project}
              hasStats={settings.hasStats}
              onLoadStats={settings.loadStats}
              statsError={settings.statsError}
              statsLoading={settings.statsLoading}
            />
            <RepositoryIconSettings
              name={project.name}
              icon={(repositoryProfile ?? project.repository_profile)?.icon}
              canEdit={project.can_edit === true}
              onSave={(icon) => saveRepositoryProfile({ icon })}
              onUpload={saveLogo}
            />
          </>
        )}

        {project ? (
          <>
            <DeferredSettingsSection id="visibility" icon={Eye} title="Visibility">
              <ProjectVisibilitySettings projectId={projectId} />
            </DeferredSettingsSection>
            <DeferredSettingsSection id="access" icon={Users} title="Access">
              <ProjectCollaborationPanel
                projectId={projectId}
                namespaceId={project.namespace_id}
                returnTo={settingsHref + '#access'}
              />
            </DeferredSettingsSection>
            <DeferredSettingsSection id="branch-rules" icon={GitBranch} title="Branches">
              <ProjectBranchRulesSettings
                projectId={projectId}
                canDelete={project.can_edit === true}
                // Run without sign-in, there is nobody else who could be asked.
                canChange={
                  project.can_manage_agent_access !== false ||
                  process.env.NEXT_PUBLIC_AUTH_DISABLED?.toLowerCase() === 'true'
                }
              />
            </DeferredSettingsSection>
            <DeferredSettingsSection id="ai" icon={Sparkles} title="AI defaults">
              <ProjectAiSettings
                projectId={projectId}
                project={project}
                projectLoading={settings.loading}
              />
            </DeferredSettingsSection>

            <ProjectIntegritySettings onVerify={settings.verify} />

            <ProjectFileSettings
              canEdit={project.can_edit === true}
              projectId={projectId}
              projectName={project.name}
              reviewsHref={pullRequestsHref(projectId, repositoryPath)}
            />
            <ProjectDangerZone onDelete={handleDelete} project={project} />
          </>
        ) : null}
      </div>
    </div>
  );
}
