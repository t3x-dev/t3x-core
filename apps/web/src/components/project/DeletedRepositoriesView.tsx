'use client';

import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
  RefreshCw,
  RotateCcw,
  Search,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ItemList, ItemRow, PageTitle } from '@/components/page/PageLayout';
import { AlertDialog } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { getProjectRepoPath } from '@/domain/project/repoPath';
import { repositoryMutationError, useDeletedProjects } from '@/hooks/projects/useDeletedProjects';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import palette from '@/styles/management-palette.module.css';
import type { Project } from '@/types/api';
import { cn } from '@/utils/cn';
import styles from './ProjectDirectoryPage.module.css';
import { RepositoryMark, visibilityOptions } from './RepositoryIdentity';
import management from './RepositoryManagement.module.css';
import { RepositorySelect } from './RepositorySelect';

const PAGE = 20;
const description = ({ metadata }: Project) =>
  typeof metadata?.description === 'string' ? metadata.description.trim() : '';

export function DeletedRepositoriesView({
  namespace,
  backHref,
}: {
  namespace: string;
  backHref: string;
}) {
  const list = useDeletedProjects(namespace, true);
  const [query, setQuery] = useState('');
  const { value: sort, select: setSort } = useViewPreference({
    key: 't3x.directory.deleted-sort',
    scope: { namespaceId: namespace },
    options: ['deleted', 'name'],
    defaultValue: 'deleted',
  });
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string>();
  const matching = list.projects.filter((project) =>
    `${project.name} ${project.metadata?.description ?? ''}`
      .toLowerCase()
      .includes(query.trim().toLowerCase())
  );
  matching.sort((a, b) =>
    sort === 'name'
      ? a.name.localeCompare(b.name)
      : Date.parse(b.deleted_at ?? '') - Date.parse(a.deleted_at ?? '')
  );
  const totalPages = Math.max(1, Math.ceil(matching.length / PAGE));
  const currentPage = Math.min(page, totalPages);
  const displayed = matching.slice((currentPage - 1) * PAGE, currentPage * PAGE);
  const [target, setTarget] = useState<{ project: Project; action: 'restore' | 'delete' } | null>(
    null
  );
  const [confirmation, setConfirmation] = useState('');
  const [deleteConfirmationOpen, setDeleteConfirmationOpen] = useState(false);
  const [error, setError] = useState<ReturnType<typeof repositoryMutationError> | null>(null);
  const [notice, setNotice] = useState<{
    message: string;
    href?: string;
    uncertain?: boolean;
  } | null>(null);
  const identity = target ? `${target.project.namespace ?? namespace}/${target.project.name}` : '';

  function close() {
    if (list.pending) return;
    if (error?.refreshRequired) {
      setNotice({ message: error.message, uncertain: true });
      void list.refresh();
    }
    setTarget(null);
    setConfirmation('');
    setDeleteConfirmationOpen(false);
    setError(null);
  }

  async function confirm() {
    if (!target || list.pending || error?.refreshRequired) return;
    if (target.action === 'delete' && (confirmation !== identity || !deleteConfirmationOpen))
      return;
    setError(null);
    try {
      const result = await list.mutate(target.project, target.action);
      if (!result) return;
      setNotice(
        result.restored
          ? {
              message: `${target.project.name} was restored.`,
              href: getProjectRepoPath(result.restored),
            }
          : {
              message: `${target.project.name} was permanently deleted. Its current and historical names are now available.`,
            }
      );
      setTarget(null);
      setConfirmation('');
      setDeleteConfirmationOpen(false);
    } catch (cause) {
      setDeleteConfirmationOpen(false);
      setError(repositoryMutationError(cause));
    }
  }

  const blocked = list.pending || list.loading || Boolean(list.error);
  function ask(project: Project, action: 'restore' | 'delete') {
    setTarget({ project, action });
    setError(null);
    setConfirmation('');
  }

  return (
    <div className={cn(palette.scope, management.scope)}>
      <PageTitle title="Deleted repositories">
        <Link href={backHref} scroll={false} className={cn(management.backLink, 'mb-0!')}>
          <ArrowLeft aria-hidden="true" className="size-4" /> Back to repositories
        </Link>
      </PageTitle>
      {list.projects.length > 0 && (
        <div className={styles.toolbar}>
          <label className={styles.search} htmlFor="deleted-repository-search">
            <Search aria-hidden="true" size={16} />
            <Input
              id="deleted-repository-search"
              type="search"
              aria-label="Search deleted repositories"
              placeholder="Find a deleted repository"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
              }}
            />
          </label>
          <RepositorySelect
            label="Sort deleted repositories"
            value={sort}
            onValueChange={(value) => {
              setSort(value === 'name' ? 'name' : 'deleted');
              setPage(1);
            }}
            options={[
              { value: 'deleted', label: 'Recently deleted' },
              { value: 'name', label: 'Name A–Z' },
            ]}
          />
          <Button
            aria-label="Refresh deleted repositories"
            title="Refresh deleted repositories"
            disabled={list.loading || list.pending}
            onClick={() => void list.refresh()}
            size="icon"
            variant="outline"
          >
            <RefreshCw
              aria-hidden="true"
              className={list.loading ? 'size-4 animate-spin motion-reduce:animate-none' : 'size-4'}
            />
          </Button>
        </div>
      )}
      <output className="sr-only" aria-live="polite">
        {list.loading
          ? 'Loading deleted repositories…'
          : list.error
            ? 'List unavailable'
            : `${matching.length} ${query.trim() ? 'matching ' : ''}repositories`}
      </output>
      {notice && (
        <div
          className={cn(
            management.notice,
            !notice.uncertain && management.successNotice,
            styles.notice
          )}
        >
          {notice.uncertain ? (
            <Info aria-hidden="true" className="size-4" />
          ) : (
            <CheckCircle2 aria-hidden="true" className={cn('size-4', management.successIcon)} />
          )}
          <output>
            {notice.message} {notice.href && <Link href={notice.href}>Open repository</Link>}
          </output>
        </div>
      )}
      {list.error && (
        <div role="alert" className={cn(management.notice, styles.notice)}>
          <p>Couldn&apos;t load deleted repositories. {list.error}</p>
          <Button disabled={list.loading} onClick={() => void list.refresh()} variant="outline">
            Retry
          </Button>
        </div>
      )}
      <div aria-busy={list.loading}>
        {displayed.length > 0 ? (
          <ItemList
            label="Deleted repositories"
            columns={['Repository', 'About', 'Visibility', 'Status', 'Deleted']}
          >
            {displayed.map((project) => (
              <ItemRow
                key={project.project_id}
                name={project.name}
                icon={
                  <RepositoryMark
                    id={project.project_id}
                    icon={project.repository_profile?.icon}
                    className={styles.mark}
                  />
                }
                value={description(project) || 'No description'}
                quiet={!description(project)}
                who={visibilityOptions.find((option) => option.value === project.visibility)?.label}
                time={project.deleted_at ?? undefined}
                open={openId === project.project_id}
                onOpen={() =>
                  setOpenId(openId === project.project_id ? undefined : project.project_id)
                }
              >
                <div className={styles.details}>
                  <p>The data and every name are kept until you delete it permanently.</p>
                  {project.can_restore && (
                    <Button
                      size="sm"
                      disabled={blocked}
                      variant="outline"
                      onClick={() => ask(project, 'restore')}
                    >
                      <RotateCcw aria-hidden="true" className="size-4" /> Restore
                    </Button>
                  )}
                  {project.can_permanently_delete && (
                    <Button
                      size="sm"
                      disabled={blocked}
                      className={styles.danger}
                      variant="ghost"
                      onClick={() => ask(project, 'delete')}
                    >
                      Permanently delete
                    </Button>
                  )}
                </div>
              </ItemRow>
            ))}
          </ItemList>
        ) : list.loading ? (
          <div className={styles.empty}>Loading deleted repositories…</div>
        ) : list.error ? null : (
          <div className={styles.empty}>
            <h2>{list.projects.length ? 'No repositories match' : 'No deleted repositories'}</h2>
            {list.projects.length > 0 && (
              <Button
                variant="outline"
                onClick={() => {
                  setQuery('');
                  setPage(1);
                }}
              >
                Clear search
              </Button>
            )}
          </div>
        )}
      </div>
      {!list.error && totalPages > 1 && (
        <footer className={styles.footer}>
          <nav aria-label="Deleted repositories pagination">
            <Button
              aria-label="Previous page"
              disabled={list.loading || list.pending || currentPage === 1}
              variant="outline"
              size="icon-sm"
              onClick={() => setPage(currentPage - 1)}
            >
              <ChevronLeft aria-hidden="true" size={16} />
            </Button>
            <span>
              {(currentPage - 1) * PAGE + 1}–{Math.min(currentPage * PAGE, matching.length)} of{' '}
              {matching.length}
            </span>
            <Button
              aria-label="Next page"
              disabled={list.loading || list.pending || currentPage >= totalPages}
              variant="outline"
              size="icon-sm"
              onClick={() => setPage(currentPage + 1)}
            >
              <ChevronRight aria-hidden="true" size={16} />
            </Button>
          </nav>
        </footer>
      )}
      <Dialog
        open={Boolean(target) && !deleteConfirmationOpen}
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <DialogContent
          className={cn(palette.scope, management.scope, management.dialog, 'sm:max-w-[480px]')}
          showCloseButton={!list.pending}
        >
          <DialogHeader>
            <DialogTitle>
              {target?.action === 'restore'
                ? 'Restore repository?'
                : 'Permanently delete repository?'}
            </DialogTitle>
            <DialogDescription className="break-words">
              {target?.action === 'restore'
                ? `Restore ${identity} with its original data, addresses and ${target.project.visibility} visibility.`
                : `Permanently delete ${identity} and its data? This cannot be undone. All of its current and historical names will be released. Old addresses may later point to a different repository.`}
            </DialogDescription>
          </DialogHeader>
          {target?.action === 'restore' ? (
            <p className="text-sm text-[var(--text-secondary)]">
              {target.project.visibility === 'public'
                ? 'Anyone will be able to access this public repository again.'
                : target.project.visibility === 'unlisted'
                  ? 'Anyone with its address will be able to access this unlisted repository again.'
                  : 'Access will resume for people who currently have permission to this private repository.'}
            </p>
          ) : (
            <div className="space-y-2">
              <label htmlFor="permanent-delete-confirmation" className="block break-all text-sm">
                Type {identity} to confirm.
              </label>
              <Input
                id="permanent-delete-confirmation"
                autoComplete="off"
                disabled={list.pending || error?.refreshRequired}
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
              />
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-[var(--status-error)]">
              {error.message}
            </p>
          )}
          <DialogFooter>
            <Button disabled={list.pending} onClick={close} variant="outline">
              Cancel
            </Button>
            {error?.refreshRequired ? (
              <Button
                onClick={() => {
                  close();
                }}
                variant="canvas-outline"
              >
                Refresh list
              </Button>
            ) : (
              <Button
                disabled={
                  list.pending || (target?.action === 'delete' && confirmation !== identity)
                }
                onClick={() => {
                  if (target?.action === 'delete') setDeleteConfirmationOpen(true);
                  else void confirm();
                }}
                variant={target?.action === 'restore' ? 'outline' : 'destructive'}
              >
                {list.pending
                  ? 'Working...'
                  : target?.action === 'restore'
                    ? 'Restore repository'
                    : 'Permanently delete repository'}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog
        contentClassName={cn(palette.scope, management.scope, management.dialog)}
        open={deleteConfirmationOpen && target?.action === 'delete'}
        onOpenChange={(open) => {
          if (!list.pending) setDeleteConfirmationOpen(open);
        }}
        title="Confirm permanent deletion"
        description={`You are about to permanently delete ${identity} and all of its data. This cannot be undone or restored. Its current and historical names will become available for reuse.`}
        confirmLabel="Confirm permanent deletion"
        variant="destructive"
        loading={list.pending}
        onConfirm={() => void confirm()}
      />
    </div>
  );
}
