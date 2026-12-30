import type { Metadata } from 'next';
import { ProviderSettingsCapabilityGate } from '@/components/settings/ProviderSettingsCapabilityGate';

export const metadata: Metadata = { title: 'Server AI keys · T3X' };

export default function Page() {
  return <ProviderSettingsCapabilityGate />;
}
