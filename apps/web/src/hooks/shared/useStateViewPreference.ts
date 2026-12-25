'use client';

import { useViewPreference } from './useViewPreference';

export function useStateViewPreference(projectId: string) {
  const { value, select } = useViewPreference({
    key: 't3x.state-view',
    scope: { projectId },
    options: ['overview', 'structure', 'code'],
    defaultValue: 'overview',
  });
  return { preferredView: value, remember: select };
}
