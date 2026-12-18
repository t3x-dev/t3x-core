import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { previewCopy } from '@/app/dev/workspace-shell/previewCopy';
import { ShellCopyContext } from '@/components/workspace-shell/copy';

// Standalone components normally inherit English from the repository.
export function renderDesignSample(element: ReactElement) {
  return render(element, {
    wrapper: ({ children }) => (
      <ShellCopyContext.Provider value={previewCopy}>{children}</ShellCopyContext.Provider>
    ),
  });
}
