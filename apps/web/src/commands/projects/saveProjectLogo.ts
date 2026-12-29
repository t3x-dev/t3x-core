/**
 * L3 command — show a picture as a project's icon.
 */

import { squareLogo } from '@/domain/photo';
import { saveProjectLogo as saveProjectLogoInfra } from '@/infrastructure/projects';
import { ProjectPersistenceError } from './errors';

export async function saveProjectLogo(projectId: string, picture: Blob) {
  const logo = await squareLogo(picture).catch((cause) => {
    throw new ProjectPersistenceError('Could not use this picture. Try another one.', cause);
  });
  try {
    return await saveProjectLogoInfra(projectId, logo);
  } catch (cause) {
    throw new ProjectPersistenceError(
      cause instanceof Error ? cause.message : 'saveProjectLogo failed',
      cause
    );
  }
}
