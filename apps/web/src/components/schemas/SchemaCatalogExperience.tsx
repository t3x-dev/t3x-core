'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';
import { legacyExploreLocation } from '@/domain/project/exploreLocation';
import { getCanonicalRepositoryPath, repositoryBranch } from '@/domain/project/repoPath';
import { opensStudio } from '@/domain/schemas/schemaReading';
import { workspaceReviewHref } from '@/domain/workspaces/reviewNavigation';
import headerStyles from './SchemaCatalogHeader.module.css';
import { SchemaReading } from './SchemaReading';
import { SchemaStudioExperience } from './SchemaStudioExperience';
import { SchemaToolbarContext } from './SchemaToolbarSlot';

export function SchemaCatalogExperience({
  projectId,
  children,
  tab = 'schemas',
  canEdit = false,
}: {
  projectId: string;
  children: ReactNode;
  canEdit?: boolean;
  tab?: 'schemas' | 'discover' | 'browse';
}) {
  if (tab !== 'schemas') return <LegacyCatalogRedirect projectId={projectId} tab={tab} />;
  return (
    <ProjectSchemas projectId={projectId} canEdit={canEdit}>
      {children}
    </ProjectSchemas>
  );
}
function LegacyCatalogRedirect({
  projectId,
  tab,
}: {
  projectId: string;
  tab: 'discover' | 'browse';
}) {
  const search = useSearchParams();
  const branch = repositoryBranch(usePathname(), search);
  const router = useRouter();
  const query = new URLSearchParams(search.toString());
  if (branch) query.set('branch', branch);
  const href = legacyExploreLocation(projectId, tab, query.toString());
  useEffect(() => router.replace(`${href}${window.location.hash}`), [router, href]);
  return (
    <p className="p-6 text-sm">
      Opening <Link href={href}>Explore</Link>…
    </p>
  );
}
function ProjectSchemas({
  projectId,
  children,
  canEdit,
}: {
  projectId: string;
  children: ReactNode;
  canEdit: boolean;
}) {
  const [toolbarTarget, setToolbarTarget] = useState<HTMLDivElement | null>(null);
  const params = useSearchParams();
  const studio = opensStudio(params);
  if (params.get('schemaView') === 'review')
    return <LegacySchemaReviewRedirect projectId={projectId} />;
  return (
    <SchemaToolbarContext.Provider value={toolbarTarget}>
      <section
        className={`${headerStyles.page} flex h-full min-h-0 min-w-0 flex-col overflow-hidden text-[var(--text-primary)]`}
        aria-label="Schema experience"
        data-schema-studio={studio || undefined}
      >
        <header className={headerStyles.header}>
          <div className={headerStyles.slot} ref={setToolbarTarget} />
        </header>
        {studio ? (
          <SchemaStudioExperience
            key={projectId}
            projectId={projectId}
            canEdit={canEdit}
            navigation={null}
          >
            {children}
          </SchemaStudioExperience>
        ) : (
          <SchemaReading key={projectId} projectId={projectId} canEdit={canEdit} />
        )}
      </section>
    </SchemaToolbarContext.Provider>
  );
}

function LegacySchemaReviewRedirect({ projectId }: { projectId: string }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const workspace = params.get('workspace');
  const href = workspace
    ? workspaceReviewHref(projectId, workspace, {
        snapshotId: params.get('reviewSnapshot') ?? undefined,
        branch: repositoryBranch(pathname, params) ?? undefined,
        repositoryPath: getCanonicalRepositoryPath(pathname),
        pane: params.get('reviewPane'),
      }) + (params.get('schemaDiagnostics') === '1' ? '&schemaDiagnostics=1' : '')
    : null;
  useEffect(() => {
    if (href) router.replace(href);
  }, [href, router]);
  return href ? (
    <p className="p-6">
      Opening <Link href={href}>Workspace Review</Link>…
    </p>
  ) : (
    <p role="alert" className="p-6">
      Select a Workspace in the Schema editor before opening Review.
    </p>
  );
}
