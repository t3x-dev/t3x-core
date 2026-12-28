'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { useRepositoryViewData } from '@/components/project/RepositoryRouteContext';
import { legacyExploreLocation } from '@/domain/project/exploreLocation';
import { getCanonicalRepositoryPath, repositoryBranch } from '@/domain/project/repoPath';
import { opensStudio, readsSchema } from '@/domain/schemas/schemaReading';
import { workspaceReviewHref } from '@/domain/workspaces/reviewNavigation';
import { SchemaPage } from './SchemaPage';
import { SchemaReading } from './SchemaReading';
import { SchemaStudioExperience } from './SchemaStudioExperience';

export function SchemaCatalogExperience({
  projectId,
  tab = 'schemas',
  canEdit = false,
}: {
  projectId: string;
  canEdit?: boolean;
  tab?: 'schemas' | 'discover' | 'browse';
}) {
  if (tab !== 'schemas') return <LegacyCatalogRedirect projectId={projectId} tab={tab} />;
  return <ProjectSchemas projectId={projectId} canEdit={canEdit} />;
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
function ProjectSchemas({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const params = useSearchParams();
  const branch = repositoryBranch(usePathname(), params);
  const { workspaces } = useRepositoryViewData(projectId);
  const plain = canEdit && !readsSchema(params);
  const drafted = workspaces.workspaces.some(
    (item) => item.targetBranch === (branch ?? 'main') && item.status !== 'committed'
  );
  // Keep an open editor mounted while the drafts are read again, so that no edit is lost.
  const opened = useRef<string | undefined>(undefined);
  const address = JSON.stringify([branch, params.toString()]);
  const editing = opensStudio(params) || (plain && (drafted || opened.current === address));
  useEffect(() => {
    opened.current = editing ? address : undefined;
  }, [editing, address]);
  if (params.get('schemaView') === 'review')
    return <LegacySchemaReviewRedirect projectId={projectId} />;
  return (
    <section
      className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden text-[var(--text-primary)]"
      aria-label="Schema experience"
    >
      {editing ? (
        <SchemaStudioExperience key={projectId} projectId={projectId} canEdit={canEdit} />
      ) : plain && workspaces.loading && !workspaces.workspaces.length ? (
        <SchemaPage>
          <output>Loading the schema…</output>
        </SchemaPage>
      ) : (
        <SchemaReading key={projectId} projectId={projectId} canEdit={canEdit} />
      )}
    </section>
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
