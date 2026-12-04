import type { Metadata } from 'next';
import { ManagedContentPanel } from '@/components/settings/ManagedContentPanel';
import styles from '../SettingsPage.module.css';

export const metadata: Metadata = { title: 'Content snapshots · Settings · T3X' };

export default function ContentSettingsPage() {
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <h1>Content snapshots</h1>
      </header>
      <ManagedContentPanel />
    </main>
  );
}
