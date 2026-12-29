'use client';
import { ArrowLeft } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { PublicContentReading } from '@/components/content/PublicContentReading';
import { SchemaReleasePage } from '@/components/schemas/SchemaReleasePage';
import type { ExploreViewer } from '@/domain/exploreViewer';
import {
  exploreContentPath,
  exploreListHref,
  exploreReleasePath,
  templateProjectPath,
} from '@/domain/project/exploreLocation';
import { useExploreRelease, usePublicProject } from '@/hooks/explore/useExploreData';
import { useSchemaCatalog } from '@/hooks/schemas/useSchemaCatalog';
import palette from '@/styles/management-palette.module.css';
import { DiscoverPage } from './DiscoverPage';
import styles from './ExploreExperience.module.css';
import { ExploreHeader } from './ExploreHeader';
import { exploreListQuery, exploreObjectHref } from './exploreObject';

type ReleaseAddress = { canonicalName: string; version: string; pathname: string };

export function ExploreExperience({
  viewer,
  sessionScope = viewer,
  releaseAddress,
  snapshotId,
}: {
  viewer: ExploreViewer;
  sessionScope?: string;
  releaseAddress?: ReleaseAddress;
  snapshotId?: string;
}) {
  const params = new URLSearchParams(useSearchParams());
  const router = useRouter();
  const release = !snapshotId && (releaseAddress || params.has('catalogName'));
  const project = !snapshotId && params.get('project');
  const listing = !release && !project && !snapshotId;
  const returnTo = snapshotId
    ? exploreObjectHref(exploreContentPath(snapshotId), params)
    : releaseAddress
      ? exploreObjectHref(releaseAddress.pathname, params)
      : exploreListHref(params);
  const listHref = exploreListHref(exploreListQuery(params));
  const back = () => router.push(listHref, { scroll: false });
  const backLabel =
    viewer === 'member' && params.get('studioTarget') && params.get('branch')
      ? 'Back to library'
      : 'Back to Discover';
  return (
    <div className={`${palette.scope} ${styles.shell}`}>
      <ExploreHeader
        viewer={viewer}
        returnTo={returnTo}
        discoverHref={listing ? undefined : listHref}
      />
      {snapshotId ? (
        <PublicContentReading snapshotId={snapshotId} onBack={back} backLabel={backLabel} />
      ) : release ? (
        <ExactRelease
          viewer={viewer}
          address={releaseAddress}
          params={params}
          returnTo={returnTo}
          onBack={back}
          backLabel={backLabel}
        />
      ) : project ? (
        <ProjectAddress viewer={viewer} projectId={project} onBack={back} backLabel={backLabel} />
      ) : (
        <DiscoverPage viewer={viewer} sessionScope={sessionScope} params={params} />
      )}
    </div>
  );
}
function ExactRelease({
  viewer,
  address,
  params,
  returnTo,
  onBack,
  backLabel,
}: {
  viewer: ExploreViewer;
  address?: ReleaseAddress;
  params: URLSearchParams;
  returnTo: string;
  onBack: () => void;
  backLabel: string;
}) {
  const router = useRouter();
  const { replace } = router;
  const query = new URLSearchParams({
    canonicalName: address?.canonicalName ?? params.get('catalogName') ?? '',
    version: address?.version ?? params.get('catalogVersion') ?? '',
  });
  if (!address) {
    for (const key of ['sourceProjectId', 'catalogProjectId'] as const) {
      const value = params.get(key);
      if (value) query.set(key, value);
    }
    const expectedHash = params.get('catalogHash');
    if (expectedHash) query.set('expectedHash', expectedHash);
  }
  const valid = !!address || (!!query.get('version') && !!query.get('expectedHash'));
  const privateSource =
    viewer === 'guest' && (query.has('sourceProjectId') || query.has('catalogProjectId'));
  const result = useExploreRelease(query.toString(), valid && !privateSource, viewer);
  const item = result.data?.item;
  const versionQuery = new URLSearchParams({
    canonical_name: query.get('canonicalName') ?? '',
    limit: '100',
  });
  const owner = viewer === 'member' ? (item?.identity.ownerProjectId ?? null) : null;
  const versions = useSchemaCatalog(
    owner,
    versionQuery.toString(),
    !!item && (!item.identity.ownerProjectId || !!owner),
    owner ? 'member' : 'guest'
  );
  const available = versions.data?.items.filter(
    (version) =>
      version.identity.artifactId === item?.identity.artifactId &&
      version.identity.ownerProjectId === item?.identity.ownerProjectId
  );
  const canonicalPath =
    !address &&
    !params.has('sourceProjectId') &&
    !params.has('catalogProjectId') &&
    item &&
    !item.identity.ownerProjectId &&
    item.release.hash === query.get('expectedHash')
      ? exploreReleasePath(item.identity.canonicalName, item.release.version)
      : undefined;
  // A template is a project now. Only an older version, or a choice for one repository, stays here.
  const template =
    item && !params.has('studioTarget') ? templateProjectPath(item.identity) : undefined;
  const latest = available?.[0]?.release.hash === item?.release.hash;
  const projectPath = latest ? template : undefined;
  const source = params.has('studioTarget') ? null : item?.projectPath;
  const opening = !!template && (versions.loading || latest);
  useEffect(() => {
    if (projectPath) replace(projectPath);
  }, [projectPath, replace]);
  const canonicalHref = canonicalPath ? exploreObjectHref(canonicalPath, params) : undefined;
  useEffect(() => {
    if (canonicalHref && !projectPath)
      replace(`${canonicalHref}${window.location.hash}`, { scroll: false });
  }, [canonicalHref, projectPath, replace]);
  return (
    <div className={styles.detail}>
      <SchemaReleasePage
        release={opening ? undefined : result.data}
        viewer={viewer}
        loading={result.loading || opening}
        error={
          privateSource
            ? 'This release is unavailable in the public catalog.'
            : valid
              ? result.error
              : 'This link needs an exact release version and hash. Return to Discover to choose a release.'
        }
        projectId={null}
        targetProjectId={params.get('studioTarget') ?? undefined}
        workspaceId={params.get('workspace') ?? undefined}
        branch={params.get('branch') ?? undefined}
        returnTo={canonicalHref ?? returnTo}
        // The project lists its versions, so a version leads back to it.
        onBack={source ? () => router.push(source) : onBack}
        backLabel={source ? 'Back to project' : backLabel}
        versions={available?.map((version) => ({
          version: version.release.version,
          hash: version.release.hash,
        }))}
        versionsLoading={versions.loading}
        versionsError={versions.error}
        onVersionsRetry={versions.retry}
        hasMoreVersions={versions.data?.has_more}
        onMoreVersions={() => void versions.loadMore()}
        onVersionChange={
          item && (owner || !item.identity.ownerProjectId)
            ? (version) => {
                if (owner) {
                  const choice = available?.find((entry) => entry.release.version === version);
                  if (!choice) return;
                  const next = new URLSearchParams(params);
                  next.set('catalogVersion', version);
                  next.set('catalogHash', choice.release.hash);
                  next.set('sourceProjectId', owner);
                  next.delete('catalogProjectId');
                  router.push(exploreListHref(next), { scroll: false });
                  return;
                }
                const path = exploreReleasePath(item.identity.canonicalName, version);
                if (path) router.push(exploreObjectHref(path, params), { scroll: false });
              }
            : undefined
        }
      />
    </div>
  );
}
/** Earlier links named a project by its id. They lead to the project itself. */
function ProjectAddress({
  viewer,
  projectId,
  onBack,
  backLabel,
}: {
  viewer: ExploreViewer;
  projectId: string;
  onBack: () => void;
  backLabel: string;
}) {
  const { data, error, retry } = usePublicProject(projectId, viewer);
  const { replace } = useRouter();
  const path = data?.path;
  useEffect(() => {
    if (path) replace(path);
  }, [path, replace]);
  const problem = error ?? (data && !path ? 'This project does not have an address yet.' : null);
  return (
    <main data-page-scroll className={styles.scroll}>
      <div className={styles.projectDetail} data-page-frame>
        <button className={styles.textLink} type="button" onClick={onBack}>
          <ArrowLeft size={15} />
          {backLabel}
        </button>
        {problem ? (
          <div role="alert" className={styles.feedback}>
            {problem}
            <button onClick={retry} type="button">
              Try again
            </button>
          </div>
        ) : (
          <output className={styles.feedback}>Opening project…</output>
        )}
      </div>
    </main>
  );
}
