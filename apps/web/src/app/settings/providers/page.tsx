import type { Metadata } from 'next';
import { AiModelsSettings } from '@/components/settings/PersonalModelSettingsPanel';

export const metadata: Metadata = { title: 'AI models · T3X' };

export default function Page() {
  return <AiModelsSettings />;
}
