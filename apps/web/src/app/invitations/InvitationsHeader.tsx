'use client';

import { Mail } from 'lucide-react';
import { AppHeader } from '@/components/layout/AppHeader';
import styles from '@/components/layout/AppHeader.module.css';
import { AppHeaderControls, appHomeHref } from '@/components/layout/AppHeaderControls';

export function InvitationsHeader() {
  return (
    <AppHeader
      homeHref={appHomeHref()}
      context={
        <span className={`${styles.owner} ${styles.currentContext}`}>
          <Mail aria-hidden="true" />
          <span>Invitations</span>
        </span>
      }
      end={<AppHeaderControls />}
    />
  );
}
