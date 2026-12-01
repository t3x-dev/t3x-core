'use client';

import type { ComponentProps } from 'react';
import { ExploreExperience } from '@/components/explore/ExploreExperience';
import type { ExploreSession } from '@/domain/exploreViewer';
import { InvitationInboxProvider } from '@/hooks/accounts/usePendingInvitations';
import { useExploreSession } from '@/hooks/explore/useExploreSession';

export function ExploreViewerPage({
  session: initial,
  ...props
}: Omit<ComponentProps<typeof ExploreExperience>, 'viewer'> & { session: ExploreSession }) {
  const session = useExploreSession(initial);
  const experience = <ExploreExperience {...props} viewer={session.viewer} />;
  return session.viewer === 'member' ? (
    <InvitationInboxProvider key={session.scope}>{experience}</InvitationInboxProvider>
  ) : (
    experience
  );
}
