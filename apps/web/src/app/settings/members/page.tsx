import type { Metadata } from 'next';
import { MembersSettingsPanel } from '@/components/settings/MembersSettingsPanel';

export const metadata: Metadata = { title: 'Members · T3X' };

export default function MembersSettingsPage() {
  return <MembersSettingsPanel />;
}
