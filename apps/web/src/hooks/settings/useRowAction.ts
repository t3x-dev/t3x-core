'use client';

import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { formatUserFacingError } from '@/domain/format/errors';

/** Runs one change at a time, knows which row is busy, and says how it ended. */
export function useRowAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(
    async (id: string, change: () => Promise<unknown>, done: string, failed: string) => {
      setBusy(id);
      try {
        await change();
        if (done) toast.success(done);
        return true;
      } catch (cause) {
        toast.error(formatUserFacingError(cause, failed));
        return false;
      } finally {
        setBusy(null);
      }
    },
    []
  );
  return { busy, run };
}

export async function copyText(value: string, done: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(done);
  } catch {
    toast.error('Could not copy. Select the text and copy it yourself.');
  }
}
