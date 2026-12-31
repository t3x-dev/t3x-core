import type { Metadata } from 'next';
import { UsageSettingsDashboard } from '@/components/settings/UsageSettingsDashboard';

export const metadata: Metadata = { title: 'Usage · T3X' };

export default function UsageSettingsPage() {
  return <UsageSettingsDashboard />;
}
