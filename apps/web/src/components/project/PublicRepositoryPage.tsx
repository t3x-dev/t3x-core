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
import { pullRequestsHref, repositoryBranchHref } from '@/domain/project/repoPath';
import { schemaFieldRows } from '@/domain/schemas/schemaFieldEditing';
import { sharedRules } from '@/domain/schemas/schemaRules';
import { usePublicRepository } from '@/hooks/explore/useExploreData';
import { useExploreSession } from '@/hooks/explore/useExploreSession';
import { IssueViewerContext } from '@/hooks/projects/useIssueViewer';
import type { ApiCommit } from '@/types/api';
import { PublicPullRequestList, PublicPullRequestPage } from './PublicPullRequests';
import styles from './PublicRepositoryPage.module.css';
import { tabIcons } from './projectTabIcons';
import { RepositoryMark } from './RepositoryIdentity';
import { StateBranchControls } from './StateBranchControls';
import { StateOverviewView } from './StateOverviewView';
import { UseThis } from './UseThis';

const TABS: { view: PublicRepositoryView; label: string; suffix: string }[] = [
  { view: 'state', label: 'State', suffix: '' },
  { view: 'schemas', label: 'Schema', suffix: '/schemas' },
  { view: 'history', label: 'History', suffix: '/history' },
  { view: 'reviews', label: 'Reviews', suffix: '/reviews' },
  { view: 'community', label: 'Community', suffix: '/community' },
];

/** These show one branch. The other parts belong to the whole project. */
const BRANCH_VIEWS = new Set<PublicRepositoryView>(['state', 'schemas', 'history']);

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
            branch: data.branch,
            sources: null,
            provenance: null,
            message: head.message,
            operation_count: head.operations,
            committed_at: head.at,
            author: { type: 'human', name: head.who ?? 'Author not recorded' },
            content: { ...values.content, relations: [] } as ApiCommit['content'],
          }
        : null,
    [head, values, project.projectId, data.branch]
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

interface TalkProps {
  data: PublicRepository;
  base: string;
  viewer: ExploreViewer;
}

/** Leads someone who may write here to signing in, or says that only collaborators write. */
function WhoWrites({ data, what, here }: { data: PublicRepository; what: string; here: string }) {
  return data.issues === 'everyone' ? (
    <Button asChild className="justify-self-start">
      <Link href={accountAccessHref('login', here)}>Sign in to {what}</Link>
    </Button>
  ) : (
    <p className={styles.empty}>Only collaborators can write here.</p>
  );
}

/** Pull requests, as on GitHub: everyone reads them, and a signed-in person comments. */
function ReviewsTab({ data, base, viewer, number }: TalkProps & { number?: string }) {
  const place = { projectId: data.project.projectId, repositoryPath: base };
  const guest = viewer === 'guest';
  return (
    <IssueViewerContext value={guest ? 'guest' : 'visitor'}>
      <Page label={number ? 'Pull request' : 'Reviews'}>
        {!data.branches ? (
          <>
            <PageTitle title="Reviews" />
            <p className={styles.empty}>The pull requests of this project are not public</p>
          </>
        ) : number ? (
          <PublicPullRequestPage
            {...place}
            number={number}
            signedIn={!guest}
            closed={
              <WhoWrites
                data={data}
                what="comment"
                here={pullRequestsHref('', base, Number(number))}
              />
            }
          />
        ) : (
          <>
            <PageTitle title="Reviews" />
            <PublicPullRequestList {...place} />
          </>
        )}
      </Page>
    </IssueViewerContext>
  );
}

/** Issues, as on GitHub: everyone reads them, and a signed-in person takes part. */
function CommunityTab({ data, base, issue, viewer }: TalkProps & { issue?: string }) {
  const raising = useSearchParams().has('new');
  const place = { projectId: data.project.projectId, repositoryPath: base };
  const guest = viewer === 'guest';
  const writes = data.issues === 'everyone';
  const newIssue = newIssueHref(base);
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
            closed={<WhoWrites data={data} what="answer" here={issueHref(base, issue)} />}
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
                    <Link href={guest ? accountAccessHref('login', newIssue) : newIssue}>
                      New issue
                    </Link>
                  </Button>
                )
              }
            />
            {!writes && <WhoWrites data={data} what="" here={base} />}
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
  const route = publicRepositoryRoute(pathname, useSearchParams().toString());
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
  pullRequest,
  branch,
  viewer,
  unavailable,
}: NonNullable<ReturnType<typeof publicRepositoryRoute>> & {
  viewer: ExploreViewer;
  unavailable: ReactNode;
}) {
  const router = useRouter();
  useSignedInElsewhere(viewer);
  const { data, error, notFound, loading, retry } = usePublicRepository(owner, name, branch);
  const tab = TABS.find((entry) => entry.view === view) ?? TABS[0]!;
  const tabs = TABS.filter((entry) =>
    entry.view === 'reviews'
      ? data?.branches
      : entry.view !== 'community' || (data && data.issues !== 'off')
  );
  /** State, Schema and History stay on the chosen branch. */
  const addressOf = (entry: (typeof TABS)[number], on = branch) =>
    BRANCH_VIEWS.has(entry.view)
      ? repositoryBranchHref('', entry.suffix, on ?? null)
      : entry.suffix;
  // The rest of this address, which a renamed project and a sign-in keep.
  const suffix = issue
    ? issueHref('', issue)
    : pullRequest
      ? `/pull-requests?pr=${pullRequest}`
      : addressOf(tab);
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
            {data?.branches && data.branches.length > 1 && BRANCH_VIEWS.has(view) && (
              <StateBranchControls
                appearance="subtle"
                branch={data.branch}
                branchOptions={data.branches}
                headCommitHash={data.values?.commits[0]?.hash ?? null}
                showCreate={false}
                onBranchChange={(next) => router.push(`${base}${addressOf(tab, next)}`)}
              />
            )}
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
            {tabs.map((entry) => {
              const Icon = tabIcons[entry.view];
              return (
                <Link
                  key={entry.view}
                  href={`${base}${addressOf(entry)}`}
                  draggable={false}
                  prefetch={false}
                  scroll={false}
                  className={headerStyles.tab}
                  aria-current={entry.view === view ? 'page' : undefined}
                >
                  <Icon aria-hidden="true" />
                  {entry.label}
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
      ) : view === 'reviews' ? (
        <ReviewsTab data={data} base={base} number={pullRequest} viewer={viewer} />
      ) : (
        <StateTab data={data} />
      )}
    </div>
  );
}
