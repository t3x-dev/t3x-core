import { useState } from 'react';
import { addStatePicture } from '@/commands/projects/addStatePicture';

/** Upload one picture at a time and hand back the value that names it. */
export function useAddPicture(projectId: string | undefined, onAdded: (reference: string) => void) {
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string>();
  async function add(file: File | undefined) {
    if (!file || !projectId || adding) return;
    setAdding(true);
    setError(undefined);
    try {
      onAdded(await addStatePicture(projectId, file));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not add this picture.');
    } finally {
      setAdding(false);
    }
  }
  return { add, adding, error };
}
