import type { Metadata } from 'next';
import { SettingsOverview } from '@/components/settings/SettingsOverview';

export const metadata: Metadata = { title: 'Settings · T3X' };

export default function SettingsPage() {
  return <SettingsOverview />;
}
