import type { ComponentProps } from 'react';
import { readExploreSession } from '@/server/browserApiProxy';
import { ExploreViewerPage } from './ExploreViewerPage';

export async function ExploreRoute(
  props: Omit<ComponentProps<typeof ExploreViewerPage>, 'session'>
) {
  const session = await readExploreSession();
  return (
    <ExploreViewerPage
      key={session.viewer === 'member' ? session.scope : 'guest'}
      session={session}
      {...props}
    />
  );
}
