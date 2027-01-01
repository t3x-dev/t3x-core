'use client';

import type { PublicRepository } from '@t3x-dev/api-client';
import { UsersRound } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { type ReactNode, useEffect, useMemo } from 'react';
import { PublicProjectWorks } from '@/components/explore/PublicProjectWorks';
import { IssueList } from '@/components/issues/IssueList';
import { IssuePage } from '@/components/issues/IssuePage';
import { NewIssue } from '@/components/issues/NewIssue';
import { ErrorMessage, LoadingSpinner } from '@/components/layout/ApiStatus';
import { AppHeader } from '@/components/layout/AppHeader';
import headerStyles from '@/components/layout/AppHeader.module.css';
import {
  AppHeaderControls,
  appHomeHref,
  GuestHeaderControls,
} from '@/components/layout/AppHeaderControls';
import { NavigationFeedback } from '@/components/layout/NavigationFeedback';
import { ItemList, ItemRow, PageNumbers, PageTitle } from '@/components/page/PageLayout';
import { Button } from '@/components/ui/button';
import { accountAccessHref } from '@/domain/authCallback';
import { displayName } from '@/domain/changes/changePresentation';
import type { ExploreViewer } from '@/domain/exploreViewer';
import { commitTitle, perDay } from '@/domain/format/formatters';
import { issueHref, newIssueHref } from '@/domain/project/issues';
import {
  type PublicRepositoryView,
  publicRepositoryRoute,
} from '@/domain/project/publicRepository';
import { schemaFieldRows } from '@/domain/schemas/schemaFieldEditing';
import { sharedRules } from '@/domain/schemas/schemaRules';
import { usePublicRepository } from '@/hooks/explore/useExploreData';
import { useExploreSession } from '@/hooks/explore/useExploreSession';
import { IssueViewerContext } from '@/hooks/projects/useIssueViewer';
import type { ApiCommit } from '@/types/api';
import styles from './PublicRepositoryPage.module.css';
import { tabIcons } from './projectTabIcons';
import { RepositoryMark } from './RepositoryIdentity';
import { StateOverviewView } from './StateOverviewView';
import { UseThis } from './UseThis';

const TABS: { view: PublicRepositoryView; label: string; suffix: string }[] = [
  { view: 'state', label: 'State', suffix: '' },
  { view: 'schemas', label: 'Schema', suffix: '/schemas' },
  { view: 'history', label: 'History', suffix: '/history' },
  { view: 'community', label: 'Community', suffix: '/community' },
];

function Page({
  label,
  spaced = true,
  children,
}: {
  label: string;
  /** False when the content brings its own space. */
  spaced?: boolean;
  children: ReactNode;
}) {
  return (
    <section data-page-scroll className={styles.scroll} aria-label={label}>
      {spaced ? <div className={styles.page}>{children}</div> : children}
    </section>
  );
}

function StateTab({ data }: { data: PublicRepository }) {
  const { project, readme, values } = data;
  const head = values?.commits[0];
  const commit = useMemo<ApiCommit | null>(
    () =>
      head && values?.content
        ? {
            hash: head.hash,
            schema: 't3x/commit/v2',
            project_id: project.projectId,
            parents: [],
            branch: 'main',
            sources: null,
            provenance: null,
            message: head.message,
            operation_count: head.operations,
            committed_at: head.at,
            author: { type: 'human', name: head.who ?? 'Author not recorded' },
            content: { ...values.content, relations: [] } as ApiCommit['content'],
          }
        : null,
    [head, values, project.projectId]
  );
  return (
    <StateOverviewView
      projectId={project.projectId}
      projectName={project.name}
      projectDescription={project.description ?? undefined}
      projectOwner={project.namespace ?? undefined}
      projectVisibility="public"
      repositoryProfile={{ readme, tags: project.tags, icon: project.icon }}
      commit={commit}
      commitDigest={commit?.hash ?? null}
      schemaName={values?.schema ? (values.schema.name ?? 'Schema') : undefined}
      schemaHref={values?.schema ? `${project.path}/schemas` : undefined}
      hideHeader
      navigation={null}
      visitor={{
        times: values?.commits.map(({ at }) => at) ?? [],
        moreTimes: values?.moreCommits ?? false,
        empty: values ? 'Nothing here yet' : 'The owner shares only the introduction',
        works:
          data.use?.kind === 'template' ? null : (
            <PublicProjectWorks projectId={project.projectId} />
          ),
      }}
    />
  );
}

function SchemaTab({ data }: { data: PublicRepository }) {
  const schema = data.values?.schema;
  const rows = useMemo(() => (schema ? schemaFieldRows(schema.definition) : []), [schema]);
  const fields = rows.filter((row) => row.kind === 'slot');
  const type = (definition: Record<string, unknown>) =>
    typeof definition.type === 'string' ? displayName(definition.type) : 'Any value';
  return (
    <Page label="Schema">
      <PageTitle title="Schema" />
      {schema && rows.length > 0 ? (
        <>
          <PageNumbers
            items={[
              { label: 'Sections', value: rows.length - fields.length },
              { label: 'Fields', value: fields.length },
              { label: 'Required', value: fields.filter((row) => row.required).length },
              { label: 'Rules', value: sharedRules(schema.definition).length },
            ]}
          />
          <ItemList label="Schema fields">
            {rows.map((row) => (
              <ItemRow
                key={row.path}
                name={displayName(row.name)}
                depth={row.depth}
                value={row.kind === 'node' ? 'Section' : type(row.definition)}
                quiet={row.kind === 'node'}
                who={row.required ? 'Required' : undefined}
              />
            ))}
          </ItemList>
        </>
      ) : (
        <p className={styles.empty}>
          {data.values ? 'This project has no Schema' : 'The owner shares only the introduction'}
        </p>
      )}
    </Page>
  );
}

function HistoryTab({ data }: { data: PublicRepository }) {
  const commits = data.values?.commits ?? [];
  return (
    <Page label="History">
      <PageTitle title="History" />
      {commits.length ? (
        <>
          <PageNumbers
            items={[
              {
                label: 'Commits',
                value: data.values?.moreCommits ? `${commits.length}+` : commits.length,
              },
              { label: 'People', value: new Set(commits.map(({ who }) => who)).size },
              { label: 'Commits a day', value: perDay(commits.map(({ at }) => at)) },
            ]}
          />
          <ItemList label="Commits" columns={['Commit', 'Changes', 'By', '', 'Time']}>
            {commits.map((commit) => (
              <ItemRow
                key={commit.hash}
                name={commitTitle(commit.message, commit.operations)}
                value={`${commit.operations} change${commit.operations === 1 ? '' : 's'}`}
                who={commit.who ?? undefined}
                time={commit.at}
              />
            ))}
          </ItemList>
        </>
      ) : (
        <p className={styles.empty}>
          {data.values ? 'No commits yet' : 'The owner shares only the introduction'}
        </p>
      )}
    </Page>
  );
}

/** Issues, as on GitHub: everyone reads them, and a signed-in person takes part. */
function CommunityTab({
  data,
  base,
  issue,
  viewer,
}: {
  data: PublicRepository;
  base: string;
  issue?: string;
  viewer: ExploreViewer;
}) {
  const raising = useSearchParams().has('new');
  const place = { projectId: data.project.projectId, repositoryPath: base };
  const guest = viewer === 'guest';
  const writes = data.issues === 'everyone';
  const signIn = (to: string) => (guest ? accountAccessHref('login', to) : to);
  const rule = <p className={styles.empty}>Only collaborators can write issues here.</p>;
  if (data.issues === 'off')
    return (
      <Page label="Community">
        <PageTitle title="Community" />
        <p className={styles.empty}>The issues of this project are not public</p>
      </Page>
    );
  return (
    <IssueViewerContext value={guest ? 'guest' : 'visitor'}>
      <Page label={issue ? 'Issue' : 'Community'} spaced={!issue}>
        {issue ? (
          <IssuePage
            {...place}
            number={issue}
            closed={
              writes ? (
                <Button asChild className="justify-self-start">
                  <Link href={signIn(issueHref(base, issue))}>Sign in to answer</Link>
                </Button>
              ) : (
                rule
              )
            }
          />
        ) : raising && writes && !guest ? (
          <>
            <PageTitle title="New issue" />
            <NewIssue {...place} />
          </>
        ) : (
          <>
            <PageTitle
              title="Community"
              action={
                writes && (
                  <Button asChild size="sm">
                    <Link href={signIn(newIssueHref(base))}>New issue</Link>
                  </Button>
                )
              }
            />
            {!writes && rule}
            <IssueList {...place} />
          </>
        )}
      </Page>
    </IssueViewerContext>
  );
}

const GUEST = { viewer: 'guest' } as const;

/** Someone who signs in elsewhere gets their own access on this page, without leaving it. */
function useSignedInElsewhere(viewer: ExploreViewer) {
  const router = useRouter();
  const session = useExploreSession(GUEST);
  const signedIn = viewer === 'guest' && session.viewer === 'member';
  useEffect(() => {
    if (signedIn) router.refresh();
  }, [signedIn, router]);
}

/** One public project, for people who do not have access to all of it. */
export function PublicRepositoryPage({
  viewer,
  unavailable,
}: {
  viewer: ExploreViewer;
  /** Shown when the project is not public, exactly as when it does not exist. */
  unavailable: ReactNode;
}) {
  const pathname = usePathname();
  const route = publicRepositoryRoute(pathname);
  return route ? (
    <PublicRepositoryContent {...route} viewer={viewer} unavailable={unavailable} />
  ) : (
    unavailable
  );
}

function PublicRepositoryContent({
  owner,
  name,
  view,
  issue,
  viewer,
  unavailable,
}: NonNullable<ReturnType<typeof publicRepositoryRoute>> & {
  viewer: ExploreViewer;
  unavailable: ReactNode;
}) {
  const router = useRouter();
  useSignedInElsewhere(viewer);
  const { data, error, notFound, loading, retry } = usePublicRepository(owner, name);
  const suffix = issue ? `/issues/${issue}` : (TABS.find((tab) => tab.view === view)?.suffix ?? '');
  const tabs = TABS.filter((tab) => tab.view !== 'community' || (data && data.issues !== 'off'));
  const path = data?.project.path;
  // A renamed project keeps answering at its old address, and moves on to its own.
  const moved = path && path.toLowerCase() !== `/${owner}/${name}`.toLowerCase();
  useEffect(() => {
    if (moved) router.replace(`${path}${suffix}`);
  }, [moved, path, suffix, router]);
  useEffect(() => {
    if (!data) return;
    const previous = document.title;
    const title = `${data.project.namespace}/${data.project.name} · T3X`;
    document.title = title;
    return () => {
      if (document.title === title) document.title = previous;
    };
  }, [data]);
  if (notFound) return unavailable;
  const base = path ?? `/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  return (
    <div className={styles.shell}>
      <AppHeader
        homeHref={viewer === 'guest' ? '/explore' : appHomeHref()}
        context={
          <>
            <span className={headerStyles.owner}>
              <UsersRound aria-hidden="true" />
              <span>{data?.project.namespace ?? owner}</span>
            </span>
            <span className={headerStyles.separator} aria-hidden="true">
              /
            </span>
            <Link href={base} draggable={false} className={headerStyles.repository}>
              <RepositoryMark
                icon={data?.project.icon}
                name={data?.project.name ?? name}
                className={headerStyles.repositoryMark}
              />
              <h1>{data?.project.name ?? name}</h1>
            </Link>
            <span className={headerStyles.contextBadge}>Public</span>
          </>
        }
        end={
          <>
            {data?.use && (
              <UseThis
                key={data.project.projectId}
                source={data.use}
                title={data.use.kind === 'template' ? data.use.title : data.project.name}
                signInHref={
                  viewer === 'guest' ? accountAccessHref('login', `${base}${suffix}`) : undefined
                }
              />
            )}
            {viewer === 'guest' ? (
              <GuestHeaderControls callbackUrl={`${base}${suffix}`} />
            ) : (
              <AppHeaderControls />
            )}
          </>
        }
        secondaryNavigation={
          <nav className={headerStyles.tabs} aria-label="Project views">
            {tabs.map((tab) => {
              const Icon = tabIcons[tab.view];
              return (
                <Link
                  key={tab.view}
                  href={`${base}${tab.suffix}`}
                  draggable={false}
                  prefetch={false}
                  scroll={false}
                  className={headerStyles.tab}
                  aria-current={tab.view === view ? 'page' : undefined}
                >
                  <Icon aria-hidden="true" />
                  {tab.label}
                  <NavigationFeedback />
                </Link>
              );
            })}
          </nav>
        }
      />
      {error ? (
        <ErrorMessage error={new Error(error)} onRetry={retry} />
      ) : loading || !data || moved ? (
        <LoadingSpinner message="Loading project…" />
      ) : view === 'schemas' ? (
        <SchemaTab data={data} />
      ) : view === 'history' ? (
        <HistoryTab data={data} />
      ) : view === 'community' ? (
        <CommunityTab data={data} base={base} issue={issue} viewer={viewer} />
      ) : (
        <StateTab data={data} />
      )}
    </div>
  );
}
