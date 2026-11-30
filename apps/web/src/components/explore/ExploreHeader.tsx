import { BookOpen, Compass } from 'lucide-react';
import { AppHeader } from '@/components/layout/AppHeader';
import styles from '@/components/layout/AppHeader.module.css';
import { AppHeaderControls, appHomeHref } from '@/components/layout/AppHeaderControls';
import type { ExploreView } from '@/domain/project/exploreLocation';

export function ExploreHeader({
  view,
  discoverHref,
  browseHref,
}: {
  view: ExploreView;
  discoverHref?: string;
  browseHref?: string;
}) {
  const Icon = view === 'browse' ? BookOpen : Compass;
  return (
    <AppHeader
      homeHref={appHomeHref()}
      context={
        <span className={`${styles.owner} ${styles.currentContext}`}>
          <Icon aria-hidden="true" />
          <span>{view === 'browse' ? 'Browse' : 'Discover'}</span>
        </span>
      }
      end={<AppHeaderControls current={view} discoverHref={discoverHref} browseHref={browseHref} />}
    />
  );
}
