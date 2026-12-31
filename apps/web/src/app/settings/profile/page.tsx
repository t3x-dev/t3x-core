import type { Metadata } from 'next';
import { ProfileSettingsPanel } from '@/components/settings/ProfileSettingsPanel';

export const metadata: Metadata = { title: 'Account · T3X' };

export default function ProfilePage() {
  return <ProfileSettingsPanel />;
}
