/**
 * L3 command — keep a picture in a project, so that a value can hold it.
 */

import { pictureForState } from '@/domain/statePicture';
import { addPicture } from '@/infrastructure/projects';
import { ProjectPersistenceError } from './errors';

/** Returns the one line of text to use as the value. */
export async function addStatePicture(projectId: string, file: File): Promise<string> {
  const picture = await pictureForState(file).catch((cause) => {
    throw new ProjectPersistenceError('Could not read this picture. Try another one.', cause);
  });
  try {
    return (await addPicture(projectId, picture, file.name.slice(-100))).reference;
  } catch (cause) {
    throw new ProjectPersistenceError(
      cause instanceof Error ? cause.message : 'Could not add this picture.',
      cause
    );
  }
}
