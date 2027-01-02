'use client';

import { useState } from 'react';
import { formatUserFacingError } from '@/domain/format/errors';
import { removeCommittedWords } from '@/infrastructure/commits';

/** Remove the words behind one committed change. They cannot come back. */
export function useRemoveWords(projectId: string, commit: string, onRemoved: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const remove = async (actionId: string) => {
    setBusy(true);
    setError(undefined);
    try {
      await removeCommittedWords(projectId, commit, actionId);
      onRemoved();
    } catch (reason) {
      setError(formatUserFacingError(reason, 'Could not remove the words.'));
    } finally {
      setBusy(false);
    }
  };
  return { remove, busy, error };
}
