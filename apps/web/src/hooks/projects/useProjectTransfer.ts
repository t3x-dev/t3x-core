import { useState } from 'react';
import { addVersionsFromFile, downloadProjectFile } from '@/commands/projects/projectFile';
import { formatUserFacingError } from '@/domain/format/errors';
import type { AddedFromFile } from '@/infrastructure/projectFile';

export interface ProjectTransferResult {
  action: 'download' | 'add';
  error?: string;
  added?: AddedFromFile;
}

/** Take a project out as one file, and bring in newer versions from one. */
export function useProjectTransfer(projectId: string, projectName: string) {
  const [busy, setBusy] = useState<ProjectTransferResult['action'] | null>(null);
  const [result, setResult] = useState<ProjectTransferResult | null>(null);

  async function run(
    action: ProjectTransferResult['action'],
    work: () => Promise<AddedFromFile | undefined>
  ) {
    setBusy(action);
    setResult(null);
    try {
      const added = await work();
      setResult({ action, ...(added ? { added } : {}) });
    } catch (cause) {
      setResult({ action, error: formatUserFacingError(cause, 'It did not work. Try again.') });
    } finally {
      setBusy(null);
    }
  }
  return {
    busy,
    result,
    download: () =>
      run('download', async () => {
        const url = URL.createObjectURL(await downloadProjectFile(projectId));
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `${projectName}.t3x`;
        anchor.click();
        URL.revokeObjectURL(url);
        return undefined;
      }),
    add: (file: File) => run('add', () => addVersionsFromFile(projectId, file)),
  };
}
