import { Ellipsis, FileDiff, Pencil, Settings, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { ItemRow } from '@/components/page/PageLayout';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { commitTitle } from '@/domain/format/formatters';
import { getProjectRepoPath } from '@/domain/project/repoPath';
import { repositoryLocation } from '@/domain/project/repositoryLocation';
import {
  type OpenReviewCounts,
  type ProjectReviewNeed,
  repositoryStatus,
} from '@/domain/project/reviews';
import type { ProjectSummary } from '@/store/projectStore';
import palette from '@/styles/management-palette.module.css';
import { cn } from '@/utils/cn';
import { recordRecentProjectOpen } from '@/utils/recentProjects';
import { rememberRepositorySettingsReturn } from '@/utils/repositorySettingsReturn';
import styles from './ProjectDirectoryPage.module.css';
import { RepositoryMark, visibilityOptions } from './RepositoryIdentity';

/** A search also finds words that the row does not show, so say where they are. */
function matchNote(project: ProjectSummary, query: string) {
  const holds = (value: string) => value.toLowerCase().includes(query);
  if (!query || holds(`${project.namespace ?? ''} ${project.name}`)) return undefined;
  if (holds(project.description)) return project.description;
  const tags = (project.repositoryProfile?.tags ?? []).filter(holds);
  return tags.length ? `Tag: ${tags.join(', ')}` : undefined;
}

export function RepositoryRow({
  project,
  reviews,
  need,
  query,
  owner,
  onOpen,
  onRename,
  onDelete,
}: {
  project: ProjectSummary;
  reviews?: OpenReviewCounts;
  need?: ProjectReviewNeed;
  query: string;
  owner?: string | null;
  onOpen: (project: ProjectSummary) => void;
  /** Left out on the page of another owner, where a person only opens projects. */
  onRename?: (project: ProjectSummary) => void;
  onDelete?: (project: ProjectSummary) => void;
}) {
  const { lastChange } = project;
  const path = getProjectRepoPath(project);
  const status = repositoryStatus(reviews, need);
  return (
    <ItemRow
      name={owner ? `${owner}/${project.name}` : project.name}
      icon={
        <RepositoryMark
          icon={project.repositoryProfile?.icon}
          name={project.name}
          className={styles.mark}
        />
      }
      value={
        lastChange
          ? commitTitle(lastChange.message, undefined, lastChange.changed_paths).split('\n')[0]!
          : lastChange === null
            ? 'No changes yet'
            : ''
      }
      quiet={!lastChange?.message && !lastChange?.changed_paths}
      who={visibilityOptions.find((option) => option.value === project.visibility)?.label}
      status={status}
      time={lastChange === undefined ? undefined : (lastChange?.at ?? project.createdAt)}
      href={repositoryLocation(path, '', '')}
      onNavigate={() => onOpen(project)}
      note={matchNote(project, query)}
      menu={
        (status || project.canEdit === true || (project.canDelete === true && onDelete)) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button aria-label={`Actions for ${project.name}`} size="icon-sm" variant="ghost">
                <Ellipsis aria-hidden="true" size={16} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className={cn(palette.scope, styles.menu)}>
              {status && (
                <DropdownMenuItem asChild>
                  <Link
                    href={
                      project.canonical_path
                        ? repositoryLocation(path, '/reviews', '')
                        : `${path}?tab=reviews`
                    }
                    prefetch={false}
                    onNavigate={() => recordRecentProjectOpen(project.id)}
                  >
                    <FileDiff aria-hidden="true" size={15} />
                    Open reviews
                  </Link>
                </DropdownMenuItem>
              )}
              {project.canEdit === true && (
                <>
                  {onRename && (
                    <DropdownMenuItem
                      aria-label={`Rename repository ${project.name}`}
                      onSelect={() => onRename(project)}
                    >
                      <Pencil aria-hidden="true" size={15} />
                      Rename
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem asChild>
                    <Link
                      href={`${path}/settings`}
                      onNavigate={() =>
                        rememberRepositorySettingsReturn(project.id, `${path}/settings`)
                      }
                    >
                      <Settings aria-hidden="true" size={15} />
                      Repository settings
                    </Link>
                  </DropdownMenuItem>
                </>
              )}
              {project.canDelete === true && onDelete && (
                <DropdownMenuItem
                  className={styles.dangerAction}
                  aria-label={`Delete repository ${project.name}`}
                  onSelect={() => onDelete(project)}
                >
                  <Trash2 aria-hidden="true" size={15} />
                  Delete repository
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )
      }
    />
  );
}
