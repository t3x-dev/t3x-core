import { BookOpen, Compass } from 'lucide-react';
import { AppHeader } from '@/components/layout/AppHeader';
import styles from '@/components/layout/AppHeader.module.css';
import {
  AppHeaderControls,
  appHomeHref,
  GuestHeaderControls,
} from '@/components/layout/AppHeaderControls';
import type { ExploreViewer } from '@/domain/exploreViewer';
import type { ExploreView } from '@/domain/project/exploreLocation';

export function ExploreHeader({
  viewer,
  view,
  discoverHref,
  browseHref,
  returnTo,
}: {
  viewer: ExploreViewer;
  view: ExploreView;
  discoverHref?: string;
  browseHref?: string;
  returnTo?: string;
}) {
  const Icon = view === 'browse' ? BookOpen : Compass;
  const navigation = { current: view, discoverHref, browseHref };
  return (
    <AppHeader
      homeHref={viewer === 'guest' ? '/explore' : appHomeHref()}
      context={
        <span className={`${styles.owner} ${styles.currentContext}`}>
          <Icon aria-hidden="true" />
          <span>{view === 'browse' ? 'Browse' : 'Discover'}</span>
        </span>
      }
      end={
        viewer === 'guest' ? (
          <GuestHeaderControls {...navigation} callbackUrl={returnTo ?? '/explore'} />
        ) : (
          <AppHeaderControls {...navigation} />
        )
      }
    />
  );
}
