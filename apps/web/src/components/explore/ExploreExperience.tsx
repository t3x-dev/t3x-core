'use client';
import type { PublicProject, SchemaCatalogItem } from '@t3x-dev/api-client';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Braces,
  Check,
  Grid2X2,
  List,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { PublicContentReading } from '@/components/content/PublicContentReading';
import { RepositoryMark, RepositoryTag } from '@/components/project/RepositoryIdentity';
import { StateAuthorReadme } from '@/components/project/StateAuthorReadme';
import { builtinSchemaCover } from '@/components/schemas/builtinSchemaCover';
import { CatalogLogo } from '@/components/schemas/CatalogLogo';
import { SchemaReleasePage } from '@/components/schemas/SchemaReleasePage';
import type { ExploreViewer } from '@/domain/exploreViewer';
import {
  type ExploreView,
  exploreContentPath,
  exploreListHref,
  exploreReleasePath,
  exploreTagHref,
} from '@/domain/project/exploreLocation';
import { workspaceShellLocation } from '@/domain/project/repoPath';
import { useBrowseReturn } from '@/hooks/explore/useBrowseReturn';
import { useContentCatalog } from '@/hooks/explore/useContentSnapshot';
import {
  useExploreRelease,
  usePublicCatalogTags,
  usePublicProject,
  usePublicProjects,
} from '@/hooks/explore/useExploreData';
import { useExploreEditorPicks } from '@/hooks/explore/useExploreEditorPicks';
import { useSchemaCatalog, useSchemaCollections } from '@/hooks/schemas/useSchemaCatalog';
import { type LibraryScope, useSchemaLibrary } from '@/hooks/schemas/useSchemaLibrary';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import palette from '@/styles/management-palette.module.css';
import { ContentCard } from './ContentCard';
import { DiscoveryTopics } from './DiscoveryTopics';
import styles from './ExploreExperience.module.css';
import { ExploreHeader } from './ExploreHeader';
import { PublicProjectWorks } from './PublicProjectWorks';

import { LibraryHeading, LibraryRows } from './SchemaLibrary';

const schemaFilters = [
  'tags',
  'ecosystem',
  'publisher',
  'family',
  'kind',
  'format',
  'capability',
  'collection',
] as const;
const releaseKeys = [
  'catalogName',
  'catalogVersion',
  'catalogHash',
  'sourceProjectId',
  'catalogProjectId',
  'schemaView',
] as const;
type ReleaseAddress = { canonicalName: string; version: string; pathname: string };

function releaseLocation(pathname: string, params: URLSearchParams, view: ExploreView) {
  const context = new URLSearchParams(params);
  for (const key of [...releaseKeys, 'project']) context.delete(key);
  if (view === 'browse') context.set('view', 'browse');
  else context.delete('view');
  return `${pathname}${context.size ? `?${context}` : ''}`;
}

export function ExploreExperience({
  viewer,
  sessionScope = viewer,
  releaseAddress,
  snapshotId,
  pageView,
}: {
  viewer: ExploreViewer;
  sessionScope?: string;
  releaseAddress?: ReleaseAddress;
  snapshotId?: string;
  pageView?: ExploreView;
}) {
  const search = useSearchParams();
  const router = useRouter();
  const params = new URLSearchParams(search);
  const view = pageView ?? (params.get('view') === 'browse' ? 'browse' : 'discover');
  const release = !snapshotId && (releaseAddress || params.has('catalogName'));
  const project = !snapshotId && params.get('project');
  const listing = !release && !project && !snapshotId;
  const browsing = listing && view === 'browse';
  const neutral =
    browsing && !Array.from(params.keys()).some((key) => key !== 'layout' && key !== 'view');
  const catalogType = useViewPreference({
    key: 't3x.explore.type',
    options: ['all', 'schemas', 'content', 'projects'],
    defaultValue: 'all',
  });
  const display = useViewPreference({
    key: 't3x.explore.layout',
    options: ['grid', 'list'],
    defaultValue: 'grid',
  });
  if (neutral && catalogType.value !== 'all') params.set('type', catalogType.value);
  if (browsing && !params.has('layout') && display.value === 'list') params.set('layout', 'list');
  const requestedType = params.get('type');
  const type =
    requestedType === 'projects' || requestedType === 'schemas' || requestedType === 'content'
      ? requestedType
      : 'all';
  const showSchemas = type === 'all' || type === 'schemas';
  const showProjects = type === 'all' || type === 'projects';
  const showContent = type === 'all' || type === 'content';
  const layout = params.get('layout') === 'list' ? 'list' : 'grid';
  const legacyListHref =
    !release && !snapshotId && (params.has('view') || params.get('type') === 'all')
      ? exploreListHref(view, params)
      : undefined;
  const { replace } = router;
  useEffect(() => {
    if (legacyListHref) replace(`${legacyListHref}${window.location.hash}`, { scroll: false });
  }, [legacyListHref, replace]);
  const routeSearch = params.get('q') ?? '';
  const searchInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!listing) return;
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
      searchInput.current?.focus();
    }
    document.addEventListener('keydown', focusSearch);
    return () => document.removeEventListener('keydown', focusSearch);
  }, [listing]);
  const [searchText, setSearchText] = useState(routeSearch);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filterReset, setFilterReset] = useState(0);
  useEffect(() => setSearchText(routeSearch), [routeSearch]);
  const browseQuery = new URLSearchParams({ limit: view === 'discover' ? '8' : '24' });
  const library =
    viewer === 'member' && view === 'browse' && type === 'schemas' && params.get('branch')
      ? params.get('studioTarget')
      : null;
  const preferenceScope = library ? { projectId: library } : 'user';
  const collections = useSchemaCollections(listing && showSchemas, viewer);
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
  // Materialize restored values in outgoing links and return positions, leaving
  // explicitly filtered catalog links and exact releases alone.
  if (
    neutral ||
    (listing && library && !routeSearch && !schemaFilters.some((key) => params.has(key)))
  ) {
    if (library && !params.has('scope') && libraryScope.value !== 'all')
      params.set('scope', libraryScope.value);
    if (kind.value) params.set('kind', kind.value);
    if (topic.value) params.set('collection', topic.value);
  }
  const query = params.toString();
  const source = params.get('scope');
  const scope: LibraryScope = source === 'mine' || source === 'official' ? source : 'all';
  if (routeSearch) browseQuery.set('q', routeSearch);
  const activeSchemaFilters = schemaFilters.filter((key) => params.get(key));
  for (const key of activeSchemaFilters) browseQuery.set(key, params.get(key)!);
  const catalog = useSchemaLibrary(library, scope, browseQuery, listing && showSchemas);
  const picks = useExploreEditorPicks(type, listing && view === 'discover');
  const projectQuery = new URLSearchParams({ limit: view === 'discover' ? '6' : '24' });
  if (routeSearch) projectQuery.set('q', routeSearch);
  if (params.get('projectTag')) projectQuery.set('tag', params.get('projectTag')!);
  const projects = usePublicProjects(projectQuery.toString(), listing && showProjects, viewer);
  const contentQuery = new URLSearchParams({ limit: view === 'browse' ? '24' : '6' });
  if (routeSearch) contentQuery.set('q', routeSearch);
  if (params.get('contentTag')) contentQuery.set('tag', params.get('contentTag')!);
  const content = useContentCatalog(contentQuery.toString(), listing && showContent);
  const browseReturn = useBrowseReturn(
    view === 'browse' && listing
      ? JSON.stringify([sessionScope, exploreListHref(view, params)])
      : null,
    { schemas: catalog, projects, content }
  );
  function navigate(updates: Record<string, string | undefined>) {
    const next = new URLSearchParams(query);
    for (const [key, value] of Object.entries(updates)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    const nextView = updates.view === 'browse' || updates.view === 'discover' ? updates.view : view;
    router.push(exploreListHref(nextView, next), { scroll: false });
  }
  function openRelease(item: SchemaCatalogItem) {
    browseReturn.remember();
    const pathname = !item.identity.ownerProjectId
      ? exploreReleasePath(item.identity.canonicalName, item.release.version)
      : undefined;
    if (pathname) {
      router.push(releaseLocation(pathname, params, view), { scroll: false });
      return;
    }
    navigate({
      catalogName: item.identity.canonicalName,
      catalogVersion: item.release.version,
      catalogHash: item.release.hash,
      sourceProjectId: item.identity.ownerProjectId ?? undefined,
      schemaView: 'release',
    });
  }
  function openSnapshot(id: string) {
    browseReturn.remember();
    router.push(releaseLocation(exploreContentPath(id), params, view), { scroll: false });
  }
  function openProject(projectId: string) {
    browseReturn.remember();
    navigate({ project: projectId });
  }
  function back() {
    navigate(Object.fromEntries([...releaseKeys, 'project'].map((key) => [key, undefined])));
  }
  function viewHref(nextView: ExploreView) {
    const next = new URLSearchParams(query);
    for (const key of [...releaseKeys, 'project']) next.delete(key);
    if (listing) {
      if (searchText.trim()) next.set('q', searchText.trim());
      else next.delete('q');
    }
    return exploreListHref(nextView, next);
  }
  function applyFilters(updates: Record<string, string | undefined>) {
    navigate({ q: searchText.trim() || undefined, ...updates });
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    applyFilters({ view: 'browse' });
  }
  function reset() {
    kind.select('');
    topic.select('');
    setSearchText('');
    setFilterReset((value) => value + 1);
    navigate(
      Object.fromEntries(
        [...schemaFilters, 'projectTag', 'contentTag', 'q'].map((key) => [key, undefined])
      )
    );
  }
  function removeFilter(key: string) {
    if (key === 'kind') kind.select('');
    if (key === 'collection') topic.select('');
    if (key === 'q') setSearchText('');
    navigate({ [key]: undefined });
  }
  const applied = [
    ...(routeSearch ? ['q'] : []),
    ...(showSchemas ? activeSchemaFilters : []),
    ...(showContent && params.get('contentTag') ? ['contentTag'] : []),
    ...(showProjects && params.get('projectTag') ? ['projectTag'] : []),
  ];
  const schemaFiltered = !!routeSearch || activeSchemaFilters.length > 0;
  const contentFiltered = !!routeSearch || !!params.get('contentTag');
  const projectFiltered = !!routeSearch || !!params.get('projectTag');
  const clearSearch = routeSearch
    ? { label: 'Clear search', onClick: () => removeFilter('q') }
    : undefined;
  const schemaFeedback = {
    data: catalog,
    empty: schemaFiltered
      ? 'No schemas match these filters.'
      : library && scope === 'mine'
        ? 'No schemas have been published from this repository yet.'
        : library && scope === 'official'
          ? 'No official schemas are available.'
          : library
            ? 'No schemas are available in this library.'
            : 'No public schemas yet.',
    recovery: activeSchemaFilters.length
      ? {
          label: 'Clear schema filters',
          onClick: () => {
            kind.select('');
            topic.select('');
            navigate(Object.fromEntries(activeSchemaFilters.map((key) => [key, undefined])));
          },
        }
      : clearSearch,
  };
  const contentFeedback = {
    data: content,
    empty: contentFiltered
      ? 'No public snapshots match these filters.'
      : 'No public Content snapshots yet.',
    recovery: params.get('contentTag')
      ? { label: 'Clear content tag', onClick: () => removeFilter('contentTag') }
      : clearSearch,
  };
  const projectFeedback = {
    data: projects,
    empty: projectFiltered ? 'No public projects match these filters.' : 'No public projects yet.',
    recovery: params.get('projectTag')
      ? { label: 'Clear project tag', onClick: () => removeFilter('projectTag') }
      : clearSearch,
  };
  const filterSummary = applied.length > 0 && (
    <div className={styles.applied}>
      <fieldset aria-label="Active filters">
        {applied.map((key) => {
          const value = params.get(key)!;
          const label =
            key === 'q'
              ? 'Search'
              : key === 'contentTag'
                ? 'Content tag'
                : key === 'projectTag'
                  ? 'Project tag'
                  : key === 'collection'
                    ? 'Schema topic'
                    : `Schema ${key}`;
          const text =
            key === 'collection'
              ? (collections.items.find((item) => item.id === value)?.title ?? value)
              : value;
          const caption = `${label}: ${text}`;
          return (
            <button
              key={key}
              type="button"
              aria-label={`Remove ${caption}`}
              onClick={() => removeFilter(key)}
            >
              <span>{caption}</span>
              <X size={13} aria-hidden="true" />
            </button>
          );
        })}
      </fieldset>
      {(type === 'all' || view === 'discover') && (
        <nav aria-label="Jump to results" aria-live="polite">
          {showSchemas && schemaFiltered && <ResultLink name="Schemas" data={catalog} />}
          {showContent && contentFiltered && <ResultLink name="Content" data={content} />}
          {showProjects && projectFiltered && <ResultLink name="Projects" data={projects} />}
        </nav>
      )}
    </div>
  );
  const returnTo = snapshotId
    ? releaseLocation(exploreContentPath(snapshotId), params, view)
    : releaseAddress
      ? releaseLocation(releaseAddress.pathname, params, view)
      : exploreListHref(view, params);
  const viewLabel = view === 'browse' ? 'Browse' : 'Discover';
  const backLabel = library ? 'Back to library' : `Back to ${viewLabel}`;
  return (
    <div className={`${palette.scope} ${styles.shell}`}>
      <ExploreHeader
        viewer={viewer}
        view={view}
        returnTo={returnTo}
        discoverHref={viewHref('discover')}
        browseHref={viewHref('browse')}
      />
      {snapshotId ? (
        <PublicContentReading snapshotId={snapshotId} onBack={back} backLabel={backLabel} />
      ) : release ? (
        <ExactRelease
          viewer={viewer}
          address={releaseAddress}
          view={view}
          params={params}
          returnTo={returnTo}
          onBack={back}
          backLabel={backLabel}
        />
      ) : project ? (
        <PublicProjectReading
          viewer={viewer}
          projectId={project}
          onBack={back}
          backLabel={backLabel}
        />
      ) : (
        <main
          ref={browseReturn.scroller}
          data-page-scroll
          className={styles.scroll}
          aria-label={viewLabel}
        >
          <div className={styles.page} data-view={view} data-page-frame>
            <header className={styles.toolbar} data-library={!!library}>
              <form className={styles.search} onSubmit={submit}>
                <Search size={17} aria-hidden="true" />
                <input
                  ref={searchInput}
                  aria-keyshortcuts="/"
                  aria-label="Search the public catalog"
                  placeholder={
                    library
                      ? 'Find a schema by name, publisher or tag…'
                      : 'Search the public catalog…'
                  }
                  value={searchText}
                  onChange={(event) => setSearchText(event.target.value)}
                  type="search"
                />
                <button type="submit" aria-label="Search">
                  <ArrowRight size={17} />
                </button>
              </form>
              {library ? null : (
                <fieldset className={styles.types} aria-label="Catalog type">
                  {(['all', 'schemas', 'content', 'projects'] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={type === value}
                      onClick={() => {
                        catalogType.select(value);
                        applyFilters({ view: 'browse', type: value === 'all' ? undefined : value });
                      }}
                    >
                      {value[0].toUpperCase() + value.slice(1)}
                    </button>
                  ))}
                </fieldset>
              )}
            </header>
            {view === 'discover' ? (
              <>
                {filterSummary}
                <div className={styles.heading} data-design-banner>
                  <div>
                    <h1>Find a starting point.</h1>
                    <p>
                      {type === 'schemas'
                        ? 'Published schemas.'
                        : type === 'content'
                          ? 'Published Content snapshots.'
                          : type === 'projects'
                            ? 'Public projects.'
                            : 'Published schemas, snapshots and projects.'}
                    </p>
                  </div>
                  {viewer === 'member' && (
                    <Link href="/repositories" className={styles.textLink}>
                      Your repositories <ArrowRight size={15} />
                    </Link>
                  )}
                </div>
                {(picks.loading || picks.error || !!picks.data?.items.length) && (
                  <section className={styles.section} aria-label="Editor’s picks">
                    <SectionHeading
                      title="Editor’s picks"
                      note={applied.length ? 'Independent of search filters' : undefined}
                    />
                    <Feedback data={picks} empty="No selected works are available." />
                    <div className={styles.featureGrid}>
                      {picks.data?.items.map((pick) => {
                        if (pick.kind === 'schema')
                          return (
                            <SchemaCard
                              viewer={viewer}
                              key={pick.item.release.artifactVersionId}
                              item={pick.item}
                              featured={pick}
                              onOpen={openRelease}
                            />
                          );
                        if (pick.kind === 'content')
                          return (
                            <ContentCard
                              key={pick.item.snapshotId}
                              item={pick.item}
                              editorial={pick}
                              onOpen={() => openSnapshot(pick.item.snapshotId)}
                            />
                          );
                        return (
                          <ProjectCard
                            key={pick.item.projectId}
                            item={pick.item}
                            editorial={pick}
                            onOpen={() => openProject(pick.item.projectId)}
                          />
                        );
                      })}
                    </div>
                  </section>
                )}
                <div className={styles.discoveryBody}>
                  <div className={styles.sections}>
                    {showSchemas ? (
                      <section
                        id="schemas-results"
                        tabIndex={-1}
                        aria-label="Recently published schemas"
                      >
                        <SectionHeading
                          title="Recently published"
                          note="Schemas"
                          filtered={schemaFiltered}
                          action={() => applyFilters({ view: 'browse', type: 'schemas' })}
                        />
                        <Feedback {...schemaFeedback} />
                        <SchemaResults
                          viewer={viewer}
                          items={catalog.data?.items}
                          row
                          onOpen={openRelease}
                        />
                      </section>
                    ) : null}
                    {showContent && (
                      <section
                        id="content-results"
                        tabIndex={-1}
                        aria-label="Recent Content snapshots"
                      >
                        <SectionHeading
                          title="Content snapshots"
                          note="Recently published"
                          filtered={contentFiltered}
                          action={() => applyFilters({ view: 'browse', type: 'content' })}
                        />
                        <Feedback {...contentFeedback} />
                        <div className={styles.rows}>
                          {content.data?.items.map((item) => (
                            <ContentCard
                              key={item.snapshotId}
                              item={item}
                              row
                              onOpen={() => openSnapshot(item.snapshotId)}
                            />
                          ))}
                        </div>
                      </section>
                    )}
                    {showProjects ? (
                      <section id="projects-results" tabIndex={-1} aria-label="Public projects">
                        <SectionHeading
                          title="Public projects"
                          filtered={projectFiltered}
                          action={() => applyFilters({ view: 'browse', type: 'projects' })}
                        />
                        <Feedback {...projectFeedback} />
                        <div className={styles.projectGrid}>
                          {projects.data?.items.map((item) => (
                            <ProjectCard
                              key={item.projectId}
                              item={item}
                              onOpen={() => openProject(item.projectId)}
                            />
                          ))}
                        </div>
                      </section>
                    ) : null}
                  </div>
                  <DiscoveryTopics
                    schemas={showSchemas ? collections.items : []}
                    content={showContent ? content.data?.items : undefined}
                    projects={showProjects ? projects.data?.items : undefined}
                    onSelect={applyFilters}
                  />
                  {showSchemas && collections.error && (
                    <div role="alert" className={styles.feedback}>
                      Schema topics unavailable: {collections.error}
                      <button type="button" onClick={collections.retry}>
                        Try topics again
                      </button>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className={styles.browseLayout}>
                <aside className={styles.filters} aria-label="Filters">
                  <div className={styles.filterHeading}>
                    <h2>
                      <SlidersHorizontal size={15} />
                      Filters
                    </h2>
                    <button type="button" onClick={reset}>
                      Reset
                    </button>
                  </div>
                  <button
                    className={styles.mobileFilters}
                    type="button"
                    aria-expanded={filtersOpen}
                    aria-controls="browse-filter-options"
                    onClick={() => setFiltersOpen((open) => !open)}
                  >
                    {filtersOpen ? 'Hide filters' : 'Show filters'}
                  </button>
                  <div
                    key={filterReset}
                    id="browse-filter-options"
                    className={styles.filterOptions}
                    data-expanded={filtersOpen}
                  >
                    {showSchemas ? (
                      <>
                        <fieldset>
                          <legend>TOPIC · SCHEMAS</legend>
                          {type === 'all' ? (
                            <p className={styles.filterScope}>
                              Topic filters Schemas only; Content and Projects keep their own
                              results.
                            </p>
                          ) : null}
                          <button
                            className={styles.filterOption}
                            type="button"
                            aria-pressed={!params.has('collection')}
                            onClick={() => {
                              topic.select('');
                              applyFilters({ collection: undefined });
                            }}
                          >
                            All topics {!params.has('collection') && <Check size={14} />}
                          </button>
                          {collections.loading && (
                            <output className={styles.feedback}>Loading topics…</output>
                          )}
                          {collections.error && (
                            <div role="alert" className={styles.feedback}>
                              Topics unavailable: {collections.error}
                              <button type="button" onClick={collections.retry}>
                                Try topics again
                              </button>
                            </div>
                          )}
                          {collections.items.map((item) => (
                            <button
                              className={styles.filterOption}
                              key={item.id}
                              type="button"
                              aria-pressed={params.get('collection') === item.id}
                              onClick={() => {
                                topic.select(item.id);
                                applyFilters({ collection: item.id });
                              }}
                            >
                              {item.title}
                              {params.get('collection') === item.id && <Check size={14} />}
                            </button>
                          ))}
                        </fieldset>
                        <label className={styles.filterLabel}>
                          KIND · SCHEMAS
                          <select
                            value={params.get('kind') ?? ''}
                            onChange={(event) => {
                              kind.select(event.target.value as typeof kind.value);
                              applyFilters({ kind: event.target.value || undefined });
                            }}
                          >
                            <option value="">All definitions</option>
                            <option value="schema">Schema · complete definition</option>
                            <option value="core">Core · composition base</option>
                            <option value="module">Module · composition extension</option>
                          </select>
                        </label>
                        <FilterInput
                          label="Tag · schemas"
                          value={params.get('tags') ?? ''}
                          suggestionType="schemas"
                          onApply={(value) => applyFilters({ tags: value || undefined })}
                        />
                        <FilterInput
                          label="Publisher · schemas"
                          value={params.get('publisher') ?? ''}
                          onApply={(value) => applyFilters({ publisher: value || undefined })}
                        />
                      </>
                    ) : null}
                    {showProjects ? (
                      <FilterInput
                        label="Tag · projects"
                        value={params.get('projectTag') ?? ''}
                        suggestionType="projects"
                        result={type === 'all' && <ResultLink name="Projects" data={projects} />}
                        onApply={(value) => applyFilters({ projectTag: value || undefined })}
                      />
                    ) : null}
                    {showContent && (
                      <FilterInput
                        label="Tag · content"
                        value={params.get('contentTag') ?? ''}
                        suggestionType="content"
                        result={type === 'all' && <ResultLink name="Content" data={content} />}
                        onApply={(value) => applyFilters({ contentTag: value || undefined })}
                      />
                    )}
                  </div>
                </aside>
                <div className={styles.results}>
                  {library ? (
                    <LibraryHeading
                      projectId={library}
                      params={params}
                      scope={scope}
                      onChange={(value) => {
                        libraryScope.select(value);
                        navigate({ scope: value === 'all' ? undefined : value });
                      }}
                    />
                  ) : (
                    <div className={styles.resultHeading} data-design-banner>
                      <h1>{type === 'all' ? 'Browse the public catalog' : `Browse ${type}`}</h1>
                      <fieldset className={styles.viewSwitch} aria-label="Display">
                        <button
                          type="button"
                          aria-label="Card view"
                          aria-pressed={layout === 'grid'}
                          onClick={() => {
                            display.select('grid');
                            navigate({ layout: 'grid' });
                          }}
                        >
                          <Grid2X2 size={16} />
                        </button>
                        <button
                          type="button"
                          aria-label="List view"
                          aria-pressed={layout === 'list'}
                          onClick={() => {
                            display.select('list');
                            navigate({ layout: 'list' });
                          }}
                        >
                          <List size={17} />
                        </button>
                      </fieldset>
                    </div>
                  )}
                  {filterSummary}
                  {showSchemas ? (
                    <section id="schemas-results" tabIndex={-1} aria-label="Schema results">
                      {!library && (
                        <SectionHeading
                          title="Schemas"
                          note={`Loaded ${catalog.data?.items.length ?? 0}`}
                        />
                      )}
                      <Feedback {...schemaFeedback} />
                      {library ? (
                        <LibraryRows items={catalog.data?.items ?? []} onOpen={openRelease} />
                      ) : (
                        <SchemaResults
                          viewer={viewer}
                          items={catalog.data?.items}
                          row={layout === 'list'}
                          onOpen={openRelease}
                        />
                      )}
                      <LoadMore data={catalog} />
                    </section>
                  ) : null}
                  {showContent && (
                    <section id="content-results" tabIndex={-1} aria-label="Content results">
                      <SectionHeading
                        title="Content snapshots"
                        note={`Loaded ${content.data?.items.length ?? 0}`}
                      />
                      <Feedback {...contentFeedback} />
                      <div className={layout === 'list' ? styles.rows : styles.cardGrid}>
                        {content.data?.items.map((item) => (
                          <ContentCard
                            key={item.snapshotId}
                            item={item}
                            row={layout === 'list'}
                            onOpen={() => openSnapshot(item.snapshotId)}
                          />
                        ))}
                      </div>
                      <LoadMore data={content} />
                    </section>
                  )}
                  {showProjects ? (
                    <section id="projects-results" tabIndex={-1} aria-label="Project results">
                      <SectionHeading
                        title="Public projects"
                        note={`Loaded ${projects.data?.items.length ?? 0}`}
                      />
                      <Feedback {...projectFeedback} />
                      <div className={layout === 'list' ? styles.rows : styles.cardGrid}>
                        {projects.data?.items.map((item) => (
                          <ProjectCard
                            key={item.projectId}
                            item={item}
                            row={layout === 'list'}
                            onOpen={() => openProject(item.projectId)}
                          />
                        ))}
                      </div>
                      <LoadMore data={projects} />
                    </section>
                  ) : null}
                </div>
              </div>
            )}
          </div>
        </main>
      )}
    </div>
  );
}
function SectionHeading({
  title,
  note,
  filtered,
  action,
}: {
  title: string;
  note?: string;
  filtered?: boolean;
  action?: () => void;
}) {
  return (
    <div className={styles.sectionHeading}>
      <h2>{title}</h2>
      {note && <span>{note}</span>}
      {action && (
        <button type="button" onClick={action}>
          {filtered ? 'Browse results' : 'Browse all'} <ArrowRight size={14} />
        </button>
      )}
    </div>
  );
}
function FilterInput({
  label,
  value,
  suggestionType,
  result,
  onApply,
}: {
  label: string;
  value: string;
  suggestionType?: 'schemas' | 'content' | 'projects';
  result?: ReactNode;
  onApply: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [hintQuery, setHintQuery] = useState(value);
  const listId = useId();
  useEffect(() => setDraft(value), [value]);
  useEffect(() => {
    const timeout = setTimeout(() => setHintQuery(draft), 180);
    return () => clearTimeout(timeout);
  }, [draft]);
  const suggestions = usePublicCatalogTags(
    suggestionType ?? 'schemas',
    hintQuery,
    Boolean(suggestionType)
  ).data?.items;
  return (
    <form
      className={styles.filterLabel}
      onSubmit={(event) => {
        event.preventDefault();
        onApply(draft.trim());
      }}
    >
      <label>
        {label}
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Any"
          list={suggestions?.length ? listId : undefined}
        />
        {suggestions?.length ? (
          <datalist id={listId}>
            {suggestions.map((tag) => (
              <option key={tag} value={tag} />
            ))}
          </datalist>
        ) : null}
      </label>
      <div className={styles.filterActions}>
        {value && draft.trim() === value && result}
        <button type="submit" aria-label={`Apply ${label.toLowerCase()}`}>
          Apply <ArrowRight size={13} />
        </button>
      </div>
    </form>
  );
}
function schemaName({ identity }: SchemaCatalogItem) {
  return identity.displayName || identity.canonicalName;
}

function SchemaResults({
  items = [],
  viewer,
  row,
  onOpen,
}: {
  items?: SchemaCatalogItem[];
  viewer: ExploreViewer;
  row: boolean;
  onOpen: (item: SchemaCatalogItem) => void;
}) {
  const counts = new Map<string, number>();
  for (const item of items) {
    const name = schemaName(item);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return (
    <div className={row ? styles.rows : styles.cardGrid}>
      {items.map((item) => (
        <SchemaCard
          key={item.release.artifactVersionId}
          viewer={viewer}
          item={item}
          row={row}
          showCanonicalName={(counts.get(schemaName(item)) ?? 0) > 1}
          onOpen={onOpen}
        />
      ))}
    </div>
  );
}

function SchemaCard({
  viewer,
  item,
  featured,
  showCanonicalName,
  row = false,
  onOpen,
}: {
  viewer: ExploreViewer;
  item: SchemaCatalogItem;
  featured?: { reason: string; editor: string };
  showCanonicalName?: boolean;
  row?: boolean;
  onOpen: (item: SchemaCatalogItem) => void;
}) {
  const name = schemaName(item);
  const canonical =
    showCanonicalName && item.identity.canonicalName !== name
      ? item.identity.canonicalName
      : undefined;
  const label = canonical ? `${name} (${canonical})` : name;
  const cover =
    item.identity.visibility === 'official'
      ? builtinSchemaCover(item.identity.canonicalName, item.identity.ownerProjectId)
      : undefined;
  return (
    <article
      className={`${styles.card} ${featured ? styles.featured : ''} ${row ? styles.row : ''}`}
    >
      {featured ? (
        <div className={styles.cover}>
          {cover ? (
            <Image
              src={cover}
              alt=""
              fill
              sizes="(max-width: 560px) 100vw, (max-width: 1100px) 50vw, (max-width: 1800px) 55vw, 880px"
            />
          ) : (
            <div className={styles.coverPattern}>
              <Braces size={64} />
            </div>
          )}
          <span>
            <Sparkles size={13} />
            Selected by {featured.editor}
          </span>
        </div>
      ) : null}
      <div className={styles.cardBody}>
        <div className={styles.cardHead}>
          <CatalogLogo item={item} loadPresentation={viewer === 'member'} />
          <div className={styles.titleBlock}>
            <button
              type="button"
              className={styles.title}
              data-browse-focus={`schema-title:${item.release.artifactVersionId}`}
              aria-label={label}
              onClick={() => onOpen(item)}
            >
              {name}
            </button>
            <span>
              {item.identity.publisher ?? 'Publisher unavailable'}
              {' · '}
              {item.release.kind === 'core'
                ? 'Core'
                : item.release.kind === 'module'
                  ? 'Module'
                  : 'Schema'}
              {item.identity.visibility === 'official' && !item.identity.ownerProjectId
                ? item.definition.provides?.some((capability) =>
                    capability.startsWith('t3x.starter.')
                  )
                  ? ' · Official example'
                  : ' · Official definition'
                : null}
            </span>
          </div>
          <span className={styles.version}>{item.release.version}</span>
        </div>
        {featured && (
          <p className={styles.editorialReason}>
            <span>Why selected</span>
            <span>{featured.reason}</span>
          </p>
        )}
        <p className={styles.description}>
          {canonical && <code>{canonical}</code>}
          {item.identity.description || (!canonical && 'A published schema definition.')}
        </p>
        <div className={styles.tags}>
          {item.identity.tags
            .filter((tag) => !tag.startsWith('ecosystem:'))
            .slice(0, 3)
            .map((tag) => (
              <Link key={tag} href={exploreTagHref('schemas', tag)}>
                {tag}
              </Link>
            ))}
        </div>
        <div className={styles.cardFoot}>
          <span>
            <Braces size={13} />
            {item.definition.pathCount} paths
          </span>
          <button
            type="button"
            data-browse-focus={`schema-open:${item.release.artifactVersionId}`}
            aria-label={`Explore ${label}`}
            onClick={() => onOpen(item)}
          >
            Explore <ArrowRight size={14} />
          </button>
        </div>
      </div>
    </article>
  );
}
function ProjectCard({
  item,
  editorial,
  row = false,
  onOpen,
}: {
  item: PublicProject;
  editorial?: { reason: string; editor: string };
  row?: boolean;
  onOpen: () => void;
}) {
  return (
    <article className={`${styles.card} ${row ? styles.row : ''}`}>
      <div className={styles.cardBody}>
        {editorial && (
          <span className={styles.editorCredit}>
            <Sparkles size={13} />
            Selected by {editorial.editor}
          </span>
        )}
        <div className={styles.cardHead}>
          <RepositoryMark id={item.projectId} icon={item.icon} className={styles.projectIcon} />
          <div className={styles.titleBlock}>
            <button
              type="button"
              className={styles.title}
              data-browse-focus={`project-title:${item.projectId}`}
              onClick={onOpen}
            >
              {item.name}
            </button>
            <span>{item.namespace ?? 'Publisher unavailable'}</span>
          </div>
          <span className={styles.version}>Public</span>
        </div>
        {editorial && (
          <p className={styles.editorialReason}>
            <span>Why selected</span>
            <span>{editorial.reason}</span>
          </p>
        )}
        <p className={styles.description}>
          {item.description || 'Explore this public project and its introduction.'}
        </p>
        <div className={styles.projectTags}>
          {item.tags.slice(0, 3).map((tag) => (
            <Link key={tag} href={exploreTagHref('projects', tag)}>
              <RepositoryTag name={tag} />
            </Link>
          ))}
        </div>
        <div className={styles.cardFoot}>
          <span>
            <BookOpen size={13} />
            Project
          </span>
          <button
            type="button"
            data-browse-focus={`project-open:${item.projectId}`}
            onClick={onOpen}
            aria-label={`Explore ${item.name}`}
          >
            Explore <ArrowRight size={14} />
          </button>
        </div>
      </div>
    </article>
  );
}
type FeedbackData = {
  loading: boolean;
  error?: string;
  data?: { items: unknown[]; has_more?: boolean };
  retry: () => void;
};
function ResultLink({
  name,
  data,
}: {
  name: 'Schemas' | 'Content' | 'Projects';
  data: FeedbackData;
}) {
  const count = data.error
    ? 'Unavailable'
    : data.loading || !data.data
      ? '…'
      : `${data.data.items.length}${data.data.has_more ? '+' : ''}`;
  return (
    <a href={`#${name.toLowerCase()}-results`} draggable={false}>
      {name} <span>{count}</span> <ArrowDown size={13} aria-hidden="true" />
    </a>
  );
}
function Feedback({
  data,
  empty,
  recovery,
}: {
  data: FeedbackData;
  empty: string;
  recovery?: { label: string; onClick: () => void };
}) {
  return (
    <>
      {data.loading && <output className={styles.feedback}>Loading…</output>}
      {data.error && (
        <div role="alert" className={styles.feedback}>
          {data.error}
          <button type="button" onClick={data.retry}>
            Try again
          </button>
        </div>
      )}
      {!data.loading && !data.error && data.data?.items.length === 0 && (
        <div className={styles.empty}>
          <p>{empty}</p>
          {recovery && (
            <button type="button" onClick={recovery.onClick}>
              {recovery.label}
            </button>
          )}
        </div>
      )}
    </>
  );
}
function LoadMore({
  data,
}: {
  data: {
    data?: { has_more: boolean };
    morePending: boolean;
    moreError?: string;
    loadMore: () => Promise<void>;
  };
}) {
  return data.data?.has_more ? (
    <>
      {data.moreError && (
        <div role="alert" className={styles.feedback}>
          Could not load the next page: {data.moreError}
        </div>
      )}
      <button
        className={styles.loadMore}
        type="button"
        disabled={data.morePending}
        onClick={() => void data.loadMore()}
      >
        {data.morePending ? 'Loading…' : data.moreError ? 'Retry next page' : 'Load more'}
        <ArrowRight size={14} />
      </button>
    </>
  ) : null;
}
function ExactRelease({
  viewer,
  address,
  view,
  params,
  returnTo,
  onBack,
  backLabel,
}: {
  viewer: ExploreViewer;
  address?: ReleaseAddress;
  view: ExploreView;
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
  const canonicalHref = canonicalPath ? releaseLocation(canonicalPath, params, view) : undefined;
  useEffect(() => {
    if (canonicalHref) replace(`${canonicalHref}${window.location.hash}`, { scroll: false });
  }, [canonicalHref, replace]);
  return (
    <div className={styles.detail}>
      <SchemaReleasePage
        release={result.data}
        viewer={viewer}
        loading={result.loading}
        error={
          privateSource
            ? 'This release is unavailable in the public catalog.'
            : valid
              ? result.error
              : 'This link needs an exact release version and hash. Return to Browse to choose a release.'
        }
        projectId={null}
        targetProjectId={params.get('studioTarget') ?? undefined}
        workspaceId={params.get('workspace') ?? undefined}
        branch={params.get('branch') ?? undefined}
        returnTo={canonicalHref ?? returnTo}
        onBack={onBack}
        backLabel={backLabel}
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
                  router.push(exploreListHref(view, next), { scroll: false });
                  return;
                }
                const path = exploreReleasePath(item.identity.canonicalName, version);
                if (path) router.push(releaseLocation(path, params, view), { scroll: false });
              }
            : undefined
        }
      />
    </div>
  );
}
function PublicProjectReading({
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
  const result = usePublicProject(projectId, viewer);
  const project = result.data;
  return (
    <main data-page-scroll className={styles.scroll}>
      <div className={styles.projectDetail} data-page-frame>
        <button className={styles.textLink} type="button" onClick={onBack}>
          <ArrowLeft size={15} />
          {backLabel}
        </button>
        {result.loading && <output className={styles.feedback}>Loading project…</output>}
        {result.error && (
          <div role="alert" className={styles.feedback}>
            {result.error}
            <button onClick={result.retry} type="button">
              Try again
            </button>
          </div>
        )}
        {project && (
          <>
            <header className={styles.projectHero} id="overview">
              <div className={styles.projectHeroHeading}>
                <RepositoryMark id={project.projectId} icon={project.icon} />
                <h1>{project.name}</h1>
              </div>
              <p>{project.description}</p>
              <dl className={styles.projectMetadata}>
                <div>
                  <dt>Publisher</dt>
                  <dd>{project.namespace ?? 'Unavailable'}</dd>
                </div>
                <div>
                  <dt>License</dt>
                  <dd>Not declared for this repository</dd>
                </div>
                <div>
                  <dt>Visibility</dt>
                  <dd>Public introduction</dd>
                </div>
              </dl>
              <div className={styles.projectTags}>
                {project.tags.map((tag) => (
                  <Link key={tag} href={exploreTagHref('projects', tag)}>
                    <RepositoryTag name={tag} />
                  </Link>
                ))}
              </div>
              {!project.access.readable.includes('state') && (
                <p className={styles.accessNote}>
                  This introduction is public. Repository State and history require project access.
                </p>
              )}
            </header>
            <nav className={styles.projectNavigation} aria-label="Public project views">
              <a href="#overview" draggable={false}>
                Overview
              </a>
              {project.access.readable.includes('published-schemas') && (
                <a href="#schema-versions" draggable={false}>
                  Published Schema
                </a>
              )}
              {project.access.readable.includes('published-content') && (
                <a href="#content-snapshots" draggable={false}>
                  Published Content
                </a>
              )}
              {project.repositoryPath && project.access.readable.includes('state') && (
                <Link href={project.repositoryPath} draggable={false}>
                  State &amp; branches
                </Link>
              )}
              {project.repositoryPath && project.access.readable.includes('history') && (
                <Link href={`${project.repositoryPath}/history`} draggable={false}>
                  History
                </Link>
              )}
              {project.repositoryPath && project.access.actions.includes('open-settings') && (
                <Link href={`${project.repositoryPath}/settings`} draggable={false}>
                  Settings
                </Link>
              )}
            </nav>
            {project.repositoryPath && project.access.actions.includes('edit-repository') && (
              <Link
                className={styles.primaryLink}
                href={workspaceShellLocation(project.repositoryPath)}
              >
                Edit in workspace <ArrowRight size={16} />
              </Link>
            )}
            <section className={styles.readme} id="introduction">
              <h2>
                <BookOpen size={18} />
                Introduction
              </h2>
              {project.readme ? (
                <StateAuthorReadme author={{ readme: project.readme, resources: [] }} embedded />
              ) : (
                <p>The owner hasn’t added an introduction yet.</p>
              )}
            </section>
            <PublicProjectWorks projectId={project.projectId} />
          </>
        )}
      </div>
    </main>
  );
}
