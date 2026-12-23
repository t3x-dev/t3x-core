import Link from 'next/link';
import {
  PROJECT_TABS,
  type ProjectTabId,
  projectTabHref,
} from '@/components/project/projectTabModel';
import { usePrefetchRepositorySchema } from '@/components/project/RepositoryRouteContext';
import { cn } from '@/utils/cn';
import { beginNavigationTiming } from '@/utils/navigationTiming';

export interface ProjectTabsProps {
  activeTab: ProjectTabId;
  branch?: string | null;
  repoPath: string;
  projectIdNavigation?: boolean;
  settingsHref?: string;
  stacked?: boolean;
  workspaceId?: string | null;
}

export function ProjectTabs({
  activeTab,
  branch,
  repoPath,
  projectIdNavigation = false,
  settingsHref = '/settings',
  stacked = false,
  workspaceId,
}: ProjectTabsProps) {
  const prefetchSchema = usePrefetchRepositorySchema();
  return (
    <nav
      aria-label="Project views"
      className={cn(
        'flex min-h-10 min-w-0 items-center gap-1 overflow-x-auto pb-1',
        !stacked && 'min-[1200px]:flex-1 min-[1200px]:gap-2 min-[1200px]:pb-0'
      )}
    >
      {PROJECT_TABS.map((tab) => {
        const selected =
          activeTab === tab.id ||
          (tab.id === 'workspace-shell' && activeTab === 'workspaces') ||
          (tab.id === 'state' && activeTab === 'history') ||
          (tab.id === 'discover' && activeTab === 'browse');
        const visibleLabel = tab.id === 'reviews' ? 'PRs' : tab.label;
        const href = projectTabHref(tab.id, {
          repoPath,
          settingsHref,
          projectIdNavigation,
          branch,
          workspaceId,
        });
        return (
          <Link
            aria-label={tab.label}
            aria-current={selected ? 'page' : undefined}
            className={cn(
              'relative inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[var(--radius-md)] px-3.5 text-[14px] font-medium leading-5 transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]/50',
              selected
                ? 'bg-[var(--accent-commit-soft)] font-semibold !text-[var(--accent-commit)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--hover-bg)] hover:text-[var(--text-primary)]'
            )}
            href={href}
            draggable={false}
            prefetch={!selected && (tab.id === 'state' || tab.id === 'schemas') ? undefined : false}
            onNavigate={() => {
              if (selected) return;
              beginNavigationTiming(tab.id);
              if (tab.id === 'schemas')
                prefetchSchema?.(
                  branch ?? (workspaceId || projectIdNavigation ? null : 'main'),
                  workspaceId
                );
            }}
            key={tab.id}
            scroll={false}
          >
            <span>{visibleLabel}</span>
          </Link>
        );
      })}
    </nav>
  );
}
