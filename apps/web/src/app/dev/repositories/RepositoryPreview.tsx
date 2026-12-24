'use client';

import {
  ArrowLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Ellipsis,
  FolderGit2,
  GitBranch,
  GitCommitHorizontal,
  Grid2X2,
  Plus,
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { AppHeader } from '@/components/layout/AppHeader';
import header from '@/components/layout/AppHeader.module.css';
import { AppHeaderControls } from '@/components/layout/AppHeaderControls';
import { NamespaceLink } from '@/components/project/NamespaceHeader';
import {
  RepositoryMark,
  RepositoryTag,
  RepositoryVisibility,
  visibilityOptions,
} from '@/components/project/RepositoryIdentity';
import { RepositorySelect } from '@/components/project/RepositorySelect';
import { RepositoryTagPicker } from '@/components/project/RepositoryTagPicker';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
  DEFAULT_OWNER_SLUG,
  getDeletedRepositoriesPath,
  getProjectRepoPath,
} from '@/domain/project/repoPath';
import {
  repositoryTagKey,
  repositoryTagOptions,
  toggleRepositoryTag,
} from '@/domain/project/repositoryTags';
import { useProjects } from '@/hooks/projects/useProjects';
import { apiProjectToSummary } from '@/store/projectStore';
import palette from '@/styles/management-palette.module.css';
import { orderProjectsByRecentOpen, readRecentProjectIds } from '@/utils/recentProjects';
import { BranchArtwork, StackArtwork } from './Artwork';
import { type Entry, example, exampleRecents, examples } from './examples';
import s from './Preview.module.css';

const variants = [
  { id: 'A', label: '纯卡片', layout: 'cards', art: 'none' },
  { id: 'B', label: '卡片＋插画', layout: 'cards', art: 'stack' },
  { id: 'C', label: '纯列表', layout: 'list', art: 'none' },
  { id: 'D', label: '列表＋插画', layout: 'list', art: 'branches' },
] as const;

const owner = DEFAULT_OWNER_SLUG;
const pageSize = 12;

function setPreviewOption(key: string, value: string) {
  const url = new URL(window.location.href);
  if (value) url.searchParams.set(key, value);
  else url.searchParams.delete(key);
  window.history.replaceState(null, '', url);
}

function PreviewHeader({ active, live, art }: { active: string; live: boolean; art: string }) {
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.shiftKey ||
        event.defaultPrevented ||
        document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]') ||
        (event.target instanceof HTMLElement &&
          event.target.closest('input, textarea, select, [contenteditable]'))
      )
        return;
      const variant = variants[Number(event.key) - 1];
      if (variant) setPreviewOption('demo', variant.id);
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);

  return (
    <AppHeader
      homeHref={`/${owner}`}
      context={
        <>
          <NamespaceLink owner={owner} kind="Organization" />
          <span className={header.contextBadge}>Organization</span>
        </>
      }
      end={<AppHeaderControls />}
      secondaryNavigation={
        <div className={s.secondary}>
          <nav aria-label="Namespace navigation" className={header.tabs}>
            <Link className={header.tab} aria-current="page" href={`/${owner}`}>
              <FolderGit2 /> Repositories
            </Link>
            <Link className={header.tab} href={`/settings?namespace=${owner}`}>
              <Settings /> Settings
            </Link>
          </nav>
          <div lang="zh-CN" className={s.controls}>
            <nav aria-label="仓库设计预览" className={s.variants}>
              <button
                type="button"
                aria-pressed={active === 'all'}
                onClick={() => setPreviewOption('demo', 'all')}
                title="四版同屏"
                aria-label="四版同屏"
              >
                <Grid2X2 size={14} />
                <span>对照</span>
              </button>
              {variants.map(({ id, label }, i) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active === id}
                  aria-keyshortcuts={String(i + 1)}
                  title={`${label} · 按 ${i + 1} 切换`}
                  onClick={() => setPreviewOption('demo', id)}
                >
                  <b>{id}</b>
                  {label}
                </button>
              ))}
            </nav>
            <select
              className={s.artPicker}
              aria-label="B 和 D 的插画"
              title="为 B 和 D 选择相同插画"
              value={art}
              onChange={(e) => setPreviewOption('art', e.target.value)}
            >
              <option value="">默认插画</option>
              <option value="stack">统一层叠</option>
              <option value="branches">统一分支</option>
            </select>
            <select
              aria-label="预览数据"
              value={live ? 'local' : 'samples'}
              onChange={(event) =>
                setPreviewOption('source', event.target.value === 'local' ? 'local' : '')
              }
            >
              <option value="samples">示例数据</option>
              <option value="local">本地仓库</option>
            </select>
          </div>
        </div>
      }
    />
  );
}

function Metrics({ entry }: { entry: Entry }) {
  return (
    <div className={s.metrics}>
      <span title={`${entry.commitsCount} ${entry.commitsCount === 1 ? 'commit' : 'commits'}`}>
        <GitCommitHorizontal size={16} />
        {entry.commitsCount}
        <span className="sr-only">{entry.commitsCount === 1 ? ' commit' : ' commits'}</span>
      </span>
      <span title={`${entry.branchesCount} ${entry.branchesCount === 1 ? 'branch' : 'branches'}`}>
        <GitBranch size={14} />
        {entry.branchesCount}
        <span className="sr-only">{entry.branchesCount === 1 ? ' branch' : ' branches'}</span>
      </span>
    </div>
  );
}

function RepositoryItem({
  entry,
  live,
  tags,
  onTag,
  open,
  remove,
}: {
  entry: Entry;
  live: boolean;
  tags: string[];
  onTag: (name: string) => void;
  open: () => void;
  remove: () => void;
}) {
  const profile = entry.repositoryProfile;
  return (
    <article className={s.item}>
      <RepositoryMark id={entry.id} icon={profile?.icon} className={s.mark} />
      <div className={s.name}>
        <h2>
          <button type="button" title={entry.name} onClick={open}>
            {entry.name}
          </button>
        </h2>
        {entry.visibility && <RepositoryVisibility value={entry.visibility} />}
      </div>
      {entry.description && <p title={entry.description}>{entry.description}</p>}
      {!!profile?.tags.length && (
        <div className={s.tags}>
          {profile.tags.map((tag) => (
            <RepositoryTag
              name={tag}
              key={tag}
              selected={tags.some((t) => repositoryTagKey(tag) === repositoryTagKey(t))}
              onClick={() => onTag(tag)}
            />
          ))}
        </div>
      )}
      <div className={s.metadata}>
        <Metrics entry={entry} />
        <span>Created {entry.updatedAt}</span>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon-sm"
            variant="ghost"
            className={s.more}
            aria-label={`Actions for ${entry.name}`}
          >
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={open}>
            <FolderGit2 size={15} /> View details
          </DropdownMenuItem>
          {live ? (
            <DropdownMenuItem asChild>
              <a target="_blank" rel="noreferrer" href={getProjectRepoPath(entry)}>
                <ArrowUpRight size={15} />
                Open repository
              </a>
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={remove}>
              <Trash2 size={15} /> Move sample to trash
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </article>
  );
}

export function RepositoryPreview() {
  const params = useSearchParams();
  const selected = params.get('demo') ?? 'all';
  const art = params.get('art');
  const sharedArt = art === 'stack' || art === 'branches' ? art : '';
  const demo = selected === 'all' ? null : (variants.find((v) => v.id === selected) ?? variants[1]);
  const live = params.get('source') === 'local';
  return (
    <div className={`${s.shell} ${palette.scope}`}>
      <PreviewHeader art={sharedArt} active={demo?.id ?? 'all'} live={live} />
      <Directory sharedArt={sharedArt} key={String(live)} demo={demo} live={live} />
    </div>
  );
}

type Variant = (typeof variants)[number];

function Directory({
  demo,
  live,
  sharedArt,
}: {
  demo: Variant | null;
  live: boolean;
  sharedArt: string;
}) {
  const { projects, loading, error, refresh } = useProjects(50, owner, true, { enabled: live });
  const [samples, setSamples] = useState(examples);
  const [deleted, setDeleted] = useState<Entry[]>([]);
  const [recentIds, setRecentIds] = useState(live ? [] : exampleRecents);
  const [query, setQuery] = useState('');
  const [visibility, setVisibility] = useState('all');
  const [tags, setTags] = useState<string[]>([]);
  const [sort, setSort] = useState('created');
  const [recent, setRecent] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<'new' | 'deleted' | Entry | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (live) setRecentIds(readRecentProjectIds());
  }, [live]);
  const all: Entry[] = live ? projects.map(apiProjectToSummary) : samples;
  const recents = orderProjectsByRecentOpen(all, recentIds);
  const term = repositoryTagKey(query);
  const filtered = (recent ? recents : all).filter((entry) => {
    const names = entry.repositoryProfile?.tags ?? [];
    return (
      (visibility === 'all' || entry.visibility === visibility) &&
      (!tags.length ||
        tags.some((t) => names.some((n) => repositoryTagKey(n) === repositoryTagKey(t)))) &&
      (!term ||
        [entry.name, entry.description, ...names].some((value) =>
          repositoryTagKey(value).includes(term)
        ))
    );
  });
  if (sort === 'name') filtered.sort((a, b) => a.name.localeCompare(b.name));
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(pages, page);
  const offset = (current - 1) * pageSize;
  const shown = filtered.slice(offset, offset + pageSize);
  const busy = live && loading;
  const hasFilter = !!term || tags.length > 0 || visibility !== 'all';
  function clear() {
    setQuery('');
    setTags([]);
    setVisibility('all');
    setPage(1);
  }
  function updateTags(values: string[]) {
    setTags(values);
    setPage(1);
  }
  function changePage(next: number) {
    setPage(next);
    if (scroll.current) scroll.current.scrollTop = 0;
  }
  function open(entry: Entry) {
    setDialog(entry);
    if (!live && !recent)
      setRecentIds((ids) => [entry.id, ...ids.filter((id) => id !== entry.id)].slice(0, 12));
  }
  function remove(entry: Entry) {
    setDeleted((prev) => [entry, ...prev]);
    setSamples((prev) => prev.filter((item) => item.id !== entry.id));
    setPage(current === pages && shown.length === 1 ? Math.max(1, current - 1) : current);
  }
  function renderPage(variant: Variant) {
    const art = variant.art === 'none' ? 'none' : sharedArt || variant.art;
    return (
      <div className={s.page} data-layout={variant.layout} data-art={art}>
        <header className={s.heading}>
          {art !== 'none' && (
            <div className={s.art}>{art === 'stack' ? <StackArtwork /> : <BranchArtwork />}</div>
          )}
          <h1>
            Repositories <span>{busy ? '…' : live && error ? '—' : all.length}</span>
          </h1>
          <div className={s.actions}>
            {live ? (
              <>
                <a className={s.create} target="_blank" rel="noreferrer" href={`/${owner}/new`}>
                  <Plus /> New repository
                </a>
                <a target="_blank" rel="noreferrer" href={getDeletedRepositoriesPath(owner)}>
                  <Trash2 /> Deleted repositories
                </a>
              </>
            ) : (
              <>
                <button type="button" className={s.create} onClick={() => setDialog('new')}>
                  <Plus /> New repository
                </button>
                <button type="button" onClick={() => setDialog('deleted')}>
                  <Trash2 /> Deleted repositories{deleted.length ? ` (${deleted.length})` : ''}
                </button>
              </>
            )}
          </div>
        </header>

        {recent ? (
          <div className={s.recent}>
            <button
              type="button"
              onClick={() => {
                setRecent(false);
                setPage(1);
              }}
            >
              <ArrowLeft size={15} /> All repositories
            </button>
            <strong>Recently opened ({recents.length})</strong>
          </div>
        ) : (
          recents.length > 0 && (
            <div className={s.recent}>
              <button
                type="button"
                onClick={() => {
                  setRecent(true);
                  setPage(1);
                }}
              >
                <Clock3 size={15} /> Recently opened <ChevronRight size={14} />
              </button>
              {recents.slice(0, 4).map((entry) => (
                <button type="button" onClick={() => open(entry)} key={entry.id} title={entry.name}>
                  <RepositoryMark id={entry.id} icon={entry.repositoryProfile?.icon} />
                  <span>{entry.name}</span>
                </button>
              ))}
            </div>
          )
        )}

        <div className={s.toolbar}>
          <div className={s.search}>
            <Search size={17} />
            <Input
              type="search"
              aria-label="Find a repository"
              placeholder="Search name, description, or tag…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Button
            className={s.filterToggle}
            aria-expanded={filtersOpen}
            variant="outline"
            onClick={() => setFiltersOpen(!filtersOpen)}
          >
            <SlidersHorizontal /> Filters
          </Button>
          <div className={s.filters} data-open={filtersOpen}>
            <RepositorySelect
              label="Filter by visibility"
              value={visibility}
              onValueChange={(v) => {
                setVisibility(v);
                setPage(1);
              }}
              options={[{ value: 'all', label: 'All visibility' }, ...visibilityOptions]}
            />
            <RepositoryTagPicker
              options={repositoryTagOptions(
                all.map((entry) => ({ repository_profile: entry.repositoryProfile }))
              )}
              selected={tags}
              onChange={updateTags}
            />
            <RepositorySelect
              label="Sort repositories"
              value={sort}
              onValueChange={(v) => {
                setSort(v);
                setPage(1);
              }}
              options={[
                { value: 'created', label: recent ? 'Recently opened' : 'Recently created' },
                { value: 'name', label: 'Name A–Z' },
              ]}
            />
          </div>
          {live && (
            <Button
              size="icon"
              variant="outline"
              disabled={busy}
              aria-label="Refresh repositories"
              onClick={() => void refresh()}
            >
              <RefreshCw />
            </Button>
          )}
        </div>

        {hasFilter && (
          <div className={s.matches}>
            <output>{filtered.length} matching</output>
            {tags.map((t) => (
              <RepositoryTag
                name={t}
                key={t}
                onRemove={() => updateTags(toggleRepositoryTag(tags, t))}
              />
            ))}
            <button type="button" onClick={clear}>
              Clear filters
            </button>
          </div>
        )}

        {busy ? (
          <output className={s.empty}>Loading repositories…</output>
        ) : live && error ? (
          <div role="alert" className={s.empty}>
            {error}
            <Button variant="outline" onClick={() => void refresh()}>
              Retry
            </Button>
          </div>
        ) : !shown.length ? (
          <p className={s.empty}>
            {hasFilter
              ? 'No repositories match this filter.'
              : recent
                ? 'No recently opened repositories.'
                : 'No repositories yet.'}
          </p>
        ) : (
          <section aria-label="Repositories" className={s.entries}>
            {(demo ? shown : shown.slice(0, 6)).map((entry) => (
              <RepositoryItem
                key={entry.id}
                entry={entry}
                live={live}
                tags={tags}
                onTag={(tag) => updateTags(toggleRepositoryTag(tags, tag))}
                open={() => open(entry)}
                remove={() => remove(entry)}
              />
            ))}
          </section>
        )}
        <footer className={s.footer}>
          <span>
            {busy
              ? 'Loading…'
              : live && error
                ? 'List unavailable'
                : `${shown.length ? offset + 1 : 0}–${offset + shown.length} of ${filtered.length} ${filtered.length === 1 ? 'repository' : 'repositories'}`}
          </span>
          <nav aria-label="Repository pagination">
            <Button
              size="icon-sm"
              variant="outline"
              disabled={current <= 1}
              onClick={() => changePage(current - 1)}
              aria-label="Previous page"
            >
              <ChevronLeft />
            </Button>
            Page {current} of {pages}
            <Button
              size="icon-sm"
              variant="outline"
              disabled={current >= pages}
              onClick={() => changePage(current + 1)}
              aria-label="Next page"
            >
              <ChevronRight />
            </Button>
          </nav>
        </footer>
      </div>
    );
  }

  if (!demo)
    return (
      <div className={s.overview}>
        <div className={s.board} lang="zh-CN">
          {variants.map((variant) => (
            <div key={variant.id} className={s.tile}>
              <button type="button" onClick={() => setPreviewOption('demo', variant.id)}>
                <b>{variant.id}</b>
                {variant.label}
                <ArrowUpRight size={16} />
              </button>
              <div className={s.snapshot} inert aria-hidden="true" lang="en">
                {renderPage(variant)}
              </div>
            </div>
          ))}
        </div>
      </div>
    );

  return (
    <div className={s.scroll} ref={scroll}>
      {renderPage(demo)}
      <Dialog
        open={!!dialog}
        onOpenChange={(value) => {
          if (!value) setDialog(null);
        }}
      >
        <DialogContent className={s.dialog}>
          {dialog === 'new' ? (
            <>
              <DialogTitle>New repository</DialogTitle>
              <DialogDescription>
                Sample only. Refresh the preview to reset changes.
              </DialogDescription>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  const name = String(new FormData(event.currentTarget).get('name')).trim();
                  const entry = { ...example(name), id: crypto.randomUUID() };
                  setSamples((prev) => [entry, ...prev]);
                  clear();
                  setRecent(false);
                  setSort('created');
                  setDialog(null);
                  changePage(1);
                }}
              >
                <Input
                  aria-label="Repository name"
                  name="name"
                  required
                  pattern=".*\S.*"
                  maxLength={100}
                  placeholder="Repository name"
                />
                <Button type="submit">Create sample</Button>
              </form>
            </>
          ) : dialog === 'deleted' ? (
            <>
              <DialogTitle>Deleted repositories</DialogTitle>
              <DialogDescription>
                {deleted.length ? 'Restore a sample to this preview.' : 'No deleted samples.'}
              </DialogDescription>
              {deleted.map((item) => (
                <div key={item.id} className={s.restore}>
                  {item.name}
                  <Button
                    variant="outline"
                    onClick={() => {
                      setSamples((prev) => [item, ...prev]);
                      setDeleted((prev) => prev.filter((e) => e.id !== item.id));
                    }}
                  >
                    Restore
                  </Button>
                </div>
              ))}
            </>
          ) : (
            dialog && (
              <>
                <RepositoryMark id={dialog.id} icon={dialog.repositoryProfile?.icon} />
                <DialogTitle>{dialog.name}</DialogTitle>
                <DialogDescription>{dialog.description || 'No description.'}</DialogDescription>
                <div className={s.details}>
                  {dialog.visibility && <RepositoryVisibility value={dialog.visibility} />}
                  <Metrics entry={dialog} />
                  Created {dialog.updatedAt}
                </div>
                <div className={s.details}>
                  {dialog.repositoryProfile?.tags.map((tag) => (
                    <RepositoryTag key={tag} name={tag} />
                  ))}
                </div>
                {live ? (
                  <Button asChild>
                    <a href={getProjectRepoPath(dialog)} target="_blank" rel="noreferrer">
                      Open repository <ArrowUpRight />
                    </a>
                  </Button>
                ) : (
                  <DialogClose asChild>
                    <Button variant="outline">Back to samples</Button>
                  </DialogClose>
                )}
              </>
            )
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
