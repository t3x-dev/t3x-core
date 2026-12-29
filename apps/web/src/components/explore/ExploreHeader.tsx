import { Compass } from 'lucide-react';
import { AppHeader } from '@/components/layout/AppHeader';
import styles from '@/components/layout/AppHeader.module.css';
import {
  AppHeaderControls,
  appHomeHref,
  GuestHeaderControls,
} from '@/components/layout/AppHeaderControls';
import type { ExploreViewer } from '@/domain/exploreViewer';

export function ExploreHeader({
  viewer,
  discoverHref,
  returnTo,
}: {
  viewer: ExploreViewer;
  /** Where Discover leads from an opened item: back to the same results. */
  discoverHref?: string;
  returnTo?: string;
}) {
  const navigation = { current: 'discover' as const, discoverHref };
  return (
    <AppHeader
      homeHref={viewer === 'guest' ? '/explore' : appHomeHref()}
      context={
        <span className={`${styles.owner} ${styles.currentContext}`}>
          <Compass aria-hidden="true" />
          <span>Discover</span>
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
