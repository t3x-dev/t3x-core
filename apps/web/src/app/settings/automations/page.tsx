import type { Metadata } from 'next';
import { AutomationsSettings } from '@/components/settings/AutomationsSettings';

export const metadata: Metadata = { title: 'Automations · T3X' };

export default function Page() {
  return <AutomationsSettings />;
}
