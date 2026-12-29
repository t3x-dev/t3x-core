'use client';
import type { PublicContentSummary, PublicProject, SchemaCatalogItem } from '@t3x-dev/api-client';
import { ArrowRight, Braces, FileText, Search, SlidersHorizontal, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  type ComponentProps,
  type FormEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import { CatalogCard, fieldsLabel } from '@/components/catalog/CatalogCard';
import cards from '@/components/catalog/CatalogCard.module.css';
import { CatalogMark, RepositoryMark } from '@/components/project/RepositoryIdentity';
import type { ExploreViewer } from '@/domain/exploreViewer';
import {
  exploreContentPath,
  exploreListHref,
  exploreReleasePath,
  templateProjectPath,
} from '@/domain/project/exploreLocation';
import { repositoryStatus } from '@/domain/project/reviews';
import { useBrowseReturn } from '@/hooks/explore/useBrowseReturn';
import { useContentCatalog } from '@/hooks/explore/useContentSnapshot';
import { useOwnRecentProjects, usePublicProjects } from '@/hooks/explore/useExploreData';
import { useExploreEditorPicks } from '@/hooks/explore/useExploreEditorPicks';
import { useOpenReviews } from '@/hooks/projects/useOpenReviews';
import { useSchemaCollections } from '@/hooks/schemas/useSchemaCatalog';
import { type LibraryScope, useSchemaLibrary } from '@/hooks/schemas/useSchemaLibrary';
import { useSession, useSessionUserId } from '@/hooks/shared/useSession';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import type { Project } from '@/types/api';
import { MemberHero, VisitorHero } from './DiscoverHero';
import styles from './DiscoverPage.module.css';
import { Feedback, type FeedbackData, LoadMore } from './ExploreFeedback';
import { exploreObjectHref } from './exploreObject';
import { FilterInput } from './FilterInput';
import { LibraryHeading, LibraryRows } from './SchemaLibrary';

const TYPES = [
  ['all', 'All'],
  ['projects', 'Projects'],
  ['schemas', 'Schemas'],
  ['content', 'Content'],
] as const;
type CatalogType = (typeof TYPES)[number][0];

/** These describe Schemas alone, so choosing one also chooses Schemas. */
const schemaFilters = [
  'publisher',
  'family',
  'kind',
  'format',
  'capability',
  'collection',
] as const;
/** Earlier links kept one tag for each type. */
const tagKeys = ['tag', 'projectTag', 'contentTag', 'tags'] as const;
const KINDS = { schema: 'Complete Schema', core: 'Base', module: 'Module' } as const;

function releaseHref(
  { identity, release, projectPath }: SchemaCatalogItem,
  params: URLSearchParams
) {
  const project = params.has('studioTarget')
    ? undefined
    : (templateProjectPath(identity) ?? projectPath);
  if (project) return project;
  const pathname = identity.ownerProjectId
    ? undefined
    : exploreReleasePath(identity.canonicalName, release.version);
  if (pathname) return exploreObjectHref(pathname, params);
  const query = new URLSearchParams(params);
  query.set('catalogName', identity.canonicalName);
  query.set('catalogVersion', release.version);
  query.set('catalogHash', release.hash);
  if (identity.ownerProjectId) query.set('sourceProjectId', identity.ownerProjectId);
  query.set('schemaView', 'release');
  return exploreListHref(query);
}

function Section({
  id,
  title,
  all,
  children,
}: {
  id: string;
  title: string;
  /** Shows only this type, when several are on the page. */
  all?: () => void;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={`${id}-title`} className={styles.section}>
      <header>
        <h2 id={`${id}-title`}>{title}</h2>
        {all && (
          <button type="button" onClick={all}>
            See all <ArrowRight size={14} aria-hidden="true" />
          </button>
        )}
      </header>
      {children}
    </section>
  );
}

type Card = ComponentProps<typeof CatalogCard> & { focusKey: string };

const projectCard = (item: PublicProject): Card => ({
  href: item.path ?? exploreListHref(new URLSearchParams({ project: item.projectId })),
  mark: <RepositoryMark icon={item.icon} name={item.name} className={cards.mark} />,
  title: item.name,
  facts: [item.namespace, item.fields !== null && fieldsLabel(item.fields)],
  description: item.description,
  focusKey: `project:${item.projectId}`,
});

const schemaCard = (item: SchemaCatalogItem, params: URLSearchParams): Card => ({
  href: releaseHref(item, params),
  mark: <CatalogMark icon={Braces} className={cards.mark} />,
  title: item.identity.displayName || item.identity.canonicalName,
  facts: [
    item.identity.publisher,
    item.release.kind === 'schema' ? 'Schema' : KINDS[item.release.kind],
    fieldsLabel(item.definition.pathCount),
  ],
  description: item.identity.description,
  focusKey: `schema:${item.release.artifactVersionId}`,
});

const contentCard = (item: PublicContentSummary, params: URLSearchParams): Card => ({
  href: exploreObjectHref(exploreContentPath(item.snapshotId), params),
  mark: <CatalogMark icon={FileText} className={cards.mark} />,
  title: item.title,
  facts: [item.publisher.slug, 'Content'],
  description: item.summary,
  focusKey: `content:${item.snapshotId}`,
});

function Cards({ items, onOpen }: { items: Card[]; onOpen: () => void }) {
  return (
    <ul className={cards.grid}>
      {items.map((item) => (
        <CatalogCard key={item.focusKey} {...item} onOpen={onOpen} />
      ))}
    </ul>
  );
}

function OwnProjects({ projects, onOpen }: { projects: Project[]; onOpen: () => void }) {
  const reviews = useOpenReviews(undefined, true).data;
  const open = new Map(reviews?.projects.map((item) => [item.project_id, item]));
  return (
    <Section id="own" title="Yours">
      <Cards
        onOpen={onOpen}
        items={projects.map((project) => ({
          href: project.canonical_path!,
          mark: (
            <RepositoryMark
              icon={project.repository_profile?.icon}
              name={project.name}
              className={cards.mark}
            />
          ),
          title: project.name,
          facts: [
            project.namespace,
            typeof project.fields_count === 'number' && fieldsLabel(project.fields_count),
          ],
          status: repositoryStatus(open.get(project.project_id)),
          focusKey: `own:${project.project_id}`,
        }))}
      />
      <Link href="/repositories" className={styles.more} draggable={false} prefetch={false}>
        All your repositories <ArrowRight size={14} aria-hidden="true" />
      </Link>
    </Section>
  );
}

export function DiscoverPage({
  viewer,
  sessionScope,
  params: address,
}: {
  viewer: ExploreViewer;
  sessionScope: string;
  params: URLSearchParams;
}) {
  const router = useRouter();
  const params = new URLSearchParams(address);
  // A repository opens this page as its Schema library, to choose something for one branch.
  const library =
    viewer === 'member' && params.get('type') === 'schemas' && params.get('branch')
      ? params.get('studioTarget')
      : null;
  const requested = params.get('type');
  const type: CatalogType = TYPES.some(([id]) => id === requested)
    ? (requested as CatalogType)
    : 'all';
  const shows = (id: CatalogType) => type === 'all' || type === id;
  const collections = useSchemaCollections(shows('schemas'), viewer);
  const preferenceScope = library ? { projectId: library } : 'user';
  const libraryScope = useViewPreference({
    key: 't3x.explore.library',
    scope: preferenceScope,
    options: ['all', 'official', 'mine'],
    defaultValue: 'all',
  });
  const kind = useViewPreference({
    key: 't3x.explore.kind',
    scope: preferenceScope,
    options: ['', 'core', 'schema', 'module'],
    defaultValue: '',
  });
  const topic = useViewPreference({
    key: 't3x.explore.topic',
    scope: preferenceScope,
    options: ['', ...collections.items.map((item) => item.id)],
    defaultValue: '',
  });
  const search = params.get('q') ?? '';
  // The library opens the way this person left it for this repository.
  if (library && !search && ![...schemaFilters, ...tagKeys].some((key) => params.has(key))) {
    if (!params.has('scope') && libraryScope.value !== 'all')
      params.set('scope', libraryScope.value);
    if (kind.value) params.set('kind', kind.value);
    if (topic.value) params.set('collection', topic.value);
  }
  const query = params.toString();
  const tag = tagKeys.map((key) => params.get(key)).find(Boolean) ?? '';
  const chosen = schemaFilters.filter((key) => params.get(key));
  // A Schema filter leaves nothing to say about projects and content.
  const showSchemas = shows('schemas');
  const showProjects = shows('projects') && !(type === 'all' && chosen.length);
  const showContent = shows('content') && !(type === 'all' && chosen.length);
  const filtered = !!search || !!tag || chosen.length > 0;
  const front = type === 'all' && !filtered && !library;
  const limit = type === 'all' ? '8' : '24';
  const source = params.get('scope');
  const scope: LibraryScope = source === 'mine' || source === 'official' ? source : 'all';

  const schemaQuery = new URLSearchParams({ limit });
  if (search) schemaQuery.set('q', search);
  if (tag) schemaQuery.set('tags', tag);
  for (const key of chosen) schemaQuery.set(key, params.get(key)!);
  const listQuery = new URLSearchParams({ limit });
  if (search) listQuery.set('q', search);
  if (tag) listQuery.set('tag', tag);
  const schemas = useSchemaLibrary(library, scope, schemaQuery, showSchemas);
  const projects = usePublicProjects(listQuery.toString(), showProjects, viewer);
  const content = useContentCatalog(listQuery.toString(), showContent);
  const picks = useExploreEditorPicks('all', front);
  const own = useOwnRecentProjects(sessionScope, front && viewer === 'member');
  const userId = useSessionUserId();
  const { getUser } = useSession();
  const userName = userId ? getUser()?.name?.trim() : undefined;

  const browseReturn = useBrowseReturn(JSON.stringify([sessionScope, exploreListHref(params)]), {
    schemas,
    projects,
    content,
  });

  const [text, setText] = useState(search);
  useEffect(() => setText(search), [search]);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (
        event.key !== '/' ||
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        (event.target instanceof HTMLElement &&
          (event.target.isContentEditable ||
            event.target.closest(
              'input, textarea, select, [role="textbox"], [role="dialog"], [role="menu"]'
            )))
      )
        return;
      event.preventDefault();
      input.current?.focus();
    }
    document.addEventListener('keydown', focusSearch);
    return () => document.removeEventListener('keydown', focusSearch);
  }, []);

  function navigate(updates: Record<string, string | undefined>) {
    const next = new URLSearchParams(query);
    for (const [key, value] of Object.entries({ q: text.trim() || undefined, ...updates })) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    router.push(exploreListHref(next), { scroll: false });
  }
  const setTag = (value: string) =>
    navigate({ tags: undefined, projectTag: undefined, contentTag: undefined, tag: value });
  function setSchemaFilter(key: (typeof schemaFilters)[number], value: string) {
    if (key === 'kind') kind.select(value as typeof kind.value);
    if (key === 'collection') topic.select(value);
    navigate({ [key]: value || undefined, ...(value ? { type: 'schemas' } : {}) });
  }
  function clear() {
    kind.select('');
    topic.select('');
    setText('');
    navigate(
      Object.fromEntries(['q', ...tagKeys, ...schemaFilters].map((key) => [key, undefined]))
    );
  }
  const [filtersOpen, setFiltersOpen] = useState(!!tag || chosen.length > 0);

  const applied = [
    ...(search
      ? [
          {
            id: 'q',
            text: `“${search}”`,
            remove: () => {
              setText('');
              navigate({ q: undefined });
            },
          },
        ]
      : []),
    ...(tag ? [{ id: 'tag', text: `Tag: ${tag}`, remove: () => setTag('') }] : []),
    ...chosen.map((key) => {
      const value = params.get(key)!;
      const shown =
        key === 'collection'
          ? (collections.items.find((item) => item.id === value)?.title ?? value)
          : key === 'kind'
            ? (KINDS[value as keyof typeof KINDS] ?? value)
            : value;
      return { id: key, text: shown, remove: () => setSchemaFilter(key, '') };
    }),
  ];

  const pickedProjects = (picks.data?.items ?? []).flatMap((pick) =>
    pick.kind === 'project' ? [pick] : []
  );
  // A picked project opens the page. The other picks keep the reason why they were chosen.
  const picked = (picks.data?.items ?? []).flatMap((pick) =>
    pick.kind === 'project'
      ? []
      : [
          {
            ...(pick.kind === 'schema'
              ? schemaCard(pick.item, params)
              : contentCard(pick.item, params)),
            description: pick.reason,
          },
        ]
  );
  const pick = pickedProjects.find((item) => item.item.path);
  // Without a pick, a project that shares the most says the most.
  const heroProject =
    pick?.item ??
    [...(projects.data?.items ?? [])]
      .filter((item) => item.path)
      .sort((a, b) => (b.fields ?? 0) - (a.fields ?? 0))[0];
  const ownProjects = (own.data ?? []).filter((project) => project.canonical_path);

  const sections: [boolean, FeedbackData][] = [
    [showProjects, projects],
    [showSchemas, schemas],
    [showContent, content],
  ];
  const nothing = sections.every(
    ([shown, data]) => !shown || (!data.loading && !data.error && !data.data?.items.length)
  );
  // On a page with several types, an empty one says nothing.
  const present = (shown: boolean, data: FeedbackData) =>
    shown && (type !== 'all' || data.loading || !!data.error || !!data.data?.items.length);
  const seeAll = (id: CatalogType, data: { data?: { has_more?: boolean } }) =>
    type === 'all' && data.data?.has_more ? () => navigate({ type: id }) : undefined;

  return (
    <main
      ref={browseReturn.scroller}
      data-page-scroll
      className={styles.scroll}
      aria-label={library ? 'Schema library' : 'Discover'}
    >
      {front &&
        (ownProjects[0] ? (
          <MemberHero project={ownProjects[0]} name={userName} />
        ) : own.loading || (projects.loading && !heroProject) ? (
          <div className={styles.waiting} aria-hidden="true" />
        ) : (
          <VisitorHero project={heroProject} pick={pick} />
        ))}
      <div className={styles.page} data-page-frame>
        {front && ownProjects.length > 0 && (
          <OwnProjects projects={ownProjects} onOpen={browseReturn.remember} />
        )}
        {library && (
          <LibraryHeading
            projectId={library}
            params={params}
            scope={scope}
            onChange={(value) => {
              libraryScope.select(value);
              navigate({ scope: value === 'all' ? undefined : value });
            }}
          />
        )}
        <div className={styles.bar}>
          {!library &&
            (front ? (
              <h2 className={styles.title}>
                {ownProjects.length ? 'From everyone' : 'Everything public'}
              </h2>
            ) : (
              <h1 className={styles.title}>Discover</h1>
            ))}
          <form
            className={styles.search}
            onSubmit={(event: FormEvent) => {
              event.preventDefault();
              navigate({});
            }}
          >
            <Search size={17} aria-hidden="true" />
            <input
              ref={input}
              type="search"
              aria-keyshortcuts="/"
              aria-label={library ? 'Find a Schema' : 'Search everything public'}
              placeholder={library ? 'Find a Schema' : 'Search projects, Schemas and content'}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </form>
          {!library && (
            <fieldset className={styles.types} aria-label="Type">
              {TYPES.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={type === id}
                  onClick={() =>
                    navigate({
                      type: id === 'all' ? undefined : id,
                      ...(id === 'projects' || id === 'content'
                        ? Object.fromEntries(schemaFilters.map((key) => [key, undefined]))
                        : {}),
                    })
                  }
                >
                  {label}
                </button>
              ))}
            </fieldset>
          )}
          <button
            type="button"
            className={styles.toggle}
            aria-expanded={filtersOpen}
            aria-controls="discover-filters"
            onClick={() => setFiltersOpen((open) => !open)}
          >
            <SlidersHorizontal size={15} aria-hidden="true" /> Filters
          </button>
        </div>
        {filtersOpen && (
          <div id="discover-filters" className={styles.filters}>
            <FilterInput
              label="Tag"
              value={tag}
              suggestionType={type === 'all' ? 'projects' : type}
              onApply={setTag}
            />
            {showSchemas && (
              <>
                <label className={styles.filter}>
                  Schema topic
                  <select
                    value={params.get('collection') ?? ''}
                    onChange={(event) => setSchemaFilter('collection', event.target.value)}
                  >
                    <option value="">{collections.loading ? 'Loading…' : 'Any'}</option>
                    {collections.items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title}
                      </option>
                    ))}
                  </select>
                  {collections.error && (
                    <span role="alert">
                      Topics unavailable.{' '}
                      <button type="button" onClick={collections.retry}>
                        Try again
                      </button>
                    </span>
                  )}
                </label>
                <label className={styles.filter}>
                  Schema kind
                  <select
                    value={params.get('kind') ?? ''}
                    onChange={(event) => setSchemaFilter('kind', event.target.value)}
                  >
                    <option value="">Any</option>
                    {Object.entries(KINDS).map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <FilterInput
                  label="Schema publisher"
                  value={params.get('publisher') ?? ''}
                  onApply={(value) => setSchemaFilter('publisher', value)}
                />
              </>
            )}
          </div>
        )}
        {applied.length > 0 && (
          <fieldset className={styles.applied} aria-label="Active filters">
            {applied.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-label={`Remove ${item.text}`}
                onClick={item.remove}
              >
                {item.text} <X size={13} aria-hidden="true" />
              </button>
            ))}
            {applied.length > 1 && (
              <button type="button" className={styles.clear} onClick={clear}>
                Clear all
              </button>
            )}
          </fieldset>
        )}
        {library ? (
          <>
            <Feedback
              data={schemas}
              empty={
                filtered
                  ? 'Nothing matches these filters'
                  : scope === 'mine'
                    ? 'No Schemas published from this repository yet'
                    : 'No Schemas here yet'
              }
            />
            <LibraryRows
              items={schemas.data?.items ?? []}
              onOpen={(item) => {
                browseReturn.remember();
                router.push(releaseHref(item, params), { scroll: false });
              }}
            />
            <LoadMore data={schemas} />
          </>
        ) : nothing ? (
          <div className={styles.nothing}>
            <p>{filtered ? 'Nothing public matches that yet' : 'Nothing is public yet'}</p>
            {filtered && (
              <button type="button" onClick={clear}>
                Clear all
              </button>
            )}
          </div>
        ) : (
          <>
            {present(showProjects, projects) && (
              <Section id="projects" title="Projects" all={seeAll('projects', projects)}>
                <Feedback data={projects} empty="No projects match" />
                <Cards
                  items={(projects.data?.items ?? []).map(projectCard)}
                  onOpen={browseReturn.remember}
                />
                {type !== 'all' && <LoadMore data={projects} />}
              </Section>
            )}
            {front && picked.length > 0 && (
              <Section id="picks" title="Editor’s picks">
                <Cards items={picked} onOpen={browseReturn.remember} />
              </Section>
            )}
            {present(showSchemas, schemas) && (
              <Section id="schemas" title="Schemas" all={seeAll('schemas', schemas)}>
                <Feedback data={schemas} empty="No Schemas match" />
                <Cards
                  items={(schemas.data?.items ?? []).map((item) => schemaCard(item, params))}
                  onOpen={browseReturn.remember}
                />
                {type !== 'all' && <LoadMore data={schemas} />}
              </Section>
            )}
            {present(showContent, content) && (
              <Section id="content" title="Content" all={seeAll('content', content)}>
                <Feedback data={content} empty="No content matches" />
                <Cards
                  items={(content.data?.items ?? []).map((item) => contentCard(item, params))}
                  onOpen={browseReturn.remember}
                />
                {type !== 'all' && <LoadMore data={content} />}
              </Section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
