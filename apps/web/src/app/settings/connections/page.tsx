import type { Metadata } from 'next';
import { ConnectionsSettings } from '@/components/settings/ConnectionsSettings';

export const metadata: Metadata = { title: 'Connections · T3X' };

export default function Page() {
  return <ConnectionsSettings />;
}
