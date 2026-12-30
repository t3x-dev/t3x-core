/** L3 commands: take a project out as one file, and bring one in. */

import {
  addVersionsFromFile,
  createProjectFromFile,
  downloadProjectFile,
} from '@/infrastructure/projectFile';
import { getProject } from '@/infrastructure/projects';
import type { Project } from '@/types/api';

export { addVersionsFromFile, downloadProjectFile };

export async function importProject(file: File, name: string, namespace: string): Promise<Project> {
  const { project_id: id } = await createProjectFromFile(file, name, namespace);
  return getProject(id, false);
}
