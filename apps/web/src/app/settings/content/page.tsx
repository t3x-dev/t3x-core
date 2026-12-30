import type { Metadata } from 'next';
import { ManagedContentPanel } from '@/components/settings/ManagedContentPanel';

export const metadata: Metadata = { title: 'Discover content · T3X' };

export default function Page() {
  return <ManagedContentPanel />;
}
