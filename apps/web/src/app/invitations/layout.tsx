import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { InvitationsHeader } from './InvitationsHeader';

export const metadata: Metadata = { title: 'Invitations · T3X' };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="min-w-0 flex-1">
      <InvitationsHeader />
      {children}
    </div>
  );
}
