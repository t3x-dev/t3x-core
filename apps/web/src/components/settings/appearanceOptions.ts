import type { AccentColor, DesignVariant } from '@/store/settingsStore';

export const DESIGNS: Record<DesignVariant, string> = {
  design1: 'Card desk',
  design2: 'Split browser',
  design3: 'Workflow board',
};

export const ACCENTS: Array<{ value: AccentColor; label: string }> = [
  { value: 'blue', label: 'Blue' },
  { value: 'purple', label: 'Purple' },
  { value: 'teal', label: 'Teal' },
];
